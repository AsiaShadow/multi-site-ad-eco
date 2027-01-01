package eco;

import jakarta.servlet.annotation.WebServlet;
import jakarta.servlet.http.*;
import java.io.*;
import java.util.*;
import static eco.ApiError.*;
import static eco.Util.*;

@WebServlet({"/api/hub/*","/api/v2/*","/api/v3/*","/api/console/*"})
public class Platform extends HttpServlet {
    protected void service(HttpServletRequest r,HttpServletResponse res)throws IOException{
        try(var d=new Dao()){
            String path=Objects.toString(r.getPathInfo(),"").replaceFirst("^/","");
            String verb=r.getMethod();
            boolean post=verb.equals("POST");
            boolean v2=r.getServletPath().equals("/api/v2");
            if(r.getServletPath().equals("/api/v3")&&Set.of("adpulse-api.json","openapi.json").contains(path)&&"GET".equals(verb)){
                Json.send(res,SiteContract.openapi());return;
            }
            String trace=token().substring(0,16);
            if(!r.getServletPath().equals("/api/console"))res.setHeader("X-Trace-Id",trace);
            var data=(post||(v2&&"PUT".equals(verb)))?Json.read(r):new LinkedHashMap<String,Object>();
            Object out;
            if(r.getServletPath().equals("/api/v3")){
                permit(post);
                if(path.equals("provider-report"))out=Measurement.ingest(d,r.getHeader("X-Report-Key"),data);
                else out=V3.process(d,trace,Objects.requireNonNullElse(r.getHeader("X-Site"),""),r.getHeader("X-Key"),path,data);
            }else if(v2||r.getServletPath().equals("/api/hub")){
                String site=r.getHeader("X-Site");
                if(v2)path=PartnerResources.route(verb,path,data);
                permit((v2||post)&&site!=null&&site.matches("[a-z][a-z0-9_]{1,11}"));
                String key=r.getHeader("X-Key");
                if(!v2&&path.equals("recommend")){
                    permit(site.equals("mall")&&key!=null&&equal(Db.config.getProperty("key.mall"),key));
                    out=WebChoice.shop(d,data);
                }else if(!v2&&path.equals("recommend-config")){
                    permit(Set.of("news","reels").contains(site)&&key!=null&&equal(Db.config.getProperty("key."+site),key));
                    out=WebAuto.config(d,site,field(data,"host",240));
                }else out=V3.legacy(d,trace,site,key,path,data);
            }else if(post&&path.equals("commerce-intake")){
                out=CommerceIntake.apply(d,data);
            }else if(post&&path.equals("merchant")){
                out=MerchantDao.register(d,data);
            }else if(post&&path.equals("onboard")){
                out=PublisherSites.onboard(d,data);
            }else if(post&&path.equals("site-track")){
                out=PublisherSites.track(d,data);
            }else if("GET".equals(verb)&&path.equals("organizations")){
                out=AccessDao.organizations(d);
            }else if(post&&path.equals("enroll")){
                out=AccessDao.enroll(d,data);
            }else{
                long uid=Auth.id(r);String role=Auth.role(r);
                if(uid==0)throw new ApiError(401,"登录已过期");
                permit(Auth.allowed(role));
                boolean reading=verb.equals("GET")&&Set.of("dashboard","developer","connect-status","reconcile","billing-rules","measurement","addresses").contains(path);
                if(!reading){permit(post);d.begin();}
                var workspace=WorkspaceDao.resolve(d,uid,role,r.getHeader("X-Workspace"));
                if(reading&&path.equals("addresses")){
                    permit(workspace.role().equals("ADMIN"));
                    out=new SiteAddressDao(d).view();
                }else if(reading&&path.equals("billing-rules")){
                    permit(workspace.role().equals("ADMIN"));
                    out=BillingRules.load(d,r.getParameter("site"),r.getParameter("slot"));
                }else if(reading&&path.equals("reconcile")){
                    out=Reconciliation.load(d,workspace,uid,r);
                }else if(reading&&path.equals("connect-status")){
                    out=ConnectStatus.load(d,workspace,uid,r);
                }else if(reading){
                    out=path.equals("measurement")?Measurement.load(d,workspace,r.getParameter("days")):path.equals("developer")?IntegrationDao.load(d,workspace,uid,r):DashboardDao.load(d,uid,workspace,r);
                }else{
                    out=ConsoleService.action(d,uid,workspace,path,data);
                    AccessDao.audit(d,uid,path,data);
                    d.commit();
                }
            }
            res.setHeader("Cache-Control","no-store");
            if(out==null)res.setStatus(204);else Json.send(res,out);
        }catch(ApiError e){throw e;}
        catch(java.sql.SQLIntegrityConstraintViolationException ex){throw new ApiError(409,"记录重复或数据冲突");}
        catch(IllegalArgumentException|IOException ex){throw ex;}
        catch(Exception ex){throw new IOException(ex);}
    }
}
