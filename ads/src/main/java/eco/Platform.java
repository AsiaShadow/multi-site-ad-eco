package eco;

import jakarta.servlet.annotation.WebServlet;
import jakarta.servlet.http.*;
import java.io.*;
import java.util.*;
import static eco.ApiError.*;
import static eco.Util.*;

@WebServlet({"/api/hub/*","/api/v2/*","/api/console/*"})
public class Platform extends HttpServlet {
    protected void service(HttpServletRequest r,HttpServletResponse res)throws IOException{
        try(var d=new Dao()){
            String path=Objects.toString(r.getPathInfo(),"").replaceFirst("^/","");
            String verb=r.getMethod();
            boolean post=verb.equals("POST");
            boolean v2=r.getServletPath().equals("/api/v2");
            var data=(post||(v2&&"PUT".equals(verb)))?Json.read(r):new LinkedHashMap<String,Object>();
            Object out;
            if(v2||r.getServletPath().equals("/api/hub")){
                String site=r.getHeader("X-Site");
                if(v2)path=PartnerResources.route(verb,path,data);
                permit((v2||post)&&site!=null&&site.matches("[a-z][a-z0-9_]{1,11}"));
                String key=r.getHeader("X-Key");
                AccessDao.authenticate(d,site,key);
                out=new Delivery(d,site,data).process(path);
                if(path.equals("check"))AccessDao.checked(d,site,key);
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
                boolean reading=verb.equals("GET")&&path.equals("dashboard");
                if(!reading){permit(post);d.begin();}
                var workspace=WorkspaceDao.resolve(d,uid,role,r.getHeader("X-Workspace"));
                if(reading){
                    out=DashboardDao.load(d,uid,workspace,r);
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
