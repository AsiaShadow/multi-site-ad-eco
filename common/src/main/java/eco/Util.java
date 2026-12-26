package eco;
import java.security.*;
import java.util.*;
import java.nio.charset.StandardCharsets;
import javax.crypto.*;
import javax.crypto.spec.*;
import static eco.ApiError.check;

public final class Util {
    private static final SecureRandom RANDOM=new SecureRandom();
    public static String token(){
        byte[] buf=new byte[32];RANDOM.nextBytes(buf);
        return HexFormat.of().formatHex(buf);
    }
    public static String digest(String text){
        try{return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(text.getBytes(StandardCharsets.UTF_8)));}
        catch(Exception ex){throw new IllegalStateException(ex);}
    }
    public static String password(String raw,String salt)throws Exception{
        var spec=new PBEKeySpec(raw.toCharArray(),salt.getBytes(StandardCharsets.UTF_8),600000,256);
        try{return HexFormat.of().formatHex(SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(spec).getEncoded());}
        finally{spec.clearPassword();}
    }
    public static boolean equal(String a,String b){
        return a!=null&&b!=null&&MessageDigest.isEqual(a.getBytes(StandardCharsets.UTF_8),b.getBytes(StandardCharsets.UTF_8));
    }
    public static String str(Map<String,Object> m,String k){return Objects.toString(m.get(k),"").trim();}
    public static String field(Map<String,Object> m,String k,int max){
        var s=str(m,k);check(!s.isEmpty()&&s.length()<=max,"请检查字段 "+k);return s;
    }
    public static long num(Map<String,Object> m,String k){return Long.parseLong(str(m,k));}
    public static Map<String,Object> obj(Object...kv){
        var m=new LinkedHashMap<String,Object>();
        for(int i=0;i<kv.length;i+=2)m.put((String)kv[i],kv[i+1]);
        return m;
    }
}
