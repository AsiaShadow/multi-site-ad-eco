package eco;

import java.util.*;
import static eco.ApiError.*;
import static eco.Util.*;

import static eco.Delivery.rate;

final class DeliveryDao {
    private final Dao db;
    private final String site;
    DeliveryDao(Dao db,String site){this.db=db;this.site=site;}
    // Verify only the active campaign rows. Avoid hashing historic creatives on every request.
    private static final String APPROVED="(SELECT * FROM campaigns WHERE status='APPROVED' AND (review_until IS NULL OR review_until>NOW()) AND (review_hash IS NULL OR review_hash="+Delivery.REVIEW+"))";
    private static final String ELIGIBLE="""
            WHERE NOT EXISTS(SELECT 1 FROM site_policy stop WHERE stop.site=c.advertiser AND stop.channel=\'PAUSED\')
            AND NOT EXISTS(SELECT 1 FROM catalog_items i WHERE i.site=c.advertiser AND i.product_id=c.productId
                AND (i.available=0 OR BINARY i.landing<>BINARY c.landing OR i.category<>c.category))
            AND c.media IN ('all',?) AND (startDate IS NULL OR startDate<=CURDATE())
            AND (endDate IS NULL OR endDate>=CURDATE())
            HAVING cost<=balance AND spent+cost<=budget AND today+cost<=daily AND freq<3 AND (target_policy<>'RETARGET' OR tier>=3)
            ORDER BY tier DESC,score DESC,(c.media<>'all') DESC,freq ASC,c.id ASC LIMIT 1
            """;
    Map<String,Object> candidate(long uid,String interest,String context,String browser,String origin,String freqKey,String webSource,String webMatch)throws Exception{
        // Anonymous requests have neither account nor browser evidence. Skip both histories.
        if(uid==0&&freqKey==null){
            String sql="""
            SELECT c.*,w.product_path,w.name brand,w.balance,0 score,0 freq,
            CASE WHEN c.category=? THEN 2 WHEN c.category=? THEN 1 ELSE 0 END tier,
            (SELECT COALESCE(SUM(amount),0) FROM ledger WHERE campaign=c.id AND created>=CURDATE()) today,
            IF(c.mode='CPC',c.price,c.price DIV 1000) cost
            FROM
            """+APPROVED+"""
            \sc JOIN members w ON w.site=c.advertiser AND w.status='ACTIVE'
            """+ELIGIBLE;
            if(webSource==null)return db.one(sql,interest,context,site);
            // Spread otherwise equal candidates across simultaneous slots, preserving context and eligibility.
            return db.one(sql.replace("0 score", """
                -(SELECT COUNT(*) FROM web_sessions w0 WHERE w0.source_hash=? AND w0.campaign=c.id
                  AND w0.created>=NOW(3)-INTERVAL 90 SECOND) score
                """),webSource,interest,context,site);
        }
        return db.one("""
            WITH signals AS (
              SELECT g.source_site advertiser,b.product_id,b.category,b.weight,b.created FROM behaviors b JOIN pair_grants g ON g.id=b.uid
              WHERE b.uid=? AND g.phase='ACTIVE' AND g.expires>NOW() AND b.created>NOW()-INTERVAL 14 DAY
              AND NOT EXISTS(SELECT 1 FROM integrity_limits z WHERE z.site=g.source_site AND z.capability='SIGNALS' AND z.stopped IS NOT NULL)
              AND NOT EXISTS(SELECT 1 FROM catalog_items j WHERE j.site=g.source_site AND j.product_id=b.product_id AND (j.available=0 OR j.category<>b.category))
              AND NOT EXISTS(SELECT 1 FROM signal_catalog j WHERE j.site=g.source_site AND j.product_id=b.product_id AND (j.available=0 OR j.category<>b.category))
              UNION ALL
              SELECT e.site,e.product_id,e.category,e.weight,e.created FROM source_events e
              JOIN ad_consents a ON a.id=e.consent AND a.closed=0 AND a.expires>NOW(3)
              JOIN consent_scope s ON s.consent=a.id AND s.target=? AND BINARY s.origin=?
              WHERE e.browser=? AND e.created>NOW()-INTERVAL 14 DAY
              AND NOT EXISTS(SELECT 1 FROM integrity_limits z WHERE z.site=e.site AND z.capability='SIGNALS' AND z.stopped IS NOT NULL)
              AND NOT EXISTS(SELECT 1 FROM catalog_items j WHERE j.site=e.site AND j.product_id=e.product_id AND (j.available=0 OR j.category<>e.category))
              AND NOT EXISTS(SELECT 1 FROM signal_catalog j WHERE j.site=e.site AND j.product_id=e.product_id AND (j.available=0 OR j.category<>e.category))
              UNION ALL
              SELECT 'mall',wc.product_id,wc.category,1,wc.created FROM web_choices wc
              WHERE wc.key_hash=? AND wc.site=? AND wc.expires>NOW(3)
              UNION ALL
              SELECT 'mall',wa.product_id,wa.category,1,wa.updated_at FROM web_auto wa
              WHERE wa.grant_hash=? AND wa.site=? AND wa.expires>NOW(3) AND wa.product_id IS NOT NULL
            )
            SELECT c.*,w.product_path,w.name brand,w.balance,COALESCE(p.score,0) score,
            CASE WHEN c.target_policy<>'BROAD' AND EXISTS (SELECT 1 FROM signals b WHERE b.advertiser=c.advertiser AND b.product_id=c.productId) THEN 4
            WHEN p.score>0 THEN 3 WHEN c.category=? THEN 2 WHEN c.category=? THEN 1 ELSE 0 END tier,
            (SELECT COUNT(*) FROM requests r JOIN events e ON e.request_id=r.id AND e.kind='VIEWABLE'
             WHERE (r.uid=? OR r.freq_key=?) AND r.site=? AND r.campaign=c.id AND r.created>=CURDATE()
               AND NOT EXISTS(SELECT 1 FROM traffic_cases t WHERE t.request_id=r.id AND t.kind='VIEWABLE' AND t.phase<>'RELEASED')) freq,
            (SELECT COALESCE(SUM(amount),0) FROM ledger WHERE campaign=c.id AND created>=CURDATE()) today,
            IF(c.mode='CPC',c.price,c.price DIV 1000) cost
            FROM
            """+APPROVED+"""
            \sc JOIN members w ON w.site=c.advertiser AND w.status='ACTIVE' LEFT JOIN
            (SELECT advertiser,category,SUM(weight*POW(0.5,TIMESTAMPDIFF(MICROSECOND,created,NOW(3))/86400000000)) score
             FROM signals GROUP BY advertiser,category) p ON p.category=c.category AND p.advertiser=c.advertiser AND c.target_policy<>'BROAD'
            """+ELIGIBLE,uid,site,origin,browser,webMatch,site,webMatch,site,interest,context,uid,freqKey,site,site);
    }
    long snapshot(long uid,String slot,Map<String,Object> row,Map<String,Object> config,
                  String raw,String receipt,String match)throws Exception{
        return db.insert("""
            INSERT INTO requests(token_hash,uid,site,slot,campaign,reason,attribution_hash,payer,payee,share_pct,share_version,unit_cost,target_hash)
            VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)
            """,digest(raw),uid==0?null:uid,site,slot,row==null?null:row.get("id"),match,
            row==null?null:digest(receipt),row==null?null:row.get("advertiser"),config.get("payee"),config.get("share"),
            config.get("share_version"),row==null?null:rate(row),row==null?null:digest(str(row,"landing")+"|"+row.get("productId")));
    }
}
