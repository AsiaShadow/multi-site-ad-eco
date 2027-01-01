package eco;

import java.io.ByteArrayInputStream;
import java.net.URI;
import java.security.*;
import java.security.cert.CertificateFactory;
import java.security.cert.X509Certificate;
import java.util.*;
import javax.net.ssl.*;

import static eco.ApiError.*;
import static eco.Util.*;

/** Optional, exact leaf pin for a separately verified, self-signed classroom shop.
 * No system trust change; the default CA check is used whenever no pin is recorded. */
record CommerceCertificate(String origin,X509Certificate leaf,String fingerprint) {
    static CommerceCertificate parse(String origin,String data,String fingerprint){
        try{
            check(data.length()<=16384&&fingerprint.matches("[0-9a-f]{64}"),"请检查公钥证书与 SHA-256 指纹");
            byte[] der=Base64.getDecoder().decode(data);
            check(equal(HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(der)),fingerprint),
                "证书指纹不一致，请重新核对");
            var input=new ByteArrayInputStream(der);
            var cert=(X509Certificate)CertificateFactory.getInstance("X.509").generateCertificate(input);
            check(input.available()==0&&Arrays.equals(cert.getEncoded(),der)&&cert.getBasicConstraints()<0,
                "请使用单张站点公钥证书，不能使用根证书或证书链");
            cert.checkValidity();
            check(cert.getIssuerX500Principal().equals(cert.getSubjectX500Principal()),"仅用于该商城的自签测试证书");
            cert.verify(cert.getPublicKey());
            var alg=cert.getSigAlgName().toUpperCase(Locale.ROOT);
            var key=cert.getPublicKey();
            check((key instanceof java.security.interfaces.RSAKey rsa&&rsa.getModulus().bitLength()>=2048||
                   key instanceof java.security.interfaces.ECKey ec&&ec.getParams().getOrder().bitLength()>=256)
                &&(alg.startsWith("SHA256")||alg.startsWith("SHA384")||alg.startsWith("SHA512")),
                "请使用 RSA 2048 位以上或 P-256 以上、SHA-256 以上的自签站点证书");
            var usage=cert.getExtendedKeyUsage();
            check(usage==null||usage.contains("1.3.6.1.5.5.7.3.1"),"该证书没有服务器认证用途");
            var uri=URI.create(origin);
            String host=uri.getHost();
            var names=cert.getSubjectAlternativeNames();
            check("https".equals(uri.getScheme())&&host!=null&&origin.equals("https://"+uri.getRawAuthority())
                &&names!=null&&names.stream().anyMatch(e->Objects.equals(e.get(0),host.matches("[0-9.]+")?7:2)
                &&host.equalsIgnoreCase(String.valueOf(e.get(1)))),"证书 SAN 未精确包含登记的域名或 IP");
            return new CommerceCertificate(origin,cert,fingerprint);
        }catch(GeneralSecurityException|IllegalArgumentException ex){
            throw new ApiError(400,"公钥证书无效、尚未生效或已过期，请联系商城重新核对");
        }
    }
    static CommerceCertificate submitted(String origin,Map<String,Object> body){
        if(!body.containsKey("peerCertificate")&&!body.containsKey("peerFingerprint"))return null;
        check(Boolean.TRUE.equals(body.get("fingerprintVerified")),"请通过独立渠道确认商城的证书指纹");
        return parse(origin,field(body,"peerCertificate",16384),field(body,"peerFingerprint",64));
    }
    static CommerceCertificate find(Dao d,String site,String origin)throws Exception{
        var saved=d.one("""
            SELECT c.leaf_der,c.fingerprint FROM commerce_test_cert c JOIN commerce_sites s ON s.intake=c.intake
            WHERE s.site=? AND s.origin=? AND c.origin=s.origin
            """,site,origin);
        return saved==null?null:parse(origin,str(saved,"leaf_der"),str(saved,"fingerprint"));
    }
    static void replace(Dao d,long id,long uid,CommerceCertificate pin)throws Exception{
        d.update("DELETE FROM commerce_test_cert WHERE intake=?",id);
        if(pin!=null)d.update("""
            INSERT INTO commerce_test_cert(intake,origin,leaf_der,fingerprint,verified_by) VALUES(?,?,?,?,?)
            """,id,pin.origin(),Base64.getEncoder().encodeToString(pin.leaf().getEncoded()),pin.fingerprint(),uid);
    }
    SSLSocketFactory factory(URI target)throws SSLException{
        check(origin.equals(target.getScheme()+"://"+target.getRawAuthority()),"证书与登记的 HTTPS 站点不一致");
        try{
            leaf.checkValidity();
            var store=KeyStore.getInstance(KeyStore.getDefaultType());
            store.load(null,null);
            store.setCertificateEntry("peer",leaf);
            var tmf=TrustManagerFactory.getInstance(TrustManagerFactory.getDefaultAlgorithm());
            tmf.init(store);
            var ctx=SSLContext.getInstance("TLS");
            ctx.init(null,tmf.getTrustManagers(),null);
            return ctx.getSocketFactory();
        }catch(GeneralSecurityException|java.io.IOException e){throw new SSLException("Invalid shop certificate",e);}
    }
}
