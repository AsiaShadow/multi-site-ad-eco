package eco;

import jakarta.servlet.annotation.WebServlet;
import jakarta.servlet.http.*;
import java.io.*;
import java.util.*;
import static eco.ApiError.*;
import static eco.Util.*;

@WebServlet("/bridge/*")
public class Bridge extends HttpServlet {
    protected void service(HttpServletRequest r,HttpServletResponse res)throws IOException{
        res.setHeader("Cache-Control","no-store");
        res.setHeader("Vary","Origin");
        try(var d=new Dao()){
            String origin=r.getHeader("Origin");
            boolean sandbox="/sandbox".equals(r.getPathInfo());
            // Embedded previews send no cookies and need no permission to process user interests.
            // Preflight has only an Origin. The actual POST must also match the exact site and slot.
            permit(origin!=null);
            if(sandbox){
                permit(d.one("""
                    SELECT 1 FROM partners p JOIN members m ON m.site=p.site
                    JOIN site_policy sp ON sp.site=m.site
                    WHERE BINARY p.origin=? AND p.kind='PUBLISHER' AND m.kind='PUBLISHER'
                      AND sp.serving=1 AND sp.channel IN ('DUAL','V3_ONLY') AND
                    """+PublisherSites.ACTIVE,origin)!=null);
            }else permit(BrowserMatches.allowed(d,origin));
            res.setHeader("Access-Control-Allow-Origin",origin);
            if(!sandbox)res.setHeader("Access-Control-Allow-Credentials","true");
            if("OPTIONS".equals(r.getMethod())){
                res.setHeader("Access-Control-Allow-Methods","POST");
                res.setHeader("Access-Control-Allow-Headers","Content-Type");
                res.setStatus(204);return;
            }
            permit("POST".equals(r.getMethod())&&Objects.toString(r.getContentType(),"").startsWith("application/json"));
            var m=Json.read(r);
            if(sandbox){
                String site=field(m,"site",12);
                permit(origin.equals(BrowserMatches.origin(d,site))&&d.one("SELECT 1 FROM partners WHERE site=?",site)!=null);
                String trace=token().substring(0,16);
                res.setHeader("X-Trace-Id",trace);
                res.setHeader("Access-Control-Expose-Headers","X-Trace-Id");
                String operation=m.containsKey("type")?"ad-events":"ad-requests";
                m.remove("site");
                check(!m.containsKey("environment")&&!m.containsKey("visitor")&&!m.containsKey("subject")&&!m.containsKey("ticket"),"嵌入演示仅限无身份沙箱");
                // Older public tags supplied neither an event ID nor a category.
                if(m.get("context") instanceof Map<?,?> ctx&&ctx.isEmpty())m.remove("context");
                if(m.containsKey("type"))m.putIfAbsent("eventId",digest(str(m,"eventToken")+"|"+str(m,"type")));
                m.put("environment","sandbox");
                SiteContract.checkWire(operation,m,true);
                SitePolicy.allow(d,site,operation,m,true,true);
                m.remove("environment");
                Json.send(res,IntegrationDao.trace(d,trace,site,"embed",operation,m,()->V3.sandbox(d,site,m)));return;
            }
            permit(Db.origin.startsWith("https:")&&origin.startsWith("https:"));
            String hash=digest(field(m,"challenge",64));
            d.begin();
            var t=d.one("""
                SELECT t.* FROM browser_tickets t JOIN ad_consents a ON a.id=t.consent JOIN members m ON m.site=a.site
                WHERE t.challenge=? AND BINARY t.origin=? AND t.expires>NOW(3) AND t.proof IS NULL
                AND a.expires>NOW(3) AND a.closed=0 AND
                """+PublisherSites.ACTIVE+" FOR UPDATE",hash,origin);
            permit(t!=null);
            String raw="";
            if(r.getCookies()!=null)for(var c:r.getCookies())if("__Host-eco".equals(c.getName())&&c.getValue().matches("[a-f0-9]{64}"))raw=c.getValue();
            if("/probe".equals(r.getPathInfo())){
                permit(t.get("probe")==null);
                if(raw.isEmpty()){
                    if(!"signal".equals(t.get("purpose"))){res.setStatus(204);return;}
                    raw=token();
                    res.addHeader("Set-Cookie","__Host-eco="+raw+"; Path=/; Max-Age=1209600; Secure; HttpOnly; SameSite=None");
                }
                d.update("UPDATE browser_tickets SET probe=? WHERE challenge=?",digest(raw),hash);
                d.commit();Json.send(res,obj("ok",true));return;
            }
            permit("/prove".equals(r.getPathInfo())&&!raw.isEmpty()&&equal(digest(raw),str(t,"probe")));
            String ticket=token();
            d.update("UPDATE browser_tickets SET proof=?,browser=probe WHERE challenge=?",digest(ticket),hash);
            d.commit();Json.send(res,obj("ticket",ticket));
        }catch(ApiError e){Auth.fail(res,e.code,e.getMessage());}
        catch(Exception e){Auth.fail(res,400,"请求无效");}
    }
}
