package eco;

import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import javax.net.ssl.*;
import static eco.ApiError.*;
import static eco.Util.*;

/** Never follow a redirect on behalf of a reviewer or visitor. */
final class LandingPolicy {
    static String validate(Dao d,String site,String url)throws Exception{
        var partner=d.one("SELECT origin FROM partners WHERE site=? AND kind='ADVERTISER'",site);
        permit(partner!=null);
        URI u=URI.create(url);
        check(url.startsWith(str(partner,"origin")+"/")&&u.getHost()!=null&&u.getRawUserInfo()==null
            &&u.getRawFragment()==null&&u.getRawQuery()==null&&u.normalize().equals(u)
            &&u.getRawPath().matches("/[A-Za-z0-9_./~-]*")&&!u.getRawPath().contains("//"),
            "请输入已核验域名下的直接路径，不支持查询串、片段或跳转参数");
        return url;
    }
    static void verify(Dao d,java.util.Map<String,Object> campaign)throws Exception{
        String url=str(campaign,"landing");
        if(url.isEmpty()){
            permit(d.one("SELECT 1 FROM members WHERE site=? AND product_path IS NOT NULL",campaign.get("advertiser"))!=null);
            return;
        }
        String site=str(campaign,"advertiser");
        if(MerchantDao.merchant(d,site)){
            check(url.equals(str(MerchantDao.parse(url),"landing"))&&d.one("SELECT 1 FROM offers WHERE advertiser=? AND BINARY landing=?",site,url)!=null,"推广地址与审核记录不一致");
            return; // No automatic requests to marketplace websites. Admin reviews the canonical link.
        }
        validate(d,site,url);
        URI uri=URI.create(url);
        String host=uri.getHost();
        boolean demo="http".equals(uri.getScheme())&&"localhost".equals(host)&&uri.getPort()==18321;
        int port=uri.getPort()<0?443:uri.getPort();
        boolean allowed=java.util.Arrays.asList(Db.config.getProperty("landing.ports","443").split(",")).contains(String.valueOf(port));
        if(!allowed&&!demo)allowed=d.one("""
            SELECT site FROM commerce_sites WHERE site=? AND origin=?
            """,site,uri.getScheme()+"://"+uri.getRawAuthority())!=null;
        check(demo||("https".equals(uri.getScheme())&&allowed),"落地页端口未获准");
        CommerceCertificate pin=demo?null:CommerceCertificate.find(d,site,uri.getScheme()+"://"+uri.getRawAuthority());
        visit(uri,demo?InetAddress.getByName("127.0.0.1"):publicAddress(host),demo,null,pin);
    }
    static void publicLiteral(String host){
        InetAddress ip=publicAddress(host);
        check(host.equals(ip.getHostAddress()),"请填写完整的十进制公网 IPv4 地址");
    }
    private static InetAddress publicAddress(String host){
        try{
            InetAddress selected=null;
            for(InetAddress ip:InetAddress.getAllByName(host)){
                if(!(ip instanceof Inet4Address))continue; // IPv4-only probe, never connect to a different answer.
                byte[] bytes=ip.getAddress();
                int a=bytes[0]&255,b=bytes[1]&255,c=bytes[2]&255;
                check(a>0&&a<224&&!ip.isSiteLocalAddress()&&!ip.isLoopbackAddress()&&!ip.isLinkLocalAddress()
                    &&!(a==100&&b>=64&&b<=127)&&!(a==198&&(b==18||b==19))
                    &&!(a==192&&(b==0||b==88&&c==99))&&!(a==198&&b==51&&c==100)
                    &&!(a==203&&b==0&&c==113)&&!ip.getHostAddress().equals("168.63.129.16"),
                    "目标地址不可用，仅接受公网 IPv4");
                if(selected==null)selected=ip;
            }
            check(selected!=null,"域名需要可用的公网 IPv4 地址");
            return selected;
        }catch(UnknownHostException e){throw new ApiError(400,"站点域名解析失败，请检查公网地址");}
    }
    static void recheck(String origin,String sample,CommerceCertificate pin){
        URI page=URI.create(origin+sample);
        check("https".equals(page.getScheme())&&origin.equals("https://"+page.getRawAuthority()),"商城地址与登记不符");
        visit(page,publicAddress(page.getHost()),false,null,pin);
    }
    static void prove(String origin,String sample,String challenge,CommerceCertificate pin){
        URI proof=URI.create(origin+"/.well-known/adpulse.txt"),product=URI.create(origin+sample);
        check("https".equals(proof.getScheme())&&proof.getRawAuthority().equals(product.getRawAuthority())
            &&challenge.matches("[0-9a-f]{64}"),"请重新提交商城验证信息");
        var ip=publicAddress(proof.getHost());
        visit(proof,ip,false,challenge,pin);
        visit(product,ip,false,null,pin);
    }
    private static void visit(URI uri,InetAddress ip,boolean demo,String challenge,CommerceCertificate pin){
        int port=uri.getPort()<0?443:uri.getPort();
        String host=uri.getHost();
        try(Socket socket=new Socket()){
            // Pin the checked address; never connect to an internal destination on a second DNS lookup.
            socket.connect(new InetSocketAddress(ip,port),1400);
            socket.setSoTimeout(1800);
            if(demo){probe(socket,uri,null);return;}
            var factory=pin==null?(SSLSocketFactory)SSLSocketFactory.getDefault():pin.factory(uri);
            try(var ssl=(SSLSocket)factory.createSocket(socket,host,port,true)){
                var params=ssl.getSSLParameters();
                params.setEndpointIdentificationAlgorithm("HTTPS");
                ssl.setSSLParameters(params);
                ssl.startHandshake();
                if(pin!=null&&!pin.leaf().equals(ssl.getSession().getPeerCertificates()[0]))
                    throw new SSLPeerUnverifiedException("unexpected leaf");
                probe(ssl,uri,challenge);
            }
        }catch(SSLException e){throw new ApiError(400,"证书或 HTTPS 握手失败，请核对证书链、有效期和主机名或 IP");}
        catch(IOException e){throw new ApiError(400,"无法连接"+(challenge==null?"商品页":"验证文件")+"，请核对 HTTPS 端口和响应");}
    }
    private static void probe(Socket s,URI uri,String challenge)throws IOException{
        var query="GET "+uri.getRawPath()+" HTTP/1.0\r\nHost: "+uri.getRawAuthority()+"\r\nAccept-Encoding: identity\r\nConnection: close\r\n\r\n";
        s.getOutputStream().write(query.getBytes(StandardCharsets.US_ASCII));
        var in=new BufferedInputStream(s.getInputStream());
        StringBuilder line=new StringBuilder();
        long deadline=System.nanoTime()+2_000_000_000L;
        boolean status=true;
        for(int i=0;i<16384&&System.nanoTime()<deadline;i++){
            int ch=in.read();
            if(ch<0)break;
            if(ch=='\r')continue;
            if(ch!='\n'){line.append((char)ch);continue;}
            String header=line.toString().toLowerCase(java.util.Locale.ROOT);
            if(status)check(header.matches("http/1\\.[01] 200( .*)?"),(challenge==null?"落地页":"验证文件")+"必须直接返回 200，拒绝重定向");
            else if(header.isEmpty()){
                if(challenge!=null){
                    var value=new StringBuilder();
                    while(value.length()<=66&&System.nanoTime()<deadline){
                        int next=in.read();
                        if(next<0){
                            check(equal(challenge,value.toString().replaceFirst("\\r?\\n$","")),"验证文件内容不匹配，请使用最新的纯文本文件");
                            return;
                        }
                        value.append((char)next);
                    }
                    throw new ApiError(400,"验证文件内容过长或读取超时");
                }
                return;
            }
            else check(!header.matches("\\s*(location|refresh)\\s*:.*"),"落地页禁止跳转");
            status=false;
            line.setLength(0);
        }
        throw new IOException("Invalid headers");
    }
}
