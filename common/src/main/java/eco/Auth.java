package eco;

import jakarta.servlet.*;
import jakarta.servlet.annotation.*;
import jakarta.servlet.http.*;
import java.io.*;
import java.util.*;
import static eco.Util.*;
import static eco.ApiError.*;

@WebFilter("/api/*")
public class Auth implements Filter {
    public static long id(HttpServletRequest req){
        var s=req.getSession(false);
        return s!=null && s.getAttribute("uid") instanceof Long x?x:0;
    }
    public static String role(HttpServletRequest req){
        return id(req)>0?String.valueOf(req.getSession().getAttribute("role")):"";
    }
    static String cookie(HttpServletRequest req){
        if(req.getCookies()!=null)for(var c:req.getCookies())if(c.getName().equals("device_"+Db.site))return c.getValue();
        return null;
    }
    static void device(HttpServletResponse res,String value){
        var c=new Cookie("device_"+Db.site,value==null?"":value);
        c.setHttpOnly(true);c.setSecure(Db.origin.startsWith("https:"));c.setPath("/"+Db.site);
        c.setAttribute("SameSite","Lax");c.setMaxAge(value==null?0:1209600);res.addCookie(c);
    }
    static Long withdraw(Dao d,HttpServletRequest req)throws Exception{
        var session=req.getSession(false);
        if(session==null||!(session.getAttribute("coop") instanceof String ref))return null;
        session.removeAttribute("coop");
        return d.insert("INSERT INTO outbox(message) VALUES(?)",Json.M.writeValueAsString(obj("route","consents","action","revoke","visitor",ref)));
    }
    static boolean clearRecommendations(Dao dao,HttpServletRequest req,HttpServletResponse res)throws Exception{
        var session=req.getSession(false);
        if(session!=null)synchronized(session){return clearRecommendations(dao,req,res,session);}
        return clearRecommendations(dao,req,res,null);
    }
    private static boolean clearRecommendations(Dao dao,HttpServletRequest req,HttpServletResponse res,HttpSession session)throws Exception{
        var owners=new HashSet<String>();
        String persistent=MallTicket.owner(req);
        if(!persistent.isEmpty()){
            owners.add(persistent);
            MallTicket.remember(res,"");
        }
        if(session!=null){
            if(session.getAttribute("webOwner") instanceof String ref)owners.add(ref);
            session.removeAttribute("webOwner");session.removeAttribute("webView");
        }
        boolean pending=false;
        for(String ref:owners){
            var msg=obj("route","recommend","action","reset","owner",ref);
            long id=dao.insert("INSERT INTO outbox(message,due) VALUES(?,NOW()+INTERVAL 8 SECOND)",Json.M.writeValueAsString(msg));
            try{
                if(HubClient.post("recommend",msg).statusCode()==200){
                    dao.update("DELETE FROM outbox WHERE id=?",id);
                    continue;
                }
            }catch(IOException ignored){ /* durable retry */ }
            pending=true;
        }
        return pending;
    }
    static void forget(Dao dao,HttpServletRequest req,HttpServletResponse res)throws Exception{
        if("mall".equals(Db.site))clearRecommendations(dao,req,res);
        withdraw(dao,req);
        var old=cookie(req);
        if(old!=null)dao.update("DELETE FROM devices WHERE token=?",digest(old));
        device(res,null);
        if(req.getSession(false)!=null)req.getSession().invalidate();
    }
    static boolean allowed(String role){
        return !"ads".equals(Db.site)||Set.of("ADMIN","PUBLISHER","ADVERTISER").contains(role);
    }
    static void login(Dao d,Map<String,Object> u,boolean remember,boolean auto,HttpServletRequest req,HttpServletResponse res)throws Exception{
        permit(allowed(str(u,"role")));
        forget(d,req,res);
        var s=req.getSession(true);req.changeSessionId();
        s.setAttribute("uid",num(u,"id"));s.setAttribute("role",str(u,"role"));
        if(remember||auto){
            var raw=token();
            d.update("INSERT INTO devices VALUES(?,?,?,NOW()+INTERVAL 14 DAY)",digest(raw),id(req),auto?1:0);
            device(res,raw);
        }
    }
    static boolean resume(HttpServletRequest req,HttpServletResponse res,boolean explicit)throws Exception{
        String raw=cookie(req);if(raw==null)return false;
        try(var d=new Dao()){
            d.begin();
            var u=d.one("SELECT u.id,u.role,d.auto_login FROM devices d JOIN users u ON d.uid=u.id WHERE token=? AND expires>NOW() FOR UPDATE",digest(raw));
            if(u==null||!allowed(str(u,"role")))return false;
            boolean auto=num(u,"auto_login")==1;
            if(!auto&&!explicit)return false;
            login(d,u,true,auto,req,res);d.commit();return true;
        }
    }
    public void doFilter(ServletRequest a, ServletResponse b, FilterChain chain)throws IOException,ServletException{
        var r=(HttpServletRequest)a;var res=(HttpServletResponse)b;
        r.setCharacterEncoding("UTF-8");res.setCharacterEncoding("UTF-8");
        res.setHeader("X-Content-Type-Options","nosniff");res.setHeader("Cache-Control","no-store");
        try{
            if("mall".equals(Db.site)&&"GET".equals(r.getMethod())&&r.getRequestURI().equals("/mall/api/local/products")
                &&r.getHeader("Origin")!=null&&r.getHeader("Origin").equals(Db.config.getProperty("ads.browserOrigin"))){
                res.setHeader("Access-Control-Allow-Origin",r.getHeader("Origin"));res.setHeader("Vary","Origin");
            }
            if(!"GET".equals(r.getMethod())){
                String origin=r.getHeader("Origin");
                permit(origin==null||origin.equals(Db.origin));
                permit(!"cross-site".equals(r.getHeader("Sec-Fetch-Site")));
                boolean upload="reels".equals(Db.site)&&"/api/local/studio".equals(r.getServletPath())&&
                    Objects.toString(r.getContentType(),"").startsWith("multipart/form-data");
                if(!upload && r.getContentLengthLong()>0 && !Objects.toString(r.getContentType(),"").startsWith("application/json"))
                    throw new ApiError(415,"请使用 JSON 请求");
            }
            if(id(r)>0&&Db.site.equals("ads")){
                try(var db=new Dao()){
                    var u=db.one("SELECT role FROM users WHERE id=?",id(r));
                    if(u==null||!allowed(role(r))||!role(r).equals(str(u,"role")))r.getSession().invalidate();
                }
            }
            if(id(r)==0 && !r.getRequestURI().endsWith("/logout"))resume(r,res,false);
            chain.doFilter(a,b);
        }catch(ApiError ex){fail(res,ex.code,ex.getMessage());}
        catch(IllegalArgumentException|com.fasterxml.jackson.core.JsonProcessingException ex){fail(res,400,"数据格式有误");}
        catch(Exception ex){
            r.getServletContext().log("API "+r.getRequestURI(),ex);
            fail(res,500,"服务暂时不可用，请稍后重试");
        }
    }
    static void fail(HttpServletResponse res,int code,String msg)throws IOException{
        if(!res.isCommitted()){res.resetBuffer();res.setStatus(code);Json.send(res,Map.of("error",msg));}
    }
}
