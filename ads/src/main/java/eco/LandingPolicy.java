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
        validate(d,str(campaign,"advertiser"),url);
        URI uri=URI.create(url);
        String host=uri.getHost();
        boolean demo="http".equals(uri.getScheme())&&"localhost".equals(host)&&uri.getPort()==18321;
        check(demo||("https".equals(uri.getScheme())&&(uri.getPort()==443||uri.getPort()==-1)),"落地页仅允许标准 HTTPS 或本机 18321 示例");
        try(Socket socket=new Socket()){
            // Pin the checked address; never connect to an internal destination on a second DNS lookup.
            InetAddress ip=demo?InetAddress.getByName("127.0.0.1"):InetAddress.getByName(host);
            if(!demo){
                byte[] b=ip.getAddress();
                int a=b[0]&255,c=b[1]&255;
                check(ip instanceof Inet4Address&&!ip.isSiteLocalAddress()&&!ip.isLoopbackAddress()
                    &&!ip.isLinkLocalAddress()&&!ip.isMulticastAddress()&&a>0&&a<224
                    &&!(a==100&&c>=64&&c<=127)&&!(a==198&&(c==18||c==19))
                    &&!(a==192&&c==0)&&!ip.getHostAddress().equals("168.63.129.16"),"目标地址不可用");
            }
            socket.connect(new InetSocketAddress(ip,demo?18321:443),1400);
            socket.setSoTimeout(1800);
            if(demo){probe(socket,uri);return;}
            var factory=(SSLSocketFactory)SSLSocketFactory.getDefault();
            try(var ssl=(SSLSocket)factory.createSocket(socket,host,443,true)){
                var params=ssl.getSSLParameters();
                params.setEndpointIdentificationAlgorithm("HTTPS");
                ssl.setSSLParameters(params);
                ssl.startHandshake();
                probe(ssl,uri);
            }
        }catch(IOException e){throw new ApiError(400,"无法核验落地页，请确认页面可直接打开");}
    }
    private static void probe(Socket s,URI uri)throws IOException{
        var query="GET "+uri.getRawPath()+" HTTP/1.1\r\nHost: "+uri.getRawAuthority()+"\r\nConnection: close\r\n\r\n";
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
            if(status)check(header.matches("http/1\\.[01] 200( .*)?"),"落地页必须直接返回 200，拒绝重定向");
            else if(header.isEmpty())return;
            else check(!header.matches("\\s*(location|refresh)\\s*:.*"),"落地页禁止跳转");
            status=false;
            line.setLength(0);
        }
        throw new IOException("Invalid headers");
    }
}
