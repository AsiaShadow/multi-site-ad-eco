package eco;

import java.util.*;
import jakarta.servlet.http.HttpServletRequest;
import static eco.ApiError.*;
import static eco.Util.*;

/** Publisher-scoped aggregates. Never return audience IDs or another publisher's income. */
final class IntegrationDao {
    interface Task {Object run()throws Exception;}

    static Object trace(Dao d,String trace,String site,String channel,String path,Map<String,Object> m,Task task)throws Exception{
        if(!Set.of("check","ad-requests","ad-events","products","campaigns","arrivals","orders","catalog","offline","measurement","list","category-mappings","identity","consents","behaviors","signal-proof","erase").contains(path))return task.run();
        int code=500;
        String rule=null,field=null;
        String slot=str(m,"slot");
        if(!slot.matches("[A-Z0-9_]{3,32}"))slot="";
        String operation=path.equals("ad-events")&&Set.of("DISPLAY","CLICK","VIEWABLE").contains(str(m,"type"))?str(m,"type"):path;
        if(operation.equals("category-mappings"))operation="category-map";
        long start=System.nanoTime();
        try{
            Object out=task.run();code=out==null?204:200;return out;
        }catch(ApiError e){
            code=e.code;
            var error=java.util.regex.Pattern.compile("^\\[(D0[1-6])] ([a-zA-Z0-9$.*\\[\\]/_]{1,40}) 不符合接入规范").matcher(e.getMessage());
            if(error.find()){rule=error.group(1);field=error.group(2);}
            throw e;
        }
        catch(IllegalArgumentException ex){code=400;throw ex;}
        finally{
            try{
                // Finish any failed or read-only idempotent transaction before logging.
                if(!d.c.getAutoCommit()){d.c.rollback();d.c.setAutoCommit(true);}
                if(!slot.isEmpty()&&d.one("SELECT 1 FROM slots WHERE site=? AND code=?",site,slot)==null)slot="";
                d.update("INSERT INTO integration_log(trace,site,slot,channel,operation,status_code,latency_ms,contract_rule,contract_field) VALUES(?,?,?,?,?,?,?,?,?)",
                    trace,site,slot,channel,operation,code,(System.nanoTime()-start)/1000000,rule,field);
                if(trace.startsWith("0"))d.update("DELETE FROM integration_log WHERE created<NOW()-INTERVAL 30 DAY LIMIT 200");
            }catch(java.sql.SQLException ignored){ /* observability failure must not reverse a charge */ }
        }
    }

