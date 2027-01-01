package eco;

import java.util.*;
import static eco.ApiError.*;
import static eco.Util.*;

/** A publisher's primary site is also its organization identifier. Children cannot delegate. */
final class PublisherSites {
    static final String ACTIVE="m.status='ACTIVE' AND (m.publisher_site IS NULL OR EXISTS (SELECT 1 FROM members parent WHERE parent.site=m.publisher_site AND parent.status='ACTIVE'))";
    static String origin(String input) {
        String s=input.strip().toLowerCase(Locale.ROOT).replaceFirst("/$","");
        check(s.matches("https://[a-z0-9.-]+(:[0-9]{1,5})?|http://localhost:[0-9]{2,5}"),"请填写 HTTPS 站点源地址，不含路径。本机示例可用 http://localhost:18320");
        var uri=java.net.URI.create(s);
        check(uri.getHost()!=null && !uri.getHost().endsWith(".") && uri.getPort()!=0 && uri.getPort()<=65535,"域名或端口无效");
        return uri.getScheme()+"://"+uri.getHost()+(uri.getPort()<0 || uri.getPort()==(uri.getScheme().equals("https")?443:80)?"":":"+uri.getPort());
    }
    static void validate(String site) {
        check(site.matches("[a-z][a-z0-9_]{1,11}")&&!Set.of("ads","news","mall","reels","all").contains(site),"站点代号不可用");
    }
    static String home(Map<String,Object> owner){
        return str(owner,"site");
    }
    static boolean manages(Map<String,Object> owner,long uid){
        return owner!=null && "PUBLISHER".equals(owner.get("kind")) && owner.get("publisher_site")==null
            && ((owner.get("owner_id")!=null && num(owner,"owner_id")==uid)||num(owner,"org_access")==1);
    }
    static void writable(Dao d,Map<String,Object> owner,long uid,String site)throws Exception{
        if(!site.equals(home(owner)))permit(manages(owner,uid));
        permit(d.one("SELECT 1 FROM members m WHERE m.site=? AND (m.site=? OR m.publisher_site=?) AND m.kind='PUBLISHER' AND "+ACTIVE+" FOR UPDATE",site,home(owner),home(owner))!=null);
    }
    static Object request(Dao d,long uid,String publisher,Map<String,Object> body)throws Exception{
        String site=field(body,"site",12),source=origin(field(body,"origin",240)),format=field(body,"creativeFormat",12);
        validate(site);
        check(Set.of("STANDARD","VERTICAL").contains(format),"请选择素材版式");
        check(d.one("SELECT 1 FROM members WHERE site=?",site)==null,"该站点代号已使用");
        check(d.one("SELECT 1 FROM claimed_origins WHERE origin=?",source)==null,"该域名已接入");
        check(d.one("SELECT 1 FROM site_intakes WHERE uid=? AND status='PENDING' AND (site=? OR origin=?)",uid,site,source)==null,"已提交，等待审核");
        String challenge=token(),receipt=token();
        long id=d.insert("""
            INSERT INTO site_intakes(uid,publisher,site,name,origin,media_type,creative_format,note,challenge,receipt_hash)
            VALUES(?,?,?,?,?,?,?,?,?,?)
            """,uid,publisher,site,field(body,"name",60),source,field(body,"mediaType",32),format,field(body,"note",180),challenge,digest(receipt));
        return obj("id",id,"site",site,"origin",source,"challenge",challenge,"receipt",receipt,"status","PENDING");
    }
    static Object onboard(Dao d,Map<String,Object> body)throws Exception{
        d.begin();
        long uid;
        if(!str(body,"receipt").isBlank()){
            var last=d.one("SELECT uid FROM site_intakes WHERE receipt_hash=? AND publisher IS NULL AND status='REJECTED' FOR UPDATE",digest(field(body,"receipt",120)));
            permit(last!=null);
            uid=num(last,"uid");
            permit(d.one("SELECT 1 FROM users WHERE id=? AND role='APPLICANT' FOR UPDATE",uid)!=null);
            check(d.one("SELECT 1 FROM site_intakes WHERE uid=? AND status='PENDING'",uid)==null,"已有待审核申请");
        }else{
            var name=field(body,"username",40);var pass=field(body,"password",128);
            check(name.matches("[\\p{L}0-9_]{3,40}")&&pass.length()>=8,"请填写至少 3 位的机构账号和至少 8 位的密码");
            String salt=token();
            uid=d.insert("INSERT INTO users(username,role,salt,pass) VALUES(?,'APPLICANT',?,?)",name,salt,password(pass,salt));
        }
        Object result=request(d,uid,null,body);
        d.commit();return result;
    }
    static Object track(Dao d,Map<String,Object> body)throws Exception{
        var result=d.one("SELECT id,site,origin,name,media_type mediaType,creative_format creativeFormat,challenge,status,reason,reviewed FROM site_intakes WHERE receipt_hash=? AND publisher IS NULL",digest(field(body,"receipt",120)));
        if(result==null)throw new ApiError(404,"没有匹配的回执");
        return result;
    }
    static void review(Dao d,long uid,Map<String,Object> body)throws Exception{
        long id=num(body,"id");
        var row=d.one("SELECT * FROM site_intakes WHERE id=? FOR UPDATE",id);
        if(row==null||!"PENDING".equals(row.get("status")))throw new ApiError(409,"申请状态已变更，请刷新");
        String status=field(body,"status",16),reason="";
        if(status.equals("APPROVED")){
            check(Boolean.TRUE.equals(body.get("verified")),"请先人工核验站点归属和验证文件");
            String site=str(row,"site"),source=str(row,"origin");
            var parent=row.get("publisher");
            if(parent!=null)check(d.one("SELECT 1 FROM members WHERE site=? AND kind='PUBLISHER' AND status='ACTIVE' AND publisher_site IS NULL FOR UPDATE",parent)!=null,"所属发布商不可用");
            else check(d.update("UPDATE users SET role='PUBLISHER' WHERE id=? AND role='APPLICANT'",row.get("uid"))==1,"申请账号不可用");
            d.update("INSERT INTO claimed_origins(origin,site) VALUES(?,?)",source,site);
            d.update("INSERT INTO members(site,name,kind,media_type,creative_format,publisher_site,owner_id) VALUES(?,?,'PUBLISHER',?,?,?,?)",site,row.get("name"),row.get("media_type"),row.get("creative_format"),parent,parent==null?row.get("uid"):null);
            d.update("INSERT INTO partners(site,kind,origin,key_hash) VALUES(?,'PUBLISHER',?,?)",site,source,digest(token()));
            SitePolicy.enroll(d,site);
            d.update("INSERT INTO slots(site,code,label) VALUES(?,?,?)",site,site.toUpperCase(Locale.ROOT)+"_FEED","信息流");
        }else{
            check(status.equals("REJECTED"),"无效决定");
            reason=field(body,"reason",180);
        }
        d.update("UPDATE site_intakes SET status=?,reason=?,reviewed=NOW(),reviewer=? WHERE id=?",status,reason,uid,id);
    }
    static void requests(Dao d,Map<String,Object> out,boolean admin,String home)throws Exception{
        out.put("intakes",d.list("""
            SELECT a.id,a.site,a.name,a.origin,a.publisher,a.media_type mediaType,a.creative_format creativeFormat,
            a.note,a.challenge,a.status,a.created,a.reviewed,a.reason,u.username
            FROM site_intakes a JOIN users u ON u.id=a.uid
            WHERE ? OR a.publisher=? ORDER BY (a.status='PENDING') DESC,a.id DESC
            """,admin,home));
    }
}
