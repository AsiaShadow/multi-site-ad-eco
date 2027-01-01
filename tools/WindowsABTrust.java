// Local deployment acceptance only. Run with the newly installed Java on B.
import java.io.InputStream;
import java.nio.file.*;
import java.security.*;
import java.security.cert.*;
import java.net.*;
import javax.net.ssl.*;

public class WindowsABTrust {
    static int testPort=18443;
    static X509Certificate certificate(Path path)throws Exception{
        try(var stream=Files.newInputStream(path)){
            return (X509Certificate)CertificateFactory.getInstance("X.509").generateCertificate(stream);
        }
    }
    static void probe(KeyStore store,boolean allow,String label,String host)throws Exception{
        var tm=TrustManagerFactory.getInstance(TrustManagerFactory.getDefaultAlgorithm());
        tm.init(store);
        var ssl=SSLContext.getInstance("TLS");
        ssl.init(null,tm.getTrustManagers(),null);
        var url=URI.create("https://"+host+":"+testPort+"/ads/health");
        var c=(HttpsURLConnection)url.toURL().openConnection(Proxy.NO_PROXY);
        c.setInstanceFollowRedirects(false);
        c.setSSLSocketFactory(ssl.getSocketFactory());
        c.setRequestProperty("Connection","close");
        c.setConnectTimeout(5000);
        c.setReadTimeout(5000);
        try{
            if(c.getResponseCode()!=200||!allow)throw new AssertionError(label);
            try(InputStream stream=c.getInputStream()){if(!new String(stream.readAllBytes()).contains("database"))throw new AssertionError(label);}
            System.out.println("PASS "+label+" HTTPS 200");
        }catch(SSLHandshakeException invalid){
            if(allow)throw invalid;
            System.out.println("PASS "+label+" SSLHandshakeException");
        }finally{c.disconnect();}
    }
    public static void main(String[] args)throws Exception{
        var base=Path.of(args[0]).toRealPath();
        if(!base.getFileName().toString().matches("ws-ab-[a-z0-9]{3,14}"))throw new AssertionError();
        if(base.getFileName().toString().equals("ws-ab-pair03"))testPort=28443;
        var ads=certificate(base.resolve("A/ads/private/site-public.cer"));
        ads.checkValidity();
        probe(null,false,"B to A default Java trust rejects independent A leaf","127.0.0.1");
        var wrong=KeyStore.getInstance("JKS");wrong.load(null,null);
        wrong.setCertificateEntry("other",certificate(base.resolve("B/news/private/site-public.cer")));
        probe(wrong,false,"B to A wrong trust rejects A","127.0.0.1");
        for(String site:new String[]{"mall","news","reels"}){
            var dir=base.resolve("B/"+site+"/private/run/conf");
            var ks=KeyStore.getInstance("JKS");
            try(var in=Files.newInputStream(dir.resolve("platform.jks"))){
                ks.load(in,null);
            }
            if(ks.size()!=1||!ads.equals(ks.getCertificate("ads"))||!ads.equals(certificate(dir.resolve("platform.pem"))))
                throw new AssertionError("Wrong truststore "+site);
            probe(ks,true,site+" to A installed JKS and exact leaf","127.0.0.1");
            if(site.equals("mall"))probe(ks,false,"B to A wrong hostname rejected","localhost");
        }
    }
}
