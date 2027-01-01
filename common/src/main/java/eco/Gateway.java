package eco;

import jakarta.servlet.annotation.WebServlet;
import jakarta.servlet.http.*;
import java.io.*;
import java.util.*;
import java.net.http.*;
import java.util.concurrent.*;
import static eco.Util.*;
import static eco.ApiError.*;

@WebServlet(value="/api/*",loadOnStartup=2)
public class Gateway extends HttpServlet {
    private final ScheduledExecutorService retry=Executors.newSingleThreadScheduledExecutor();
    public void init(){
        if(!Db.site.equals("ads")){
            retry.scheduleWithFixedDelay(this::retry,8,10,TimeUnit.SECONDS);
            retry.scheduleWithFixedDelay(this::purge,20,300,TimeUnit.SECONDS);
        }
    }
    public void destroy(){retry.shutdownNow();HubClient.close();}
    private void purge(){
        try(var d=new Dao()){
            d.update("DELETE FROM privacy_tasks WHERE done<NOW()-INTERVAL 30 DAY LIMIT 500");
            d.update("DELETE FROM signal_clock WHERE recorded<NOW(3)-INTERVAL 14 DAY LIMIT 500");
            d.update("DELETE FROM privacy_choices WHERE expires<=NOW() LIMIT 500");
            d.update("DELETE FROM local_history WHERE visited<=NOW()-INTERVAL 90 DAY LIMIT 500");
            d.update("DELETE FROM outbox WHERE message->>'$.route'='behaviors' AND CAST(message->>'$.occurred' AS UNSIGNED)<=UNIX_TIMESTAMP(NOW()-INTERVAL 14 DAY)*1000 LIMIT 500");
            if(Db.site.equals("mall"))d.update("DELETE FROM ad_click_visits WHERE created_at<NOW()-INTERVAL 7 DAY LIMIT 500");
        }catch(Exception ex){getServletContext().log("Privacy cleanup failed: "+ex.getClass().getSimpleName());}
    }
    private void retry(){
        try(var d=new Dao()){
            for(var row:d.list("""
                SELECT * FROM outbox WHERE due<=NOW() AND (attempts<12 OR message->>'$.route' IN ('erase','consents','privacy','recommend'))
                ORDER BY (message->>'$.route' IN ('erase','consents','privacy','recommend')) DESC,id LIMIT 25
                """)){
                try{
                    var msg=Json.parse(str(row,"message").getBytes(java.nio.charset.StandardCharsets.UTF_8));
                    String route=str(msg,"route");
                    if(!PrivacyQueue.allowed(d,msg)){
                        if(route.equals("behaviors")){
                            d.update("UPDATE outbox SET due=NOW()+INTERVAL 10 SECOND WHERE id=?",row.get("id"));
                            continue;
                        }
                        d.update("DELETE FROM outbox WHERE id=?",row.get("id"));continue;
                    }
                    if(route.equals("privacy"))msg.remove("route");
                    var result=call(route,msg);
                    if(result.statusCode()>=500||(PrivacyQueue.CONTROLS.contains(route)&&result.statusCode()!=200))throw new IOException();
                    if(PrivacyQueue.CONTROLS.contains(route))PrivacyQueue.finish(d,row.get("id"));
                    else d.update("DELETE FROM outbox WHERE id=?",row.get("id"));
                }catch(Exception e){d.update("UPDATE outbox SET attempts=attempts+1,due=NOW()+INTERVAL 30 SECOND WHERE id=?",row.get("id"));}
            }
        }catch(Exception ex){getServletContext().log("Outbox",ex);}
    }
    private HttpResponse<byte[]> call(String route,Map<?,?> data)throws Exception{
        return HubClient.post(route,data);
    }
    private Map<String,Object> exchange(String route,Map<String,Object> m)throws Exception{
        var result=call(route,m);
        if(result.statusCode()!=200)throw new ApiError(result.statusCode(),result.statusCode()==400?"请检查已有授权，撤销后再重试":"授权已过期或被使用，请重试");
        return Json.parse(result.body());
    }
    // Before consent, a recent selection only exists in the first-party shop session.
    private Object recommend(Dao d,HttpServletRequest r,HttpServletResponse res,Map<String,Object> m)throws Exception{
        permit("mall".equals(Db.site)&&Db.origin.equals(r.getHeader("Origin")));
        var session=r.getSession(true);
        // Two open tabs must observe their latest selection, grant and withdrawal in order.
        synchronized(session){return recommendation(d,r,res,session,m);}
    }
    private Object recommendation(Dao d,HttpServletRequest r,HttpServletResponse res,HttpSession session,Map<String,Object> m)throws Exception{
        String action=field(m,"action",16);
        if(action.equals("reset"))return obj("ok",true,"pending",Auth.clearRecommendations(d,r,res));
        String persistent=MallTicket.owner(r);
        if("recent".equals(action)){
            long id=num(m,"productId");
            var p=d.one("SELECT category FROM products WHERE id=? AND status='ON_SALE'",id);
            permit(p!=null);
            session.setAttribute("webView",new long[]{id,System.currentTimeMillis()});
            if(!persistent.isEmpty()){
                var state=exchange("recommend",obj("action","view","owner",persistent,"shop",Db.origin,
                    "productId",id,"category",p.get("category")));
                if(Boolean.FALSE.equals(state.get("active")))MallTicket.remember(res,"");
                return state;
            }
            return obj("ok",true);
        }
        permit(Set.of("options","grant","remove","auto").contains(action));
        if(!persistent.isEmpty())session.setAttribute("webOwner",persistent);
        if(session.getAttribute("webOwner")==null)session.setAttribute("webOwner",token());
        String owner=(String)session.getAttribute("webOwner");
        long[] view=(long[])session.getAttribute("webView");
        var item=view==null||System.currentTimeMillis()-view[1]>1800000?null:
            d.one("SELECT id,title,category FROM products WHERE id=? AND status='ON_SALE'",view[0]);
        var msg=obj("owner",owner,"action",action,"site",str(m,"site"),"shop",Db.origin);
        if(action.equals("grant")){
            check(item!=null&&num(m,"productId")==num(item,"id"),"商品已变化，请刷新后重新确认");
            msg.put("productId",item.get("id"));msg.put("category",item.get("category"));
            msg.put("host",field(m,"host",240));msg.put("challenge",field(m,"challenge",64));
        }else if(action.equals("auto")){
            check(m.get("targets") instanceof List<?> targets&&!targets.isEmpty()&&targets.size()<=20,"请选择 1 至 20 个站点");
            if(m.containsKey("productId"))check(num(m,"productId")== (item==null?0:num(item,"id")),"商品已变化，请刷新后重新确认");
            if(item!=null){msg.put("productId",item.get("id"));msg.put("category",item.get("category"));}
            msg.put("targets",m.get("targets"));
        }
        var result=exchange("recommend",msg);
        if(action.equals("options")||action.equals("auto")){
            permit(str(result,"ads").equals(Db.config.getProperty("ads.browserOrigin",str(result,"ads"))));
            if(action.equals("auto"))MallTicket.remember(res,owner);
            else{
                result.put("item",item);
                @SuppressWarnings("unchecked")
                var rows=(List<Map<String,Object>>)result.getOrDefault("automatic",List.of());
                for(var row:rows){
                    if(row.get("productId")!=null){
                        var p=d.one("SELECT title FROM products WHERE id=? AND status='ON_SALE'",row.get("productId"));
                        if(p!=null)row.put("title",p.get("title"));
                    }
                }
            }
        }
        if(action.equals("remove")&&Boolean.FALSE.equals(result.get("automaticRemaining")))MallTicket.remember(res,"");
        return result;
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
        if(!(get?Set.of("/me","/web-config","/local/history","/local/privacy","/campaigns"):Set.of("/register","/login","/local/browser","/local/recommend","/logout","/resume","/local/history","/local/privacy","/behaviors","/campaigns","/offline","/ad-requests","/ad-events")).contains(path)||(!get&&!"POST".equals(r.getMethod())))
            throw new ApiError(404,"接口不存在");
        if(get&&path.equals("/web-config")){
            permit(Set.of("news","reels").contains(Db.site));
            var session=r.getSession(false);
            boolean nativeMode=Auth.id(r)>0||session!=null&&session.getAttribute("coop")!=null;
            String ads=Db.config.getProperty("ads.browserOrigin","");
            String bridge="";
            try{
                String shop=str(exchange("recommend-config",obj("host",Db.origin)),"shop");
                if(!shop.isEmpty()&&MallTicket.sibling(shop,Db.origin))bridge=shop+"/mall/recommend-ticket";
            }catch(IOException|ApiError ignored){ /* safe contextual delivery */ }
            return obj("site",Db.site,"origin",!nativeMode&&!Db.origin.equals(ads)&&ads.startsWith("https://")?ads:"","bridge",bridge);
        }
        var m=get?new LinkedHashMap<String,Object>():Json.read(r);
        try(var d=new Dao()){
            if(path.equals("/local/recommend"))return recommend(d,r,res,m);
            if(path.equals("/logout")){Auth.forget(d,r,res);return obj("ok",true);}
            if(path.equals("/resume")&&Auth.id(r)==0&&!Auth.resume(r,res,true))throw new ApiError(401,"设备凭证已失效");
            if(path.equals("/login")||path.equals("/register")){
                var name=field(m,"username",40);
                var pass=field(m,"password",128);
                if(path.equals("/register")){
                    permit(!Db.site.equals("ads"));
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
            boolean source="ADVERTISER".equals(Db.config.getProperty("networkRole"));
            String sub="";
            if(uid>0&&!Db.site.equals("ads"))sub=str(Activity.prefs(d,uid),"ref_id");
            if(Set.of("/me","/login","/register","/resume").contains(path)){
                if(u==null){
                    var raw=Auth.cookie(r);
                    var saved=raw==null?null:d.one("SELECT username FROM users JOIN devices ON id=uid WHERE token=? AND expires>NOW() AND (?<>'ads' OR role IN ('ADMIN','PUBLISHER','ADVERTISER'))",digest(raw),Db.site);
                    return obj("id",0,"role","","username","","linked",false,"remembered",saved==null?"":saved.get("username"));
                }
                u.remove("subject");
                boolean linked=false;
                if(source&&!PrivacyQueue.pending(d,uid))try{linked=Boolean.TRUE.equals(exchange("privacy",obj("ref",sub,"action","status")).get("linked"));}catch(Exception ignored){}
                u.put("linked",linked);return u;
            }
            permit(!Db.site.equals("ads"));
            var session=r.getSession(false);
            String visitor=session==null?null:(String)session.getAttribute("coop");
            m.remove("visitor");
            if(path.equals("/local/browser")){
                if(uid!=0)return obj("account",true);
                String action=field(m,"action",16);
                if(action.equals("revoke")){
                    var id=Auth.withdraw(d,r);
                    if(id!=null)try{
                        if(call("consents",obj("visitor",visitor,"action","revoke")).statusCode()==200){
                            d.update("DELETE FROM outbox WHERE id=?",id);return obj("active",false);
                        }
                    }catch(IOException ignored){}
                    return obj("active",false,"pending",id!=null);
                }
                if(action.equals("view")){
                    permit(source&&visitor!=null);
                    long pid=num(m,"productId");
                    var p=d.one("SELECT category,CAST(UNIX_TIMESTAMP(updated_at)*1000 AS UNSIGNED) catalogRevision FROM products WHERE id=? AND status='ON_SALE'",pid);
                    check(p!=null,"商品不可用");
                    return exchange("behaviors",obj("visitor",visitor,"ticket",field(m,"ticket",64),"productId",pid,
                        "category",p.get("category"),"catalogRevision",num(p,"catalogRevision"),"type","VIEW","occurred",System.currentTimeMillis(),"eventId",token()));
                }
                if(action.equals("challenge")&&visitor==null)return obj("active",false);
                permit(Set.of("grant","status","challenge").contains(action));
                if(visitor==null)visitor=token();
                var payload=obj("visitor",visitor,"action",action,"scope",str(m,"scope"));
                if(source&&action.equals("grant")&&m.containsKey("targets"))payload.put("targets",m.get("targets"));
                var state=exchange("consents",payload);
                if(action.equals("grant"))r.getSession(true).setAttribute("coop",visitor);
                if("status".equals(action)&&!Boolean.TRUE.equals(state.get("active"))&&session!=null)session.removeAttribute("coop");
                return state;
            }
            if(path.equals("/ad-requests")&&visitor!=null&&uid==0)m.put("visitor",visitor);
            else {
                m.remove("ticket");
                // Only the signed-in mall confirmation may pass an account handoff.
                if(uid>0&&Db.site.equals("mall")&&path.equals("/local/privacy")&&"connect".equals(str(m,"action")))
                    m.put("ticket",field(m,"identityTicket",64));
            }
            if(!path.startsWith("/ad-")&&uid==0)throw new ApiError(401,"请先登录");
            if(path.equals("/local/history")){
                var result=Activity.history(d,uid,get,m);
                if(result.remove("erase") instanceof Map<?,?> erase){
                    Object outboxId=result.remove("outboxId");
                    try{
                        if(call("erase",erase).statusCode()==200)
                            PrivacyQueue.finish(d,outboxId);
                    }catch(IOException ignored){ /* durable retry */ }
                    result.put("pending",PrivacyQueue.pending(d,uid));
                }
                return result;
            }
            if(path.equals("/local/privacy")){
                if(get)m.put("action","status");
                return PrivacyQueue.change(d,uid,str(u,"username"),sub,m);
            }
            if(path.equals("/ad-requests")){
                m.remove("interest");
                if(PrivacyQueue.pending(d,uid))sub="";
                else if(uid>0&&num(Activity.prefs(d,uid),"ad_interest")==1)m.put("interest",Activity.interest(d,uid));
            }
            String route=path.substring(1);
            if(path.startsWith("/ad-"))permit("PUBLISHER".equals(Db.config.getProperty("networkRole")));
            else if(path.equals("/behaviors")){
                permit(source&&!sub.isEmpty());
                if(PrivacyQueue.pending(d,uid))return obj("ok",true,"accepted",0,"pending",true);
                var product=d.one("SELECT category FROM products WHERE id=? AND status='ON_SALE'",num(m,"productId"));
                check(product!=null,"商品不可用");m.put("category",product.get("category"));
                SignalClock.enrich(d,uid,m);
            }
            else permit("MERCHANT".equals(Auth.role(r))&&source);
            if(get)route="list";
            if(Set.of("ad-requests","behaviors").contains(route)&&!sub.isBlank())m.put("subject",sub);
            else m.remove("subject");
            if(route.equals("ad-requests")&&str(m,"ticket").isEmpty()){m.remove("ticket");m.remove("visitor");}
            SiteContract.checkWire(route,m,false);
            m.put("route",route);
            boolean queue=Set.of("behaviors","offline","ad-events").contains(route);
            try{
                var result=call(route,m);
                if(route.equals("behaviors")&&result.statusCode()==200)SignalClock.prove(d,uid,m,result.body());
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
