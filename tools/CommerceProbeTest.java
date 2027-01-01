package eco;

import com.sun.net.httpserver.*;
import javax.net.ssl.*;
import java.lang.reflect.*;
import java.net.*;
import java.nio.file.*;
import java.nio.charset.StandardCharsets;
import java.security.*;
import java.util.*;

/**
 * Offline, synthetic HTTPS peers. No system trust changes or production network exceptions.
 * Compile with LandingPolicy.java and the built ads WEB-INF/classes on the classpath.
 */
public final class CommerceProbeTest {
    static final String password=UUID.randomUUID().toString(), challenge="d".repeat(64);
    static Path root;
    static void cert(String store,String... args)throws Exception{
        var cmd=new ArrayList<>(List.of(Path.of(System.getProperty("java.home"),"bin","keytool").toString(),
            "-keystore",store+".p12","-storetype","PKCS12","-storepass:env","FIXTURE_PIN"));
        cmd.addAll(Arrays.asList(args));
        var pb=new ProcessBuilder(cmd).directory(root.toFile()).redirectErrorStream(true);
        pb.environment().put("FIXTURE_PIN",password);
        var p=pb.start();
        byte[] output=p.getInputStream().readAllBytes();
        if(p.waitFor()!=0)throw new IllegalStateException(new String(output,StandardCharsets.UTF_8));
    }
    static void leaf(String name,String start)throws Exception{
        cert(name,"-genkeypair","-alias",name,"-keyalg","EC","-dname","CN=shop.example.org","-validity","10");
        cert(name,"-certreq","-alias",name,"-file",name+".csr");
        cert("ca","-gencert","-alias","ca","-infile",name+".csr","-outfile",name+".crt",
            "-ext","SAN=DNS:shop.example.org,IP:127.0.0.1","-startdate",start,"-validity","5");
        cert(name,"-importcert","-alias","ca","-file","ca.crt","-noprompt");
        cert(name,"-importcert","-alias",name,"-file",name+".crt");
    }
    static SSLContext context(String store)throws Exception{
        var keys=KeyStore.getInstance("PKCS12");
        try(var in=Files.newInputStream(root.resolve(store+".p12"))){keys.load(in,password.toCharArray());}
        var km=KeyManagerFactory.getInstance(KeyManagerFactory.getDefaultAlgorithm());
        km.init(keys,password.toCharArray());
        var tm=TrustManagerFactory.getInstance(TrustManagerFactory.getDefaultAlgorithm());
        tm.init(keys);
        var context=SSLContext.getInstance("TLS");
        context.init(km.getKeyManagers(),tm.getTrustManagers(),null);
        return context;
    }
    static void call(int port,String host,String path,String token,String error)throws Exception{
        call(port,host,path,token,error,null);
    }
    static void call(int port,String host,String path,String token,String error,CommerceCertificate pin)throws Exception{
        var visit=LandingPolicy.class.getDeclaredMethod("visit",URI.class,InetAddress.class,boolean.class,String.class,CommerceCertificate.class);
        visit.setAccessible(true);
        try{
            visit.invoke(null,URI.create("https://"+host+":"+port+path),InetAddress.getByName("127.0.0.1"),false,token,pin);
            if(error!=null)throw new AssertionError("unexpectedly accepted "+path);
        }catch(InvocationTargetException raised){
            if(error==null||!(raised.getCause() instanceof ApiError e)||!e.getMessage().contains(error))throw raised;
        }
    }
    static CommerceCertificate readPin(String name,String origin,boolean wrong)throws Exception{
        var store=KeyStore.getInstance("PKCS12");
        try(var in=Files.newInputStream(root.resolve(name+".p12"))){store.load(in,password.toCharArray());}
        var der=store.getCertificate(name).getEncoded();
        String sha=HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(der));
        return CommerceCertificate.submitted(origin,Map.of("peerCertificate",Base64.getEncoder().encodeToString(der),
            "peerFingerprint",wrong?"0".repeat(64):sha,"fingerprintVerified",true));
    }
    static void selfSigned(String name,boolean expired)throws Exception{
        cert(name,"-genkeypair","-alias",name,"-keyalg","EC","-dname","CN=shop.example.org",
            "-ext","SAN=DNS:shop.example.org,IP:127.0.0.1","-startdate",expired?"-10d":"-1d","-validity","6");
    }
    static void runPeer(String name)throws Exception{
        var server=HttpsServer.create(new InetSocketAddress("127.0.0.1",0),0);
        server.setHttpsConfigurator(new HttpsConfigurator(context(name)));
        server.createContext("/",x->{
            try(x){
                String path=x.getRequestURI().getPath();
                if(path.equals("/redirect"))x.getResponseHeaders().add("Location","/elsewhere");
                var bytes=(path.startsWith("/.well-known")?challenge+"\r\n":"product").getBytes(StandardCharsets.US_ASCII);
                x.sendResponseHeaders(path.equals("/missing")?404:path.equals("/redirect")?302:200,bytes.length);
                x.getResponseBody().write(bytes);
            }
        });
        server.start();
        try{
            int port=server.getAddress().getPort();
            if(name.equals("demo")){
                String host="shop.example.org",origin="https://"+host+":"+port;
                call(port,host,"/item",null,"证书");
                var pin=readPin(name,origin,false);
                call(port,host,"/.well-known/adpulse.txt",challenge,null,pin);
                call(port,host,"/item",null,null,pin);
                call(port,"127.0.0.1","/item",null,null,readPin(name,"https://127.0.0.1:"+port,false));
                call(port,host,"/item",null,"证书",readPin("replacement",origin,false));
                call(port,host,"/item",null,"站点不一致",readPin(name,"https://shop.example.org:"+(port==8448?8449:8448),false));
                for(String bad:List.of("demo","wrongHost","expiredPin","ca")){
                    try{
                        readPin(bad.equals("wrongHost")?name:bad,bad.equals("wrongHost")?"https://wrong.example.org":origin,bad.equals("demo"));
                        throw new AssertionError("invalid pin accepted: "+bad);
                    }catch(ApiError expected){if(expected.code!=400)throw expected;}
                }
                call(port,host,"/item",null,"证书");
                return;
            }
            if(name.equals("expired")){
                call(port,"shop.example.org","/item",null,"证书");
                return;
            }
            call(port,"shop.example.org","/.well-known/adpulse.txt",challenge,null);
            call(port,"127.0.0.1","/item",null,null);
            call(port,"shop.example.org","/.well-known/adpulse.txt","a".repeat(64),"不匹配");
            call(port,"shop.example.org","/missing",null,"200");
            call(port,"shop.example.org","/redirect",null,"200");
            call(port,"wrong.example.org","/item",null,"证书");
        }finally{server.stop(0);}
    }
    public static void main(String[] args)throws Exception{
        Path dir=Files.createDirectories(Path.of("tmp","v4-commerce-probe"));
        root=Files.createTempDirectory(dir,"test-");
        try{
            for(String ip:List.of("127.0.0.1","10.20.30.40","169.254.169.254","192.168.1.1","100.64.0.1","203.0.113.1")){
                try{LandingPolicy.publicLiteral(ip);throw new AssertionError("private address accepted");}
                catch(ApiError expected){if(expected.code!=400)throw expected;}
            }
            cert("ca","-genkeypair","-alias","ca","-keyalg","EC","-ext","bc:c","-dname","CN=QA only","-validity","60");
            cert("ca","-exportcert","-alias","ca","-file","ca.crt");
            cert("trusted","-importcert","-alias","ca","-file","ca.crt","-noprompt");
            leaf("fresh","-1d");leaf("expired","-10d");
            SSLContext.setDefault(context("trusted"));
            runPeer("fresh");
            runPeer("expired");
            selfSigned("demo",false);selfSigned("expiredPin",true);selfSigned("replacement",false);
            runPeer("demo");
            System.out.println("PASS commerce HTTPS: blocked local/reserved addresses, verified fixture DNS and IP SAN, invalid content, 404, 302, mismatched and expired certificates; isolated self-signed shop, wrong port, wrong pin, untrusted replacement, CA and expired leaf.");
        }finally{
            try(var children=Files.list(root)){
                for(Path f:children.toList())Files.deleteIfExists(f);
            }
            Files.deleteIfExists(root);
        }
    }
}
