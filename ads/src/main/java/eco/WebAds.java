package eco;

import jakarta.servlet.annotation.WebServlet;
import jakarta.servlet.http.*;
import java.io.*;
import java.util.*;
import static eco.ApiError.*;
import static eco.Util.*;

/** Public origin-scoped bootstrap, then isolated same-origin frame operations. Only a consented, single-site receipt is accepted for recommendations. */
@WebServlet("/web/*")
public final class WebAds extends HttpServlet {
    private static final String SALT=token();
    private static final Set<String> OPEN=Set.of("site","slot","category");
    private static final Set<String> FILL=Set.of("site","slot","pass","choice");
    private static final Set<String> REDEEM=Set.of("site","slot","code","challenge");
    private static final Set<String> EVENT=Set.of("site","slot","event","type");
    private final Map<String,int[]> gates=new HashMap<>();
    private int window;

    // Bound memory and database load before doing any work. A server restart invalidates outstanding passes.
    private synchronized void gate(String key,int max){
        int now=(int)(System.currentTimeMillis()/60000);
        if(window!=now){gates.clear();window=now;}
        if(gates.size()>=8192&&!gates.containsKey(key))throw new ApiError(429,"请求繁忙");
        int[] row=gates.computeIfAbsent(key,k->new int[]{now,0});
        if(row[0]!=now){row[0]=now;row[1]=0;}
        if(++row[1]>max)throw new ApiError(429,"请求过于频繁");
    }
    private static void metadata(HttpServletRequest r,String header,String expected){
        String v=r.getHeader(header);
        permit(v==null||expected.equals(v));
    }
    private static void cors(HttpServletResponse res,String origin){
        res.setHeader("Access-Control-Allow-Origin",origin);
        res.setHeader("Access-Control-Expose-Headers","X-Trace-Id");
    }
    private static void frame(HttpServletResponse res,WebPlacement placement,String site,String slot,String shop)throws IOException{
        String ancestor=placement.origin();
        // All four values are canonicalized/allowlisted before interpolating them into markup or CSP.
        res.setHeader("Content-Security-Policy","default-src 'none'; script-src 'self'; style-src 'self'; "+
            "img-src 'self' https: data: http://localhost:* http://127.0.0.1:*; connect-src 'self'; "+
            "base-uri 'none'; form-action 'none'; object-src 'none'; frame-ancestors "+ancestor);
        res.setHeader("Permissions-Policy","camera=(), microphone=(), geolocation=(), payment=()");
        res.setContentType("text/html;charset=UTF-8");
        res.getWriter().print("""
            <!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
            <meta name="viewport" content="width=device-width,initial-scale=1">
            <title>推广 · 聚量智投</title><link rel="stylesheet" href="/ads/web-card.css">
            <script defer src="/ads/web-card.js"></script></head>
            <body data-host="%s" data-site="%s" data-slot="%s" data-layout="%s" data-shop="%s">
            <a id="ad" target="_blank" rel="noopener noreferrer sponsored" aria-disabled="true" hidden>
              <img alt="" referrerpolicy="no-referrer"><span class="copy">
              <span class="meta"><small>广告</small><span id="brand"></span></span>
              <strong></strong><span id="reason"></span><span class="action">查看详情 <span aria-hidden="true">↗</span></span>
              </span></a></body></html>
            """.formatted(ancestor,site,slot,placement.layout,shop));
    }
    private static String code(Map<String,Object> body,String key){
        String v=field(body,key,64);
        check(v.matches("[a-f0-9]{64}"),"凭据格式无效");
        return v;
    }
    private static Map<String,Object> read(HttpServletRequest r,Set<String> fields)throws IOException{
        String mime=Objects.toString(r.getContentType(),"").split(";",2)[0];
        permit(mime.equalsIgnoreCase("application/json"));
        byte[] bytes=r.getInputStream().readNBytes(2049);
        if(bytes.length>2048)throw new ApiError(413,"请求过大");
        var data=Json.parse(bytes);
        check(fields.containsAll(data.keySet())&&data.values().stream().allMatch(v->v instanceof String s&&s.equals(s.strip())),"仅接受广告位所需的字符串字段");
        return data;
    }
    private static String receipt(HttpServletRequest r,String site){
        if(r.getCookies()!=null)for(var c:r.getCookies())
            if(c.getName().equals("__Host-adchoice-"+site)&&c.getValue().matches("[a-f0-9]{64}"))return c.getValue();
        return "";
    }
    private static void cookie(HttpServletResponse res,String site,String key,boolean automatic){
        int duration=key.isEmpty()?0:automatic?1209600:86400;
        res.addHeader("Set-Cookie","__Host-adchoice-"+site+"="+key+"; Path=/; Max-Age="+duration+"; Secure; HttpOnly; SameSite=None");
    }
    private static void remember(HttpServletRequest r,HttpServletResponse res,String origin)throws Exception{
        try(var d=new Dao()){
            permit(origin!=null&&origin.startsWith("https://")&&origin.equals(new SiteAddressDao(d).mallOrigin()));
            cors(res,origin);res.setHeader("Access-Control-Allow-Credentials","true");
            if("OPTIONS".equals(r.getMethod())){
                permit("POST".equals(r.getHeader("Access-Control-Request-Method")));
                res.setHeader("Access-Control-Allow-Methods","POST");
                res.setHeader("Access-Control-Allow-Headers","Content-Type");res.setStatus(204);return;
            }
            permit("POST".equals(r.getMethod())&&r.getQueryString()==null);
            var body=read(r,Set.of("site","host","code","challenge"));
            String site=field(body,"site",12),host=field(body,"host",240);
            permit(site.matches("[a-z][a-z0-9_]{1,11}"));
            boolean approved=false;
            for(var row:WebPlacement.sites(d))if(site.equals(row.get("site"))&&host.equals(WebPlacement.address(d,site,row.get("origin"))))approved=true;
            permit(approved);
            String key=token(),code=code(body,"code"),challenge=code(body,"challenge");
            permit(origin.equals(WebChoice.shopOrigin(d,site,host)));
            boolean automatic=WebAuto.remember(d,site,host,origin,code,challenge,key);
            if(!automatic)key=WebChoice.redeem(d,site,host,code,challenge);
            cookie(res,site,key,automatic);Json.send(res,obj("ok",true));
        }
    }
    protected void service(HttpServletRequest r,HttpServletResponse res)throws IOException{
        res.setHeader("Cache-Control","no-store");
        res.setHeader("Vary","Origin");
        res.setHeader("Referrer-Policy","no-referrer");
        res.setHeader("X-Content-Type-Options","nosniff");
        String trace=token().substring(0,16);
        res.setHeader("X-Trace-Id",trace);
        try{
            String path=Objects.toString(r.getPathInfo(),""),header=r.getHeader("Origin");
            boolean open=path.equals("/open"),frame=path.equals("/frame"),event=path.equals("/event");
            boolean redeem=path.equals("/redeem"),forget=path.equals("/forget"),remember=path.equals("/remember");
            if(!open&&!frame&&!event&&!redeem&&!forget&&!remember&&!path.equals("/fill"))throw new ApiError(404,"未找到广告服务");
            String ip=digest(SALT+"|"+r.getRemoteAddr());
            gate(ip,600);
            if(remember){remember(r,res,header);return;}
            if(open){
                permit(header!=null&&header.length()<=240&&header.equals(PublisherSites.origin(header))&&!header.equals(Db.origin));
                if("OPTIONS".equals(r.getMethod())){
                    permit("POST".equals(r.getHeader("Access-Control-Request-Method")));
                    try(var d=new Dao()){permit(WebPlacement.originAllowed(d,header));}
                    cors(res,header);
                    res.setHeader("Access-Control-Allow-Methods","POST");
                    res.setHeader("Access-Control-Allow-Headers","Content-Type");
                    res.setHeader("Access-Control-Max-Age","600");
                    res.setStatus(204);return;
                }
            }
            Map<String,Object> data;
            if(frame){
                permit("GET".equals(r.getMethod()));
                metadata(r,"Sec-Fetch-Dest","iframe");
                check(r.getParameterMap().size()==2,"无效的广告位");
                data=obj("site",r.getParameter("site"),"slot",r.getParameter("slot"));
            }else{
                permit("POST".equals(r.getMethod())&&r.getQueryString()==null);
                if(!open){
                    permit(Db.origin.equals(header));
                    metadata(r,"Sec-Fetch-Site","same-origin");
                    metadata(r,"Sec-Fetch-Dest","empty");
                }
                data=read(r,open?OPEN:event?EVENT:redeem?REDEEM:forget?Set.of("site","slot","choice","event"):FILL);
            }
            String site=field(data,"site",12),slot=field(data,"slot",32);
            check(site.matches("[a-z][a-z0-9_]{1,11}")&&slot.matches("[A-Z0-9_]{3,32}"),"请核对站点和广告位");
            String source=digest(ip+"|"+site+"|"+Objects.toString(r.getHeader("User-Agent"),""));
            try(var d=new Dao()){
                var placement=new WebPlacement(d,site,slot,source);
                if(frame){frame(res,placement,site,slot,WebChoice.shopOrigin(d,site,placement.origin()));return;}
                if(redeem){
                    String key=WebChoice.redeem(d,site,placement.origin(),code(data,"code"),code(data,"challenge"));
                    cookie(res,site,key,false);
                    Json.send(res,obj("choice",key));return;
                }
                String choice=data.containsKey("choice")?code(data,"choice"):receipt(r,site);
                if(forget){
                    d.begin();
                    WebAuto.forget(d,site,placement.origin(),receipt(r,site),data.containsKey("event")?code(data,"event"):"");
                    d.update("DELETE FROM web_choices WHERE site=? AND origin_hash=? AND key_hash IN (?,?)",site,digest(placement.origin()),digest(choice),digest(receipt(r,site)));
                    d.commit();
                    cookie(res,site,"",false);Json.send(res,obj("ok",true));return;
                }
                if(open){
                    permit(placement.origin().equals(header));
                    cors(res,header);
                    gate("site:"+site,7200);
                }
                String operation=open?"check":event?"ad-events":"ad-requests";
                Object result=IntegrationDao.trace(d,trace,site,"web",operation,data,()->{
                    if(open)return placement.issue(str(data,"category"));
                    if(event)return placement.event(code(data,"event"),field(data,"type",12));
                    return placement.fill(code(data,"pass"),choice,receipt(r,site));
                });
                if(result==null){res.setStatus(204);return;}
                Json.send(res,result);
            }
        }catch(ApiError ex){
            if(ex.code==429)res.setHeader("Retry-After","60");
            Auth.fail(res,ex.code,ex.getMessage());
        }catch(IllegalArgumentException ex){Auth.fail(res,400,"请核对广告位参数");}
        catch(Exception ex){
            getServletContext().log("Web placement "+trace+" "+ex.getClass().getSimpleName());
            Auth.fail(res,503,"广告服务暂不可用");
        }
    }
}
