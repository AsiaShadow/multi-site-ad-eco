package eco;

import java.util.*;
import static eco.Util.*;
import static eco.ApiError.*;

/** A restriction is scoped to one capability. It never blocks erasure or unwinds a ledger. */
final class IntegrityGuard {
    static final String VERSION="4.0-01";
    static boolean limited(Dao d,String site,String capability)throws Exception{
        return d.one("SELECT 1 FROM integrity_limits WHERE site=? AND capability=? AND stopped IS NOT NULL",site,capability)!=null;
    }
    static void strike(Dao d,String site,String capability)throws Exception{
        d.update("""
            INSERT INTO integrity_limits(site,capability,strikes) VALUES(?,?,1)
            ON DUPLICATE KEY UPDATE
              strikes=IF(started<NOW(3)-INTERVAL 60 SECOND,1,strikes+1),
              started=IF(started<NOW(3)-INTERVAL 60 SECOND,NOW(3),started)
            """,site,capability);
        d.update("""
            UPDATE integrity_limits SET stopped=NOW(3),revision=revision+1
            WHERE site=? AND capability=? AND stopped IS NULL AND strikes>=3
            """,site,capability);
    }
    static Object resume(Dao d,long uid,Map<String,Object> data)throws Exception{
        String site=field(data,"site",12),cap=field(data,"capability",16);
        check(Set.of("SIGNALS","BILLING").contains(cap)&&Boolean.TRUE.equals(data.get("verified")),"请先核对整改结果");
        var row=d.one("""
            SELECT g.revision,IF(p.site IS NULL OR p.checked_at>g.stopped OR
                (g.capability='BILLING' AND p.kind='PUBLISHER' AND p.issued_at IS NULL AND EXISTS(
                 SELECT 1 FROM integration_log l JOIN slots s ON s.site=l.site AND s.code=l.slot AND s.enabled=1
                 WHERE l.site=g.site AND l.channel='web' AND l.operation='VIEWABLE' AND l.status_code=200
                 AND l.created>g.stopped)),1,0) ready
            FROM integrity_limits g JOIN members m ON m.site=g.site LEFT JOIN partners p ON p.site=g.site
            WHERE g.site=? AND g.capability=? AND g.stopped IS NOT NULL AND m.status='ACTIVE' FOR UPDATE
            """,site,cap);
        if(row==null||num(row,"revision")!=num(data,"revision"))throw new ApiError(409,"状态已变化，请刷新后再试");
        check(num(row,"ready")==1,"请先完成后端复验，纯网页站点需收到新的有效可见回执，再由管理员复核恢复");
        d.update("""
            UPDATE integrity_limits SET strikes=0,stopped=NULL,started=NOW(3),resumed=NOW(3),reviewer=?,revision=revision+1
            WHERE site=? AND capability=?
            """,uid,site,cap);
        return obj("ok",true);
    }
    static Object overview(Dao d)throws Exception{
        var totals=d.one("""
            SELECT COUNT(IF(phase='DECLARED',1,NULL)) declared,
                   COUNT(IF(phase='CORROBORATED',1,NULL)) corroborated,
                   COUNT(IF(phase='HELD',1,NULL)) held,COUNT(IF(phase='IGNORED',1,NULL)) ignored
            FROM signal_evidence WHERE created>=NOW()-INTERVAL 24 HOUR
            """);
        var requests=d.one("""
            SELECT COUNT(IF(r.campaign IS NOT NULL AND md.evidence='NONE' AND (t.phase IS NULL OR t.phase='RELEASED'),1,NULL)) ordinary,
              COUNT(IF(r.campaign IS NOT NULL AND md.evidence<>'NONE' AND (t.phase IS NULL OR t.phase='RELEASED'),1,NULL)) authorized,
              COUNT(IF(t.phase IN ('HELD','APPEALED'),1,NULL)) held
            FROM requests r JOIN match_diagnostics md ON md.request_id=r.id
            LEFT JOIN traffic_cases t ON t.request_id=r.id WHERE r.created>=NOW()-INTERVAL 24 HOUR
            """);
        var limits=d.list("""
            SELECT g.site,g.capability,g.stopped,g.revision,m.name,IF(p.site IS NULL OR p.checked_at>g.stopped OR
                (g.capability='BILLING' AND p.kind='PUBLISHER' AND p.issued_at IS NULL AND EXISTS(
                 SELECT 1 FROM integration_log l JOIN slots s ON s.site=l.site AND s.code=l.slot AND s.enabled=1
                 WHERE l.site=g.site AND l.channel='web' AND l.operation='VIEWABLE' AND l.status_code=200
                 AND l.created>g.stopped)),1,0) ready
            FROM integrity_limits g JOIN members m USING(site) LEFT JOIN partners p USING(site)
            WHERE g.stopped IS NOT NULL ORDER BY g.stopped DESC
            """);
        var signals=d.list("""
            SELECT site,LEFT(event_ref,12) eventCode,reason,version,created FROM signal_evidence
            WHERE phase='HELD' AND expires>NOW(3) ORDER BY created DESC LIMIT 100
            """);
        return obj("totals",totals,"requests",requests,"signals",signals,"limits",limits,"version",VERSION);
    }

    /** Reserve a sanitized event key inside the transaction that writes the business result. */
    static void event(Dao d,String site,String channel,Map<String,Object> m,String token,String slot)throws Exception{
        String kind=field(m,"type",12);
        String key=digest(m.containsKey("eventId")?field(m,"eventId",100):"legacy|"+token+"|"+kind);
        String fingerprint=digest(token+"|"+slot+"|"+kind+"|"+str(m,"requestId"));
        d.update("""
            INSERT INTO event_receipts(site,channel,event_ref,fingerprint,version) VALUES(?,?,?,?,?)
            ON DUPLICATE KEY UPDATE event_ref=event_ref
            """,site,channel,key,fingerprint,VERSION);
        var previous=d.one("SELECT fingerprint FROM event_receipts WHERE site=? AND channel=? AND event_ref=? FOR UPDATE",site,channel,key);
        if(!equal(str(previous,"fingerprint"),fingerprint))throw new ApiError(409,"事件编号已用于其他参数");
    }
}
