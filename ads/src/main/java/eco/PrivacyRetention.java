package eco;

import jakarta.servlet.annotation.WebServlet;
import jakarta.servlet.http.*;
import java.io.IOException;
import java.util.concurrent.*;

/** Physical cleanup is independent of traffic and of the recommendation window. */
@WebServlet(value="/api/privacy-health",loadOnStartup=4)
public final class PrivacyRetention extends HttpServlet {
    protected void doGet(HttpServletRequest req,HttpServletResponse res)throws IOException{
        ApiError.permit(Auth.id(req)>0&&"ADMIN".equals(Auth.role(req))&&req.getHeader("X-Workspace")==null);
        String site=req.getParameter("site");
        ApiError.check(site!=null&&site.matches("[a-z][a-z0-9_]{1,11}"),"请选择站点");
        try(var d=new Dao()){
            var counts=d.one("""
                SELECT COUNT(IF(action='grant',1,NULL)) grantsCount,
                COUNT(IF(action IN ('revoke','revokeAll'),1,NULL)) revoked,
                COUNT(IF(action IN ('clear','erase'),1,NULL)) erased
                FROM privacy_journal WHERE site=? AND purpose<>'CONTROL' AND created>=NOW()-INTERVAL 24 HOUR
                """,site);
            counts.put("batch",d.one("""
                SELECT completed,purged,TIMESTAMPDIFF(MINUTE,completed,NOW()) ageMinutes
                FROM privacy_cleanup ORDER BY id DESC LIMIT 1
                """));
            Json.send(res,counts);
        }catch(java.sql.SQLException e){throw new IOException(e);}
    }
    private final ScheduledExecutorService timer=Executors.newSingleThreadScheduledExecutor();
    public void init(){timer.scheduleWithFixedDelay(this::purge,15,300,TimeUnit.SECONDS);}
    public void destroy(){timer.shutdownNow();}
    private void purge(){
        try(var d=new Dao()){
            int n=0;
            for(String q:new String[]{
                "DELETE FROM behaviors WHERE created<=NOW(3)-INTERVAL 14 DAY LIMIT 500",
                "DELETE FROM source_events WHERE created<=NOW(3)-INTERVAL 14 DAY LIMIT 500",
                "DELETE FROM signal_evidence WHERE expires<=NOW(3) LIMIT 500",
                "DELETE FROM event_receipts WHERE created<NOW()-INTERVAL 30 DAY LIMIT 500",
                "DELETE FROM identity_requests WHERE expires<=NOW(3) LIMIT 500",
                "DELETE FROM web_choices WHERE expires<=NOW(3) LIMIT 10000",
                "DELETE FROM web_auto_tickets WHERE expires<=NOW(3) LIMIT 10000",
                "DELETE FROM web_auto WHERE expires<=NOW(3) LIMIT 10000",
                "DELETE FROM web_sessions WHERE expires<=NOW(3) LIMIT 10000",
                "DELETE FROM web_sources WHERE touched<NOW(3)-INTERVAL 20 MINUTE LIMIT 10000",
                "DELETE FROM browser_tickets WHERE expires<=NOW(3) LIMIT 500",
                "DELETE FROM ad_consents WHERE closed=1 OR expires<=NOW(3) LIMIT 500",
                "DELETE FROM v3_requests WHERE expires<=NOW(3) LIMIT 500",
                "DELETE FROM sandbox_receipts WHERE created<NOW()-INTERVAL 1 DAY LIMIT 500",
                "DELETE FROM integration_log WHERE created<NOW()-INTERVAL 30 DAY LIMIT 500",
                "DELETE FROM privacy_journal WHERE created<NOW()-INTERVAL 90 DAY LIMIT 500",
                "DELETE FROM privacy_cleanup WHERE completed<NOW()-INTERVAL 30 DAY LIMIT 500",
                "DELETE FROM billing_samples WHERE created<NOW(3)-INTERVAL 30 DAY LIMIT 500",
                "DELETE FROM arrival_holds WHERE received<NOW(3)-INTERVAL 7 DAY LIMIT 500",
                "DELETE FROM effect_permissions WHERE expires<=NOW(3) LIMIT 500",
                "DELETE FROM effect_requests WHERE NOT EXISTS(SELECT 1 FROM effect_permissions p WHERE p.id=permission_id) LIMIT 500",
                "DELETE FROM signal_cutoffs WHERE NOT EXISTS(SELECT 1 FROM pair_grants g WHERE g.id=grant_id AND g.phase='ACTIVE' AND g.expires>NOW(3)) LIMIT 500",
                "DELETE FROM pair_grants WHERE (phase='REVOKED' OR expires<=NOW(3)) AND NOT EXISTS(SELECT 1 FROM signal_cutoffs s WHERE s.grant_id=pair_grants.id) LIMIT 500"
            })n+=d.update(q);
            d.update("INSERT INTO privacy_cleanup(purged) VALUES(?)",n);
        }catch(Exception e){getServletContext().log("Privacy retention failed: "+e.getClass().getSimpleName());}
    }
}

