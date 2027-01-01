package eco;

import java.util.*;
import static eco.ApiError.*;
import static eco.Util.*;

final class AccessDao {
    static void authenticate(Dao d,String site,String key)throws Exception{
        if(equal(Db.config.getProperty("key."+site),key))return;
        var partner=d.one("SELECT key_hash FROM partners WHERE site=?",site);
        permit(partner!=null&&key!=null&&equal(str(partner,"key_hash"),digest(key)));
    }
    static void checked(Dao d,String site,String key)throws Exception{
        CommerceIntake.checked(d,site,false);
        d.update("UPDATE partners SET checked_at=NOW() WHERE site=? AND key_hash=?",site,digest(key));
    }
    static Object organizations(Dao d)throws Exception{
        return obj("items",d.list("SELECT site,name,kind,media_type AS mediaType FROM members m WHERE NOT EXISTS(SELECT 1 FROM merchants WHERE site=m.site) AND "+PublisherSites.ACTIVE+" ORDER BY name"));
    }
    static void audit(Dao d,long uid,String path,Map<String,Object> data)throws Exception{
        if(path.equals("interests")&&str(data,"action").equals("list"))return;
        String detail=str(data,"id")+" "+str(data,"site")+" "+str(data,"status");
        if(path.equals("interests"))detail="模拟 "+str(data,"action")+(str(data,"action").endsWith("_ALL")?"":" D-"+num(data,"id"));
        if(path.equals("catalog-import"))detail=str(data,"site")+(data.containsKey("confirm")?" 已确认":" 预览")+" "+((java.util.List<?>)data.get("rows")).size()+" 件";
        if(path.equals("commerce-cert")||path.equals("commerce-proof"))detail+=str(data,"peerFingerprint").matches("[a-f0-9]{64}")?" 核验站点证书 "+str(data,"peerFingerprint").substring(0,12):" 默认证书核验";
        if(path.equals("addresses"))detail="revision "+(num(data,"revision")+1);
        if(path.equals("profile"))detail+=" R-"+num(data,"uid")+" "+str(data,"category")+" "+str(data,"reason");
        if(path.equals("business-link"))detail+=" → "+str(data,"advertiser");
        if(path.equals("publisher")&&data.containsKey("share"))detail+=" share="+num(data,"share");
        d.update("INSERT INTO audit_log(operator_id,action,detail) VALUES(?,?,?)",uid,path,detail.strip());
    }
    static Object enroll(Dao d,Map<String,Object> data)throws Exception{
        String name=field(data,"username",40),pass=field(data,"password",128),site=field(data,"site",12);
        check(name.matches("[\\p{L}0-9_]{3,40}")&&pass.length()>=8,"账号至少 3 个字符，密码至少 8 位");
        permit(d.one("SELECT 1 FROM members m WHERE NOT EXISTS(SELECT 1 FROM merchants WHERE site=m.site) AND site=? AND kind IN ('PUBLISHER','ADVERTISER') AND "+PublisherSites.ACTIVE,site)!=null);
        var salt=token();
        d.begin();
        long applicant=d.insert("INSERT INTO users(username,role,salt,pass) VALUES(?,'APPLICANT',?,?)",name,salt,password(pass,salt));
        d.update("INSERT INTO applications(uid,site,note) VALUES(?,?,?)",applicant,site,field(data,"note",180));
        d.commit();return obj("ok",true);
    }
}
