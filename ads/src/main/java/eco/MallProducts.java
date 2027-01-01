package eco;

import jakarta.servlet.ServletException;
import jakarta.servlet.http.*;
import java.io.*;
import java.net.*;
import java.security.*;
import java.security.cert.CertificateFactory;
import java.security.cert.X509Certificate;
import java.util.*;
import javax.net.ssl.*;
import static eco.ApiError.*;
import static eco.Util.*;

/** Read-only catalogue for the installed mall. Public address edits must never redirect backend traffic. */
public final class MallProducts {
    private static final int MAX_BYTES=4*1024*1024;

    // The JSP is also usable on an already-running exploded WAR. Apply the same filter as /api/*.
    public static void serve(HttpServletRequest req,HttpServletResponse res)throws IOException,ServletException{
        new Auth().doFilter(req,res,(request,response)->get(req,res));
    }
    private static void get(HttpServletRequest req,HttpServletResponse res)throws IOException{
        if(!"GET".equals(req.getMethod()))throw new ApiError(405,"只允许查询商品");
        long uid=Auth.id(req);
        if(uid==0)throw new ApiError(401,"请先登录");
        String origin;
        try(var db=new Dao()){
            var ws=WorkspaceDao.resolve(db,uid,Auth.role(req),req.getHeader("X-Workspace"));
            permit("ADVERTISER".equals(ws.role())&&"mall".equals(ws.owner().get("site")));
            origin=Db.config.getProperty("origin.mall","");
            check(req.getQueryString()==null,"商品列表不接受地址或参数");
            if(!origin.equals(new SiteAddressDao(db).mallOrigin()))
                throw new ApiError(409,"商城地址与安装配置不一致，请管理员核对商城连接和证书");
        }catch(ApiError e){throw e;}catch(Exception ex){throw new IOException(ex);}

        // Release the JDBC connection before waiting for the other server. No cookies or keys are forwarded.
        URI remote=URI.create(origin);
        if(!"https".equals(remote.getScheme())||remote.getHost()==null||remote.getRawUserInfo()!=null
            ||!"".equals(remote.getRawPath())||remote.getRawQuery()!=null||remote.getRawFragment()!=null)
            throw new ApiError(503,"请配置商城的 HTTPS 连接");
        Object list;
        try{list=load(remote,req.getServletContext().getResource("/WEB-INF/mall-public.cer"));}
        catch(GeneralSecurityException|SSLException ex){
            throw new ApiError(502,"商城证书校验失败。请管理员核对商城地址、证书指纹及有效期");
        }catch(SocketTimeoutException ex){throw new ApiError(504,"商城响应超时，请稍后重试");}
        catch(IOException ex){throw new ApiError(502,"无法获取在售商品，请检查商城服务与 A 机到商城的连接");}
        Json.send(res,obj("items",list));
    }

    private static List<Object> load(URI remote,URL certificate)throws IOException,GeneralSecurityException{
        var url=remote.resolve("/mall/api/local/products?pageSize=100").toURL();
        var conn=(HttpsURLConnection)url.openConnection(Proxy.NO_PROXY);
        conn.setInstanceFollowRedirects(false);
        conn.setConnectTimeout(2800);
        conn.setReadTimeout(3800);
        conn.setUseCaches(false);
        conn.setRequestProperty("Accept","application/json");
        conn.setRequestProperty("Connection","close");
        X509Certificate pin=null;
        if(certificate!=null){
            try(var stream=certificate.openStream()){
                pin=(X509Certificate)CertificateFactory.getInstance("X.509").generateCertificate(stream);
            }
            pin.checkValidity();
            if(pin.getBasicConstraints()>=0)throw new GeneralSecurityException("Expected a leaf certificate");
            var store=KeyStore.getInstance(KeyStore.getDefaultType());
            store.load(null,null);
            store.setCertificateEntry("mall",pin);
            var tmf=TrustManagerFactory.getInstance(TrustManagerFactory.getDefaultAlgorithm());
            tmf.init(store);
            var ctx=SSLContext.getInstance("TLS");
            ctx.init(null,tmf.getTrustManagers(),null);
            conn.setSSLSocketFactory(ctx.getSocketFactory());
        }
        // Keep the JDK's default HTTPS hostname check even when a private certificate is configured.
        try{
            conn.connect();
            if(pin!=null&&!pin.equals(conn.getServerCertificates()[0]))throw new GeneralSecurityException("Mall identity changed");
            if(conn.getResponseCode()!=200||!Objects.toString(conn.getContentType(),"").toLowerCase(Locale.ROOT).startsWith("application/json")
               ||conn.getContentLengthLong()>MAX_BYTES)throw new IOException("Invalid catalogue response");
            try(var stream=conn.getInputStream()){
                byte[] bytes=stream.readNBytes(MAX_BYTES+1);
                if(bytes.length>MAX_BYTES)throw new IOException("Catalogue too large");
                var items=Json.M.readTree(bytes).path("data").path("items");
                if(!items.isArray()||items.size()>100)throw new IOException("Invalid catalogue");
                var result=new ArrayList<Object>();
                for(var item:items){
                    long id=item.path("id").asLong(0);
                    String title=item.path("title").asText(""),category=item.path("category").asText("");
                    String img=item.path("coverImage").asText("");
                    if(id>0&&!title.isBlank()&&title.length()<=200&&Delivery.categories.contains(category)
                       &&(img.matches("/mall/images/[A-Za-z0-9_.-]+")||
                           img.matches("data:image/(png|webp|jpeg);base64,[A-Za-z0-9+/=]+")))
                        result.add(obj("id",id,"title",title,"category",category,"coverImage",img));
                }
                if(result.isEmpty()&&items.size()>0)throw new IOException("Incompatible products");
                return result;
            }
        }finally{conn.disconnect();}
    }
}
