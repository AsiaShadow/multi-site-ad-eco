package eco;

import jakarta.servlet.annotation.WebServlet;
import jakarta.servlet.http.*;
import java.io.*;
import java.util.*;
import java.net.*;
import java.net.http.*;
import java.time.Duration;
import java.util.concurrent.*;
import static eco.Util.*;
import static eco.ApiError.*;

@WebServlet(value="/api/*",loadOnStartup=2)
public class Gateway extends HttpServlet {
    private final HttpClient client=HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(2)).build();
    private final ScheduledExecutorService retry=Executors.newSingleThreadScheduledExecutor();
    public void init(){
        if(!Db.site.equals("ads")) retry.scheduleWithFixedDelay(this::retry,8,10,TimeUnit.SECONDS);
    }
    public void destroy(){retry.shutdownNow();client.close();}
    private void retry(){
        try(var d=new Dao()){
            for(var row:d.list("SELECT * FROM outbox WHERE due<=NOW() AND attempts<12 ORDER BY id LIMIT 25")){
                try{
                    var msg=Json.parse(str(row,"message").getBytes(java.nio.charset.StandardCharsets.UTF_8));
                    var result=call(str(msg,"route"),msg);
                    if(result.statusCode()>=500)throw new IOException();
                    d.update("DELETE FROM outbox WHERE id=?",row.get("id"));
                }catch(Exception e){d.update("UPDATE outbox SET attempts=attempts+1,due=NOW()+INTERVAL 30 SECOND WHERE id=?",row.get("id"));}
            }
        }catch(Exception ex){getServletContext().log("Outbox",ex);}
    }
    private HttpResponse<byte[]> call(String route,Map<String,Object> data)throws Exception{
        var q=HttpRequest.newBuilder(URI.create(Db.origin+"/ads/api/hub/"+route))
            .timeout(Duration.ofMillis(route.equals("ad-requests")?750:3500))
            .header("Content-Type","application/json").header("X-Site",Db.site).header("X-Key",Db.key)
            .POST(HttpRequest.BodyPublishers.ofByteArray(Json.M.writeValueAsBytes(data))).build();
        return client.send(q,HttpResponse.BodyHandlers.ofByteArray());
    }
    private Map<String,Object> exchange(String route,Map<String,Object> m)throws Exception{
        var result=call(route,m);
        if(result.statusCode()!=200)throw new ApiError(result.statusCode(),"授权已过期或被使用，请重试");
        return Json.parse(result.body());
    }
    protected void service(HttpServletRequest r,HttpServletResponse res)throws IOException{
        try{
            Object out=route(r,res);
            if(out!=null)Json.send(res,out);
        }catch(ApiError e){throw e;}
        catch(java.sql.SQLIntegrityConstraintViolationException ex){throw new ApiError(409,"该账号或记录已经存在");}
        catch(IOException|IllegalArgumentException ex){throw ex;}
        catch(Exception ex){throw new IOException(ex);}
    }
    private Object route(HttpServletRequest r,HttpServletResponse res)throws Exception{
        String path=Objects.toString(r.getPathInfo(),"");
        boolean get="GET".equals(r.getMethod());
        if(!(get?Set.of("/me","/link","/callback","/campaigns"):Set.of("/register","/login","/logout","/resume","/unlink","/behaviors","/campaigns","/offline","/ad-requests","/ad-events")).contains(path)||(!get&&!"POST".equals(r.getMethod())))
            throw new ApiError(404,"接口不存在");
        var m=get?new LinkedHashMap<String,Object>():Json.read(r);
        try(var d=new Dao()){
            if(path.equals("/logout")){Auth.forget(d,r,res);return obj("ok",true);}
            if(path.equals("/resume")&&Auth.id(r)==0&&!Auth.resume(r,res,true))throw new ApiError(401,"设备凭证已失效");
            if(path.equals("/login")||path.equals("/register")){
                var name=field(m,"username",40);
                var pass=field(m,"password",128);
                if(path.equals("/register")){
                    check(name.matches("[\\p{L}0-9_]{3,40}")&&pass.length()>=8,"账号至少 3 个字符，密码至少 8 位");
                    var salt=token();
                    d.insert("INSERT INTO users(username,role,salt,pass) VALUES(?,'USER',?,?)",name,salt,password(pass,salt));
                }
                var u=d.one("SELECT * FROM users WHERE username=?",name);
                String test=password(pass,u==null?"invalid":str(u,"salt"));
                if(u==null||!equal(str(u,"pass"),test))throw new ApiError(401,"账号或密码不正确");
                Auth.login(d,u,Boolean.TRUE.equals(m.get("remember")),Boolean.TRUE.equals(m.get("auto")),r,res);
            }
            long uid=Auth.id(r);
            var u=uid==0?null:d.one("SELECT id,username,role,subject FROM users WHERE id=?",uid);
            String sub=u==null?"":str(u,"subject");
            if(Set.of("/me","/login","/register","/resume").contains(path)){
                if(u==null){
                    var raw=Auth.cookie(r);
                    var saved=raw==null?null:d.one("SELECT username FROM users JOIN devices ON id=uid WHERE token=? AND expires>NOW()",digest(raw));
                    return obj("id",0,"role","","username","","linked",false,"remembered",saved==null?"":saved.get("username"));
                }
                if(!sub.isEmpty()&&!Db.site.equals("ads")){
                    try{
                        var status=call("link-status",obj("subject",sub));
                        if(status.statusCode()==200&&Boolean.FALSE.equals(Json.parse(status.body()).get("active"))){
                            d.update("UPDATE users SET subject=NULL WHERE id=? AND subject=?",uid,sub);
                            sub="";
                        }
                    }catch(IOException ignored){ /* Keep the local link until the hub confirms revocation. */ }
                }
                u.remove("subject");u.put("linked",!sub.isEmpty());return u;
            }
            permit(!Db.site.equals("ads"));
            if(!path.startsWith("/ad-")&&uid==0)throw new ApiError(401,"请先登录");
            if(path.equals("/link")){
                var state=token();var session=r.getSession();
                session.setAttribute("state",state);
                String back=Objects.toString(r.getParameter("back"),"");
                session.setAttribute("back",back.matches("#[^\\r\\n]{0,300}")?back:"");
                res.sendRedirect("/ads/#/connect?site="+Db.site+"&state="+state);return null;
            }
            if(path.equals("/callback")){
                var session=r.getSession();
                permit(equal((String)session.getAttribute("state"),r.getParameter("state")));
                session.removeAttribute("state");
                var auth=exchange("exchange",obj("code",r.getParameter("code")));
                d.update("UPDATE users SET subject=? WHERE id=?",auth.get("subject"),uid);
                res.sendRedirect("/"+Db.site+"/"+session.getAttribute("back"));return null;
            }
            if(path.equals("/unlink")){
                if(!sub.isEmpty()) exchange("unlink",obj("subject",sub));
                d.update("UPDATE users SET subject=NULL WHERE id=?",uid);
                return obj("ok",true);
            }
            String route=path.substring(1);
            if(path.startsWith("/ad-"))permit(Set.of("news","reels").contains(Db.site));
            else if(path.equals("/behaviors"))permit(Db.site.equals("mall")&&!sub.isEmpty());
            else permit("MERCHANT".equals(Auth.role(r))&&Db.site.equals("mall"));
            if(get)route="list";
            m.put("subject",sub);m.put("route",route);
            boolean queue=Set.of("behaviors","offline","ad-events").contains(route);
            try{
                var result=call(route,m);
                if(queue&&result.statusCode()>=500)throw new IOException();
                res.setStatus(result.statusCode());res.setContentType("application/json;charset=UTF-8");
                if(result.statusCode()!=204)res.getOutputStream().write(result.body());
                return null;
            }catch(IOException ex){
                if(queue){
                    d.insert("INSERT INTO outbox(message) VALUES(?)",Json.M.writeValueAsString(m));
                    res.setStatus(202);return obj("queued",true);
                }
                if(route.equals("ad-requests")){res.setStatus(204);return null;}
                throw new ApiError(503,"广告平台暂不可用");
            }
        }
    }
}