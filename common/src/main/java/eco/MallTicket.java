package eco;

import jakarta.servlet.annotation.WebServlet;
import jakarta.servlet.http.*;
import java.io.*;
import java.net.URI;
import java.util.*;
import static eco.ApiError.*;
import static eco.Util.*;

/** First-party mall consent. The publisher gets no owner, product, grant, or consent flag. */
@WebServlet("/recommend-ticket")
public final class MallTicket extends HttpServlet {
    private static final String COOKIE="mall_auto_choice";
    static String owner(HttpServletRequest r){
        if(r.getCookies()!=null)for(var c:r.getCookies())
            if(COOKIE.equals(c.getName())&&c.getValue().matches("[0-9a-f]{64}"))return c.getValue();
        return "";
    }
    static void remember(HttpServletResponse res,String owner){
        var c=new Cookie(COOKIE,owner);
        c.setHttpOnly(true);c.setSecure(Db.origin.startsWith("https:"));
        c.setPath("/mall");c.setMaxAge(owner.isEmpty()?0:14*86400);
        c.setAttribute("SameSite","Strict");res.addCookie(c);
    }
    // Do not infer identity from an IP. This is a strict transport precondition, followed by
    // exact scheme + host + port and site membership checks against the hub directory.
    static boolean sibling(String shop,String origin){
        if(origin==null||origin.length()>240)return false;
        try{
            URI a=URI.create(shop),b=URI.create(origin);
            if(a.getHost()==null||!a.getHost().equals(b.getHost())||!a.getScheme().equals(b.getScheme()))return false;
            if(!origin.equals(b.getScheme()+"://"+b.getHost()+(b.getPort()<0?"":":"+b.getPort())))return false;
            return b.getScheme().equals("https")||b.getScheme().equals("http")&&origin.equals(shop)
                &&Set.of("localhost","127.0.0.1","[::1]").contains(a.getHost());
        }catch(IllegalArgumentException e){return false;}
    }
    protected void service(HttpServletRequest r,HttpServletResponse res)throws IOException{
        res.setHeader("Cache-Control","no-store");res.setHeader("Vary","Origin");
        res.setHeader("X-Content-Type-Options","nosniff");
        try{
            String origin=r.getHeader("Origin"),source=r.getHeader("Sec-Fetch-Site");
            permit("mall".equals(Db.site)&&sibling(Db.origin,origin)&&r.getQueryString()==null);
            permit(source==null||Set.of("same-origin","same-site").contains(source));
            boolean preflight="OPTIONS".equals(r.getMethod());
            var msg=obj("action",preflight?"preflight":"bind","shop",Db.origin,"host",origin);
            if(preflight){
                permit("POST".equals(r.getHeader("Access-Control-Request-Method")));
            }else{
                permit("POST".equals(r.getMethod())&&"application/json".equalsIgnoreCase(
                    Objects.toString(r.getContentType(),"").split(";",2)[0]));
                byte[] bytes=r.getInputStream().readNBytes(513);
                if(bytes.length>512)throw new ApiError(413,"请求过大");
                var body=Json.parse(bytes);
                permit(body.keySet().equals(Set.of("site","slot"))||body.keySet().equals(Set.of("site","slot","pass")));
                permit(body.values().stream().allMatch(v->v instanceof String s&&s.equals(s.strip())));
                msg.putAll(body);
                String ref=owner(r);
                if(!ref.isEmpty())msg.put("owner",ref);
            }
            var result=HubClient.post("recommend",msg);
            permit(result.statusCode()==200);
            res.setHeader("Access-Control-Allow-Origin",origin);
            res.setHeader("Access-Control-Allow-Credentials","true");
            if(preflight){
                res.setHeader("Access-Control-Allow-Methods","POST");
                res.setHeader("Access-Control-Allow-Headers","Content-Type");
                res.setHeader("Access-Control-Max-Age","300");
                res.setStatus(204);return;
            }
            var out=Json.parse(result.body());
            Json.send(res,msg.containsKey("pass")?obj("ok",true):obj("requestId",field(out,"requestId",64)));
        }catch(ApiError e){Auth.fail(res,e.code,e.getMessage());}
        catch(Exception e){Auth.fail(res,503,"暂时无法获取推荐凭据");}
    }
}
