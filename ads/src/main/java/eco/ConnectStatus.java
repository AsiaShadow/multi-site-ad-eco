package eco;

import java.util.*;
import jakarta.servlet.http.HttpServletRequest;
import static eco.ApiError.*;
import static eco.Util.*;

/** Authenticated connection feedback only. No audience IDs, bodies, keys or callback URLs. */
final class ConnectStatus {
    static Object load(Dao d,WorkspaceDao ws,long uid,HttpServletRequest r)throws Exception{
        String site=Objects.toString(r.getParameter("site"),"");
        String trace=Objects.toString(r.getParameter("trace"),"").strip().toLowerCase(Locale.ROOT);
        String slot=Objects.toString(r.getParameter("slot"),"");
        check(site.matches("[a-z][a-z0-9_]{1,11}")&&trace.matches("[0-9a-f]{0,16}")&&
            (slot.isEmpty()||slot.matches("[A-Z0-9_]{3,32}")),"请核对站点、广告位和追踪号");
        boolean admin=ws.role().equals("ADMIN");
        boolean manager=PublisherSites.manages(ws.owner(),uid);
        if(!admin){
            permit(ws.owner()!=null&&Set.of("PUBLISHER","ADVERTISER").contains(ws.role()));
            String home=str(ws.owner(),"site");
            permit(home.equals(site)||manager&&d.one("SELECT 1 FROM members WHERE site=? AND publisher_site=? AND kind='PUBLISHER'",site,home)!=null);
        }
        var info=d.one("""
            SELECT m.site,m.kind,m.name,IF(p.site IS NULL,0,1) externalSite,p.origin,p.issued_at issuedAt,p.checked_at checkedAt,sp.channel,sp.serving,sp.catalog,
              IF(sp.registration='PARTNER' AND p.kind='PUBLISHER' AND EXISTS(SELECT 1 FROM claimed_origins co WHERE co.site=p.site AND BINARY co.origin=p.origin),1,0) webReady,
              IF(m.status='ACTIVE' AND (parent.site IS NULL OR parent.status='ACTIVE'),1,0) active
            FROM members m LEFT JOIN partners p ON p.site=m.site AND p.kind=m.kind JOIN site_policy sp ON sp.site=m.site
            LEFT JOIN members parent ON parent.site=m.publisher_site WHERE m.site=? AND (p.site IS NOT NULL OR (sp.registration='CONFIG' AND m.kind='PUBLISHER' AND m.site IN ('news','reels')))
            """,site);
        permit(info!=null);
        if(info.get("origin")==null){
            info.put("origin",WebPlacement.address(d,site,null));
            info.put("webReady",1);
        }
        info.put("recommend","PUBLISHER".equals(info.get("kind"))&&!WebChoice.shopOrigin(d,site,str(info,"origin")).isEmpty());
        var slots=d.list("""
            SELECT s.code,s.label,s.enabled,COALESCE(s.layout,m.creative_format) layout,
            c.checked_at liveAt,i.checked_at sandboxAt
            FROM slots s JOIN members m ON m.site=s.site
            LEFT JOIN partner_checks c ON c.site=s.site AND c.slot=s.code
            LEFT JOIN integration_checks i ON i.site=s.site AND i.slot=s.code
            WHERE s.site=? ORDER BY s.enabled DESC,s.code
            """,site);
        check(slot.isEmpty()||slots.stream().anyMatch(x->slot.equals(x.get("code"))),"请选择本站广告位");
        var steps=d.list("""
            SELECT l.slot,l.channel,l.operation,MAX(l.created) lastAt
            FROM integration_log l LEFT JOIN partners p USING(site)
            WHERE l.site=? AND l.created>=NOW()-INTERVAL 24 HOUR AND l.status_code=200
              AND (l.channel IN ('web','embed') OR l.created>=p.issued_at)
              AND l.operation IN ('DISPLAY','VIEWABLE','CLICK','products','ad-requests')
            GROUP BY l.slot,l.channel,l.operation
            """,site);
        var logs=d.list("""
            SELECT trace,slot,channel,operation,status_code statusCode,latency_ms latencyMs,created,
              contract_rule ruleCode,contract_field fieldName
            FROM integration_log WHERE site=? AND created>=NOW()-INTERVAL 30 DAY
              AND (?='' OR slot=? OR slot='') AND trace LIKE CONCAT(?,'%') ORDER BY id DESC LIMIT 12
            """,site,slot,slot,trace);
        return obj("info",info,"canManage",admin||manager,"slots",slots,"steps",steps,"logs",logs);
    }
}
