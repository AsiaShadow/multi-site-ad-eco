package eco;

import java.util.*;
import static eco.ApiError.*;
import static eco.Util.*;

import jakarta.servlet.http.HttpServletRequest;

final class DashboardDao {
    static Object load(Dao d,long uid,WorkspaceDao workspace,HttpServletRequest r)throws Exception{
        String role=workspace.role();
        boolean admin=role.equals("ADMIN"),pub=role.equals("PUBLISHER");
        permit(pub||admin||role.equals("ADVERTISER"));
        var owner=workspace.owner();
        if(!admin)permit(owner!=null&&role.equals(owner.get("kind"))&&owner.get("status").equals("ACTIVE"));
        String site=Objects.toString(r.getParameter("site"),"");
        boolean manager=pub&&PublisherSites.manages(owner,uid);
        String home=pub?str(owner,"site"):"";
        String scope="(m.site=? OR (? AND m.publisher_site=?))";
        var filter=Objects.toString(r.getParameter("plan"),"");
        long plan=filter.isBlank()?0:Long.parseLong(filter);
        int days=Math.min(90,Math.max(1,Integer.parseInt(Objects.toString(r.getParameter("days"),"7"))));
        var addresses=new SiteAddressDao(d);
        var out=obj("siteOrigins",addresses.origins,"mallOrigin",addresses.mallOrigin(),"assetsBase",addresses.assetsBase(),"owner",owner,"days",days,"linkedSite",workspace.linkedSite());
        var directory=d.list("""
            SELECT m.site,m.kind,m.name,m.media_type mediaType,m.creative_format creativeFormat,
            IF(m.status='ACTIVE' AND (parent.site IS NULL OR parent.status='ACTIVE'),'ACTIVE','FROZEN') status,
            m.publisher_site publisher,IF(?,m.balance,NULL) balance,IF(?,p.origin,NULL) origin,
            IF(?,p.checked_at,NULL) checkedAt,IF(?,p.issued_at,NULL) issuedAt,
            (SELECT COUNT(*) FROM slots s WHERE s.site=m.site AND enabled=1) liveSlots
            FROM members m LEFT JOIN partners p ON p.site=m.site LEFT JOIN members parent ON parent.site=m.publisher_site
            WHERE NOT ? OR
            """+scope+" ORDER BY m.owner_id IS NULL,m.owner_id,m.site",pub,admin||pub,admin||pub,admin||pub,pub,home,manager,home);
        out.put("directory",directory);
        if(role.equals("ADVERTISER"))out.put("merchant",d.one("SELECT m.kind,m.contact,w.name FROM merchants m JOIN members w USING(site) WHERE m.site=?",owner.get("site")));
        if(admin||manager)PublisherSites.requests(d,out,admin,home);
        CommerceIntake.dashboard(d,out,workspace,uid);
        if(pub){
            out.put("manager",manager);
            String selected=site;
            if(!site.isEmpty()&&directory.stream().noneMatch(x->selected.equals(x.get("site"))))site=home;
            out.put("selectedSite",site);
            long balance=0;
            for(var m:directory)if(site.isEmpty()||site.equals(m.get("site")))balance+=num(m,"balance");
            out.put("balance",balance);
        }
        if(!pub)out.put("plans",Delivery.plans(d,admin?"":str(owner,"site")));
        if(admin||pub)out.put("slots",d.list("SELECT s.* FROM slots s JOIN members m ON m.site=s.site WHERE (? OR "+scope+") AND (?='' OR s.site=?) ORDER BY s.site,s.code",admin,home,manager,home,site,site));
        if(admin){
            out.put("integrity",IntegrityGuard.overview(d));
            out.put("applications",d.list("SELECT a.*,u.username FROM applications a JOIN users u ON u.id=a.uid ORDER BY (a.status='PENDING') DESC,a.id DESC"));
            out.put("sitePolicies",d.list("SELECT sp.*,m.name,m.kind,m.status,p.origin,p.checked_at checkedAt,p.issued_at issuedAt,COALESCE(pp.enabled,0) sharing FROM site_policy sp JOIN members m USING(site) LEFT JOIN partner_privacy pp USING(site) LEFT JOIN partners p USING(site) ORDER BY m.name"));
            out.put("members",d.list("SELECT m.*,p.origin,p.checked_at,(SELECT COUNT(*) FROM partner_privacy pp WHERE pp.site=m.site AND enabled=1) privacyEnabled,b.advertiser linkedSite FROM members m LEFT JOIN partners p ON p.site=m.site LEFT JOIN business_links b ON b.publisher=m.site"));
            out.put("profiles",d.list("SELECT uid,category,g.source_site sourceSite,g.target,LEAST(g.expires,MAX(created)+INTERVAL 14 DAY) validUntil,ROUND("+Delivery.SCORE+",2) score,COUNT(*) activity,MAX(created) updated FROM behaviors JOIN pair_grants g ON g.id=uid WHERE g.phase='ACTIVE' AND g.expires>NOW() AND created>NOW()-INTERVAL 14 DAY GROUP BY uid,category,g.source_site,g.target,g.expires ORDER BY updated DESC LIMIT 150"));
            out.put("audit",d.list("SELECT * FROM audit_log ORDER BY id DESC LIMIT 80"));
            out.put("requests",d.list("SELECT r.id,r.site,r.slot,r.campaign,r.uid,r.reason,r.created,md.evidence,md.signal_count signalCount,md.fallback,l.amount,l.kind,(SELECT GROUP_CONCAT(e.kind ORDER BY e.created) FROM events e WHERE e.request_id=r.id) AS steps FROM requests r LEFT JOIN match_diagnostics md ON md.request_id=r.id LEFT JOIN ledger l ON l.request_id=r.id ORDER BY r.id DESC LIMIT 100"));
        }
        String filters=" WHERE r.created>=CURDATE()-INTERVAL ? DAY AND (?='' OR r.site=?) AND (?=0 OR r.campaign=?) ";
        Object[] args={days-1,site,site,plan,plan};
        if(!admin&&!pub){
            filters+=" AND EXISTS(SELECT 1 FROM campaigns cp WHERE cp.id=r.campaign AND cp.advertiser=?) ";
            args=new Object[]{days-1,site,site,plan,plan,owner.get("site")};
        }
        String summary="""
            SELECT COUNT(*) requests,COUNT(r.campaign) filled,COUNT(v.request_id) displays,COUNT(i.request_id) views,COUNT(k.request_id) clicks, COUNT(IF(v.request_id IS NOT NULL,k.request_id,NULL)) matchedClicks, COUNT(IF(v.request_id IS NOT NULL,i.request_id,NULL)) matchedViews,
            COUNT(IF(tc.phase IN ('HELD','APPEALED'),1,NULL)) pendingEvents,
            COALESCE(SUM(l.amount),0) amount,COALESCE(SUM(l.income),0) income,COALESCE(SUM(l.fee),0) fee,
            DATE(r.created) AS day,r.site,r.campaign,r.slot
            FROM requests r LEFT JOIN events v ON v.request_id=r.id AND v.kind='DISPLAY'
             LEFT JOIN traffic_cases tc ON tc.request_id=r.id AND tc.phase<>'RELEASED'
             LEFT JOIN events i ON i.request_id=r.id AND i.kind='VIEWABLE' AND (tc.kind IS NULL OR tc.kind<>'VIEWABLE')
             LEFT JOIN events k ON k.request_id=r.id AND k.kind='CLICK' AND (tc.kind IS NULL OR tc.kind<>'CLICK')
             LEFT JOIN ledger l ON l.request_id=r.id
            """;
        if(pub){
            filters+=" AND EXISTS (SELECT 1 FROM members m WHERE m.site=r.site AND "+scope+") ";
            args=new Object[]{days-1,site,site,plan,plan,home,manager,home};
        }
        var stats=d.list(summary+filters+" GROUP BY DATE(r.created),r.site,r.campaign,r.slot ORDER BY day",args);
        var ledger=d.list("SELECT l.*,r.slot"+(admin?",r.payer,r.payee,r.share_pct,r.share_version,r.unit_cost":"")+" FROM ledger l JOIN requests r ON r.id=l.request_id"+filters+" ORDER BY l.id DESC",args);
        if(!admin)for(var rows:List.of(stats,ledger))for(var row:rows){row.remove("fee");row.remove(pub?"amount":"income");}
        out.put("stats",stats);out.put("ledger",ledger);
        Operations.load(d,out,workspace,uid);
        return out;
    }
}