    static Object load(Dao d,WorkspaceDao workspace,long uid,HttpServletRequest r)throws Exception{
        String site=Objects.toString(r.getParameter("site"),"");
        check(site.matches("[a-z][a-z0-9_]{1,11}"),"请选择发布站点");
        boolean admin=workspace.role().equals("ADMIN");
        boolean manager=PublisherSites.manages(workspace.owner(),uid);
        if(!admin){
            permit(workspace.role().equals("PUBLISHER"));
            String home=str(workspace.owner(),"site");
            permit(site.equals(home)||(manager&&d.one("SELECT 1 FROM members WHERE publisher_site=? AND site=?",home,site)!=null));
        }
        int days=Integer.parseInt(Objects.toString(r.getParameter("days"),"7"));
        check(Set.of(1,7,14,30).contains(days),"请选择有效周期");
        var info=d.one("""
            SELECT m.site,m.name,IF(p.site IS NULL,0,1) externalSite,p.origin,p.issued_at issuedAt,
               IF(m.status='ACTIVE' AND (parent.site IS NULL OR parent.status='ACTIVE'),1,0) active,
               IF(p.kind='PUBLISHER' AND EXISTS(SELECT 1 FROM site_policy sp JOIN claimed_origins co ON co.site=sp.site
                  WHERE sp.site=m.site AND BINARY co.origin=p.origin AND sp.registration='PARTNER' AND sp.serving=1 AND sp.channel IN ('DUAL','V3_ONLY')),1,0) webReady,
               IF(pp.enabled,1,0) privacyEnabled,IF(sk.site IS NULL,0,1) sandboxKeyReady
            FROM members m LEFT JOIN members parent ON parent.site=m.publisher_site
            LEFT JOIN partners p ON p.site=m.site LEFT JOIN partner_privacy pp ON pp.site=m.site
            LEFT JOIN sandbox_keys sk ON sk.site=m.site WHERE m.kind='PUBLISHER' AND m.site=?
            """,site);
        permit(info!=null);
        if(info.get("origin")==null&&Set.of("news","reels").contains(site)){
            info.put("origin",WebPlacement.address(d,site,null));
            info.put("webReady",d.one("SELECT 1 FROM site_policy WHERE site=? AND registration='CONFIG' AND serving=1 AND channel IN ('DUAL','V3_ONLY')",site)==null?0:1);
        }
        if(info.get("origin")==null)info.put("origin",BrowserMatches.origin(d,site));
        var slots=d.list("""
            SELECT s.code,s.label,s.enabled,s.width_px widthPx,s.height_px heightPx,
            COALESCE(s.layout,m.creative_format) layout,c.checked_at liveAt,i.checked_at sandboxAt
            FROM slots s JOIN members m ON m.site=s.site
            LEFT JOIN partner_checks c ON c.site=s.site AND c.slot=s.code
            LEFT JOIN integration_checks i ON i.site=s.site AND i.slot=s.code
            WHERE s.site=? ORDER BY s.enabled DESC,s.code
            """,site);
        // Apply filters before LIMIT. Cursor pagination stays stable when new receipts arrive.
        if("1".equals(r.getParameter("receipts"))){
            String slot=Objects.toString(r.getParameter("slot"),"");
            String channel=Objects.toString(r.getParameter("channel"),"");
            String prefix=Objects.toString(r.getParameter("trace"),"").strip().toLowerCase(Locale.ROOT);
            check(slots.stream().anyMatch(row->slot.equals(row.get("code"))),"广告位不属于该站点");
            check(Set.of("","sandbox","live","embed","web").contains(channel)&&prefix.matches("[0-9a-f]{0,16}"),"通道或追踪号无效");
            long before=Long.parseLong(Objects.toString(r.getParameter("before"),"0"));
            check(before>=0,"翻页参数无效");
            boolean issues="1".equals(r.getParameter("issues"));
            String progress=Objects.toString(r.getParameter("progress"),"");
            check(Set.of("","OPEN","DONE").contains(progress),"处理状态不正确");
            var page=d.list("""
                SELECT id,trace,slot,channel,operation,status_code statusCode,latency_ms latencyMs,created
                FROM integration_log l WHERE site=? AND created>=CURDATE()-INTERVAL ? DAY
                AND (?='' OR ((status_code=204 OR status_code>=400) AND
                (COALESCE((SELECT u.phase FROM incident_updates u WHERE u.receipt=l.id ORDER BY revision DESC LIMIT 1),'NEW')='DONE')=?))
                AND (slot=? OR slot='') AND (?='' OR channel=?) AND trace LIKE CONCAT(?,'%')
                AND (?=0 OR status_code=204 OR status_code>=400) AND (?=0 OR id<?)
                ORDER BY id DESC LIMIT 21
                """,site,days-1,progress,progress.equals("DONE"),slot,channel,channel,prefix,issues?1:0,before,before);
            long next=page.size()>20?num(page.get(19),"id"):0;
            if(next!=0)page.remove(20);
            if(!page.isEmpty()){
                var byId=new HashMap<Long,List<Map<String,Object>>>();
                for(var row:page)byId.put(num(row,"id"),new ArrayList<>());
                String args=String.join(",",Collections.nCopies(page.size(),"?"));
                var updates=d.list("SELECT receipt,revision,phase,memo,created FROM incident_updates WHERE receipt IN ("+args+") ORDER BY revision DESC",byId.keySet().toArray());
                for(var u:updates)byId.get(num(u,"receipt")).add(u);
                for(var row:page){
                    row.put("updates",byId.get(num(row,"id")));
                    row.remove("id");
                }
            }
            return obj("logs",page,"next",next);
        }
        var outcomes=d.list("""
            SELECT r.slot, COUNT(*) diagnosed,
                SUM(md.evidence<>'NONE') permitted,
                SUM(md.signal_count>0) withSignals,
                SUM(r.reason='LINKED_PRODUCT') productHits,
                SUM(r.reason='LINKED_CATEGORY') categoryHits,
                SUM(r.reason='CONTEXT') contextual,
                SUM(r.campaign IS NULL) unfilled
            FROM requests r JOIN match_diagnostics md ON md.request_id=r.id
            WHERE r.site=? AND r.created>=CURDATE()-INTERVAL ? DAY GROUP BY r.slot
            """,site,days-1);
        var incidents=d.list("""
            SELECT slot,COUNT(*) samples,SUM(status_code>=400) errors,SUM(status_code=204) noFill
            FROM integration_log WHERE site=? AND created>=CURDATE()-INTERVAL ? DAY GROUP BY slot
            """,site,days-1);
        var rows=d.list("""
            SELECT r.slot,DATE(r.created) day,COALESCE(c.mode,'NONE') mode,COUNT(*) requests,
                COUNT(r.campaign) filled,COUNT(e.request_id) displays,
                COUNT(IF(e.request_id IS NOT NULL,k.request_id,NULL)) clicks,COUNT(v.request_id) views,
                COALESCE(SUM(l.income),0) income,MAX(r.created) lastRequest
            FROM requests r LEFT JOIN campaigns c ON c.id=r.campaign
            LEFT JOIN events e ON e.request_id=r.id AND e.kind='DISPLAY'
            LEFT JOIN events v ON v.request_id=r.id AND v.kind='VIEWABLE'
            LEFT JOIN events k ON k.request_id=r.id AND k.kind='CLICK'
            LEFT JOIN ledger l ON l.request_id=r.id
            WHERE r.site=? AND r.created>=CURDATE()-INTERVAL ? DAY
            GROUP BY r.slot,DATE(r.created),COALESCE(c.mode,'NONE') ORDER BY day DESC,r.slot
            """,site,days-1);
        var logs=d.list("""
            SELECT trace,slot,channel,operation,status_code statusCode,latency_ms latencyMs,created
            FROM integration_log WHERE site=? AND created>=CURDATE()-INTERVAL ? DAY ORDER BY id DESC LIMIT 80
            """,site,days-1);
        var sandbox=d.list("""
            SELECT slot,COUNT(*) attempts,SUM(displayed) displays,SUM(viewed) views,SUM(clicked) clicks,MAX(created) lastSeen
            FROM sandbox_receipts WHERE site=? AND created>NOW()-INTERVAL 24 HOUR GROUP BY slot
            """,site);
        return obj("outcomes",outcomes,"incidents",incidents,"info",info,"slots",slots,"rows",rows,"logs",logs,"sandbox",sandbox,"canManage",admin||manager,"days",days);
    }
}
