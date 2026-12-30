package eco;

import java.util.*;
import static eco.ApiError.*;
import static eco.Util.*;

import static eco.Delivery.rate;

final class DeliveryDao {
    private final Dao db;
    private final String site;
    DeliveryDao(Dao db,String site){this.db=db;this.site=site;}
    Map<String,Object> candidate(long uid,String interest,String context)throws Exception{
        return db.one("""
            SELECT c.*,w.product_path,w.name brand,w.balance,COALESCE(p.score,0) score,
            CASE WHEN EXISTS (SELECT 1 FROM behaviors b JOIN pair_grants g ON g.id=b.uid AND g.source_site=c.advertiser WHERE b.uid=? AND b.product_id=c.productId AND b.created>NOW()-INTERVAL 14 DAY) THEN 4
            WHEN p.score>0 THEN 3 WHEN c.category=? THEN 2 WHEN c.category=? THEN 1 ELSE 0 END tier,
            (SELECT COUNT(*) FROM requests r JOIN events e ON e.request_id=r.id AND e.kind='VIEWABLE'
             WHERE r.uid=? AND r.site=? AND r.campaign=c.id AND r.created>=CURDATE()) freq,
            (SELECT COALESCE(SUM(amount),0) FROM ledger WHERE campaign=c.id AND created>=CURDATE()) today,
            IF(c.mode='CPC',c.price,c.price DIV 1000) cost
            FROM campaigns c JOIN members w ON w.site=c.advertiser AND w.status='ACTIVE' LEFT JOIN
            (SELECT category,SUM(weight*POW(0.5,TIMESTAMPDIFF(MICROSECOND,created,NOW(3))/86400000000)) score
             FROM behaviors WHERE uid=? AND created>NOW()-INTERVAL 14 DAY GROUP BY category) p ON p.category=c.category
            WHERE NOT EXISTS(SELECT 1 FROM catalog_items i WHERE i.site=c.advertiser AND i.product_id=c.productId
                AND (i.available=0 OR BINARY i.landing<>BINARY c.landing OR i.category<>c.category))
            AND c.status='APPROVED' AND c.media IN ('all',?) AND (startDate IS NULL OR startDate<=CURDATE())
            AND (endDate IS NULL OR endDate>=CURDATE())
            HAVING cost<=balance AND spent+cost<=budget AND today+cost<=daily AND (freq<3 OR ?=0)
            ORDER BY tier DESC,score DESC,(c.media<>'all') DESC,freq ASC,c.id ASC LIMIT 1
            """,uid,interest,context,uid,site,uid,site,uid);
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
