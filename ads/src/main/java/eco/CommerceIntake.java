package eco;

import java.net.URI;
import java.util.*;
import static eco.ApiError.*;
import static eco.Util.*;

/** Commerce onboarding has no publisher permissions. Private receipts are never proof files. */
final class CommerceIntake {
    private static final String VIEW="""
        SELECT a.id,a.site,a.name,a.contact,a.origin,a.sample,a.privacy,a.is_claim AS isClaim,a.status,a.reason,a.focus,
          a.revision,a.challenge,a.expires,a.proven,a.created,a.updated,IF(a.expires>NOW(3),1,0) fresh,u.username,
          (SELECT cert.fingerprint FROM commerce_test_cert cert WHERE cert.intake=a.id AND cert.origin=a.origin) peerFingerprint,
          (SELECT f.publisher FROM commerce_affiliations f WHERE f.intake=a.id) affiliatePublisher
        FROM commerce_intakes a JOIN users u ON a.uid=u.id
        """;
    private static Map<String,Object> receipt(Dao d,String raw,boolean lock)throws Exception{
        var row=d.one(VIEW+" WHERE a.receipt_hash=?"+(lock?" FOR UPDATE":""),digest(raw));
        if(row==null)throw new ApiError(404,"未找到电商申请，请检查私有回执");
        return row;
    }
    private static void same(Map<String,Object> old,Map<String,Object> body){
        if(old==null||num(old,"revision")!=num(body,"revision"))
            throw new ApiError(409,"申请状态已变化，请刷新后再操作");
    }
    private static String binding(String user,String contact){
        return digest("commerce-contact|"+user+"|"+contact);
    }
    static Object invite(Dao d,long uid,Map<String,Object> body)throws Exception{
        String user=field(body,"username",40),contact=field(body,"contact",120),ticket=field(body,"ticket",80);
        check(user.matches("[\\p{L}0-9_]{3,40}")&&contact.length()>=4,"请核对负责人账号和业务联系方式");
        check(Boolean.TRUE.equals(body.get("verified"))&&ticket.matches("[a-zA-Z0-9_-]{6,80}"),"请人工核实联系方式并登记核验工单");
        String bind=binding(user,contact),code=token().substring(0,16).toLowerCase(Locale.ROOT);
        d.update("DELETE FROM commerce_contact_passes WHERE used_intake IS NULL AND (binding=? OR expires<=NOW(3))",bind);
        d.update("""
            INSERT INTO commerce_contact_passes(secret_hash,binding,issuer,ticket,expires)
             VALUES(?,?,?,?,NOW(3)+INTERVAL 15 MINUTE)
            """,digest(code),bind,uid,ticket);
        return obj("verification",code,"minutes",15);
    }
    static Object apply(Dao d,Map<String,Object> body)throws Exception{
        String action=field(body,"action",14),raw=str(body,"receipt");
        check(Set.of("save","submit","track","renew","withdraw").contains(action),"申请操作无效");
        if(action.equals("track"))return receipt(d,field(body,"receipt",100),false);
        boolean editing=Set.of("save","submit").contains(action),created=raw.isEmpty();
        d.begin();
        if(created){
            check(editing,"请填写私有回执");
            String name=field(body,"username",40),pass=field(body,"password",128);
            check(name.matches("[\\p{L}0-9_]{3,40}")&&pass.length()>=8,"机构账号至少 3 位，密码至少 8 位");
            String salt=token();
            long uid=d.insert("INSERT INTO users(username,role,salt,pass) VALUES(?,'APPLICANT',?,?)",name,salt,password(pass,salt));
            raw=token();
            d.insert("INSERT INTO commerce_intakes(uid,receipt_hash) VALUES(?,?)",uid,digest(raw));
        }
        var row=receipt(d,raw,true);
        if(!created)same(row,body);
        long id=num(row,"id");
        String state=str(row,"status");
        check(!Set.of("APPROVED","WITHDRAWN").contains(state),"申请已经结束");
        if(editing){
            check(Set.of("DRAFT","RETURNED").contains(state),"请等待审核或先撤回申请");
            String site=str(body,"site"),name=str(body,"name"),origin=str(body,"origin");
            String contact=str(body,"contact"),sample=str(body,"sample"),privacy=str(body,"privacy");
            boolean claim=Boolean.TRUE.equals(body.get("isClaim"));
            check(site.length()<=12&&name.length()<=60&&origin.length()<=240&&contact.length()<=120&&sample.length()<=240&&privacy.length()<=240,"字段过长");
            if(action.equals("save")){
                String bind=binding(str(row,"username"),contact);
                check(contact.length()>=4,"保存草稿需提供已核验的业务联系方式");
                if(d.one("SELECT 1 FROM commerce_contact_passes WHERE binding=? AND used_intake=?",bind,id)==null){
                    String code=str(body,"verification").toLowerCase(Locale.ROOT);
                    check(code.matches("[a-f0-9]{16}")&&d.update("""
                        UPDATE commerce_contact_passes SET used_intake=?,used_at=NOW(3)
                         WHERE secret_hash=? AND binding=? AND used_intake IS NULL AND expires>NOW(3)
                        """,id,digest(code),bind)==1,"请核对负责人账号、联系方式和草稿验证码，过期请联系管理员重新签发");
                }
            }
            if(action.equals("submit")){
                PublisherSites.validate(site);
                check(!name.isBlank()&&contact.length()>=4,"请填写机构名称和有效业务联系方式");
                origin=PublisherSites.origin(origin);
                URI u=URI.create(origin);
                check("https".equals(u.getScheme())&&u.getHost().contains(".")&&!u.getHost().endsWith(".localhost"),"需要公网 HTTPS 域名或 IP，可带端口");
                if(u.getHost().matches("[0-9.]+"))LandingPolicy.publicLiteral(u.getHost());
                for(String path:List.of(sample,privacy)){
                    check(path.matches("/[A-Za-z0-9_./~-]+")&&!path.contains("//")&&URI.create(path).normalize().getRawPath().equals(path)
                        &&(origin+path).length()<=500,"商品和隐私页面请使用以 / 开头的本站直达路径，不含参数");
                }
                check(!sample.equals(privacy)&&!sample.equals("/.well-known/adpulse.txt"),"请分别填写真实商品和隐私页面");
                if(claim)claimable(d,site,origin,false);
                else check(d.one("SELECT site FROM claimed_origins WHERE origin=? OR site=?",origin,site)==null
                        &&d.one("SELECT site FROM members WHERE site=?",site)==null,"站点代号或源地址已登记，老商城请使用认领流程");
            }
            d.update("""
                UPDATE commerce_intakes SET site=?,name=?,contact=?,origin=?,sample=?,privacy=?,is_claim=?,status='DRAFT',
                  reason='',focus='',revision=revision+1 WHERE id=?
                """,site,name,contact,origin,sample,privacy,claim?1:0,id);
        }
        if(!action.equals("save"))CommerceCertificate.replace(d,id,0,null);
        if(action.equals("withdraw")){
            d.update("""
                UPDATE commerce_intakes SET status='WITHDRAWN',challenge=NULL,expires=NULL,proven=NULL,
                  contact='',reason='',focus='',revision=revision+1 WHERE id=?
                """,id);
        }else if(!action.equals("save")){
            if(action.equals("renew"))check(state.equals("PENDING"),"当前不可重新签发验证文件");
            d.update("""
                UPDATE commerce_intakes SET challenge=?,expires=NOW(3)+INTERVAL 30 MINUTE,proven=NULL,
                  probe_by=NULL,status='PENDING',reason='',focus='',revision=revision+1 WHERE id=?
                """,token(),id);
        }
        var result=receipt(d,raw,false);
        if(created)result.put("receipt",raw);
        d.commit();
        return result;
    }
    private static void claimable(Dao d,String site,String origin,boolean lock)throws Exception{
        check(d.one("""
            SELECT m.site FROM members m JOIN partners p ON p.site=m.site JOIN claimed_origins c ON c.site=m.site
            WHERE m.site=? AND m.kind='ADVERTISER' AND m.status='ACTIVE' AND m.owner_id IS NULL
              AND p.kind='ADVERTISER' AND p.origin=? AND c.origin=p.origin
            """+(lock?" FOR UPDATE":""),site,origin)!=null,"认领仅限已核对原机构、代号和来源且未绑定负责人的外部商城");
    }
    static Object review(Dao d,long uid,String path,Map<String,Object> m)throws Exception{
        long id=num(m,"id");
        var row=d.one("SELECT *,IF(expires>NOW(3),1,0) fresh FROM commerce_intakes WHERE id=? FOR UPDATE",id);
        same(row,m);
        String state=str(row,"status");
        if(path.equals("commerce-cert")){
            check(state.equals("APPROVED")&&Boolean.TRUE.equals(m.get("approvedPort"))&&str(row,"origin").equals(str(m,"approvedOrigin")),
                "请先确认已批准商城及登记端口");
            String actual=str(row,"origin");
            check(d.one("""
                SELECT 1 FROM commerce_sites s JOIN partners p ON s.site=p.site AND s.origin=p.origin
                WHERE s.intake=? AND s.origin=? AND s.site=? FOR UPDATE
                """,id,actual,row.get("site"))!=null,"商城已变更，请重新核验");
            var replacement=CommerceCertificate.submitted(actual,m);
            check(replacement!=null||Boolean.TRUE.equals(m.get("useDefault")),"请选择新证书或恢复默认信任");
            LandingPolicy.recheck(actual,str(row,"sample"),replacement);
            CommerceCertificate.replace(d,id,uid,replacement);
            d.update("UPDATE commerce_intakes SET revision=revision+1 WHERE id=?",id);
            return obj("ok",true);
        }
        if(!Set.of("PENDING","VERIFIED").contains(state))throw new ApiError(409,"这份申请已处理，请刷新列表");
        String site=str(row,"site"),origin=str(row,"origin");
        if(path.equals("commerce-proof")){
            check(state.equals("PENDING")&&num(row,"fresh")==1,"验证文件已过期或已完成，请申请人刷新进度");
            check(origin.equals(str(m,"approvedOrigin"))&&Boolean.TRUE.equals(m.get("approvedPort")),"尚未获准核验此站点和端口");
            var pin=CommerceCertificate.submitted(origin,m);
            try{
                LandingPolicy.prove(origin,str(row,"sample"),str(row,"challenge"),pin);
            }catch(ApiError bad){
                d.update("UPDATE commerce_intakes SET reason=?,focus='origin',revision=revision+1 WHERE id=?",bad.getMessage(),id);
                return obj("ok",false,"reason",bad.getMessage());
            }
            check(d.update("""
                UPDATE commerce_intakes SET status='VERIFIED',proven=NOW(3),probe_by=?,reason='',focus='',revision=revision+1
                  WHERE id=? AND expires>NOW(3)
                """,uid,id)==1,"验证文件已过期，请申请人重新生成");
            CommerceCertificate.replace(d,id,uid,pin);
            return obj("ok",true,"peerFingerprint",pin==null?null:pin.fingerprint());
        }
        if("RETURNED".equals(str(m,"status"))){
            CommerceCertificate.replace(d,id,uid,null);
            String focus=field(m,"focus",20);
            check(Set.of("name","contact","origin","sample","privacy","site","claim").contains(focus),"请选择补件内容");
            d.update("""
                UPDATE commerce_intakes SET status='RETURNED',reason=?,focus=?,reviewer=?,challenge=NULL,expires=NULL,
                 proven=NULL,probe_by=NULL,revision=revision+1 WHERE id=?
                """,field(m,"reason",180),focus,uid,id);
            return obj("ok",true);
        }
        check("APPROVED".equals(str(m,"status"))&&"VERIFIED".equals(state)&&row.get("proven")!=null
            &&num(row,"fresh")==1,"需在验证时限内完成文件、证书和商品页核验，过期请退回补件");
        check(Boolean.TRUE.equals(m.get("verified")),"请核验机构身份、联系方式、申请人权限和隐私入口");
        long applicant=num(row,"uid");
        String reference=null;
        boolean claim=num(row,"is_claim")==1;
        if(claim){
            claimable(d,site,origin,true);
            reference=field(m,"authorityRef",80);
            check(Boolean.TRUE.equals(m.get("authorized"))&&reference.matches("[a-zA-Z0-9_-]{6,80}"),"请核对原机构授权并登记审批工单号");
            check(d.update("UPDATE members SET owner_id=? WHERE site=? AND owner_id IS NULL",applicant,site)==1,"该商城已认领");
        }else{
            d.update("INSERT INTO claimed_origins(origin,site) VALUES(?,?)",origin,site);
            d.update("INSERT INTO members(site,name,owner_id,kind) VALUES(?,?,?,'ADVERTISER')",site,row.get("name"),applicant);
            d.update("INSERT INTO partners(site,kind,origin,key_hash) VALUES(?,'ADVERTISER',?,?)",site,origin,digest(token()));
        }
        check(d.update("UPDATE users SET role='ADVERTISER' WHERE id=? AND role='APPLICANT'",applicant)==1,"申请账号已失效");
        d.update("""
            INSERT INTO commerce_sites(site,intake,origin) VALUES(?,?,?)
            """,site,id,origin);
        d.update("""
            UPDATE commerce_intakes SET status='APPROVED',challenge=NULL,expires=NULL,reviewer=?,authority_ref=?,
              revision=revision+1 WHERE id=?
            """,uid,reference,id);
        // Identity metadata only. Never create a delegation, merge owners or move funds.
        if(Boolean.TRUE.equals(m.get("affiliate"))){
            String publisher=field(m,"publisher",12),linkTicket=field(m,"affiliationTicket",80);
            check(site.equals(str(m,"confirmedAdvertiser"))&&Boolean.TRUE.equals(m.get("affiliationVerified"))
                &&linkTicket.matches("[a-zA-Z0-9_-]{6,80}"),"请核实双方机构、广告主代号并登记关联工单");
            check(!publisher.equals(site)&&d.one("""
                SELECT p.site FROM partners p JOIN members pub ON pub.site=p.site
                 WHERE p.site=? AND p.kind='PUBLISHER' AND pub.kind='PUBLISHER'
                  AND pub.publisher_site IS NULL AND pub.status='ACTIVE' AND p.origin<>?
                  AND NOT EXISTS(SELECT 1 FROM business_links b WHERE b.publisher=p.site AND b.advertiser=?)
                 FOR UPDATE
                """,publisher,origin,site)!=null,"请选择独立源、无代理关系且正常启用的发布商主站");
            d.update("""
                INSERT INTO commerce_affiliations(advertiser,publisher,intake,verifier,ticket) VALUES(?,?,?,?,?)
                """,site,publisher,id,uid,linkTicket);
        }
        SitePolicy.enroll(d,site);
        return obj("ok",true,"site",site,"claimed",claim);
    }

    static boolean owner(Dao d,long uid,String site)throws Exception{
        return d.one("""
            SELECT a.site FROM commerce_sites a JOIN members m ON m.site=a.site JOIN partners p ON p.site=a.site
              WHERE m.site=? AND m.owner_id=? AND m.kind='ADVERTISER' AND m.status='ACTIVE' AND p.origin=a.origin FOR UPDATE
            """,site,uid)!=null;
    }
    static Object issue(Dao d,long uid,String site)throws Exception{
        permit(owner(d,uid,site));
        String key=token(),sandbox=token();
        if(d.update("""
            UPDATE partners p JOIN commerce_sites a ON a.site=p.site JOIN commerce_intakes i ON i.id=a.intake
              SET p.key_hash=?,p.issued_at=NOW(),p.checked_at=NULL
              WHERE p.site=? AND i.is_claim=0 AND p.issued_at IS NULL
            """,digest(key),site)!=1)throw new ApiError(409,"已有凭证，请妥善保存或使用轮换功能");
        d.update("INSERT INTO sandbox_keys VALUES(?,?)",site,digest(sandbox));
        return obj("site",site,"key",key,"sandboxKey",sandbox);
    }
    static void rotate(Dao d,String site)throws Exception{
        check(d.one("""
            SELECT a.site FROM commerce_sites a JOIN commerce_intakes i ON i.id=a.intake JOIN partners p ON p.site=a.site
             WHERE a.site=? AND i.is_claim=0 AND p.issued_at IS NULL FOR UPDATE
            """,site)==null,"请先由商城负责人领取首组凭证");
        d.update("UPDATE commerce_sites SET sandbox_at=NULL WHERE site=?",site);
    }
    static void checked(Dao d,String site,boolean sandbox)throws Exception{
        if(sandbox)d.update("UPDATE commerce_sites SET sandbox_at=NOW(3) WHERE site=?",site);
        else check(d.one("""
            SELECT a.site FROM commerce_sites a JOIN partners p ON p.site=a.site
             WHERE a.site=? AND (a.origin<>p.origin OR (a.sandbox_at IS NULL AND p.checked_at IS NULL))
            """,site)==null,"请核对已登记源并先完成 sandbox 沙箱联调");
    }
    static void plan(Dao d,String site,Map<String,Object> m)throws Exception{
        var row=d.one("""
            SELECT p.checked_at,IF(p.origin=a.origin,1,0) sameOrigin FROM commerce_sites a JOIN partners p ON p.site=a.site
              WHERE a.site=? FOR UPDATE
            """,site);
        if(row==null)return;
        check(row.get("checked_at")!=null&&num(row,"sameOrigin")==1,"请先完成商城联调");
        var product=d.one("SELECT category,landing FROM catalog_items WHERE site=? AND product_id=? AND available=1 FOR UPDATE",site,num(m,"productId"));
        check(product!=null&&str(product,"landing").equals(str(m,"landing"))&&str(product,"category").equals(str(m,"category")),"请先同步最新在售商品");
    }
    static void dashboard(Dao d,Map<String,Object> out,WorkspaceDao ws,long uid)throws Exception{
        if(!ws.role().equals("ADMIN")&&ws.owner()!=null){
            String account=str(ws.owner(),"site");
            out.put("commerceAffiliations",d.list("""
                SELECT advertiser,publisher FROM commerce_affiliations WHERE advertiser=? OR publisher=?
                """,account,account));
        }
        if(ws.role().equals("ADMIN")){
            out.put("commerceAffiliations",d.list("SELECT advertiser,publisher,ticket,verified_at FROM commerce_affiliations"));
            out.put("commerceIntakes",d.list(VIEW+"""
                WHERE a.status NOT IN ('DRAFT','WITHDRAWN')
                ORDER BY (a.status IN ('PENDING','VERIFIED')) DESC,a.updated DESC
                """));
        }else if(ws.role().equals("ADVERTISER")){
            String site=str(ws.owner(),"site");
            var launch=d.one("""
                SELECT p.site,p.origin,p.issued_at issuedAt,p.checked_at checkedAt,a.sandbox_at sandboxAt,
                 IF(m.owner_id=? AND a.site IS NOT NULL,1,0) ownerAccess,
                 IF(a.origin=p.origin AND sp.catalog=1 AND sp.channel IN ('DUAL','V3_ONLY'),1,0) manualAccess,
                 IF(sp.advertising=1 AND sp.channel<>'PAUSED',1,0) planAccess,
                 IF(i.is_claim=0 AND p.issued_at IS NULL,1,0) firstIssue,i.is_claim isClaim,i.sample,
                 IF(pp.enabled=1,1,0) interest,IF(c.site IS NULL,0,1) conversions
                FROM partners p JOIN members m ON m.site=p.site
                LEFT JOIN site_policy sp ON sp.site=p.site
                LEFT JOIN commerce_sites a ON a.site=p.site
                LEFT JOIN commerce_intakes i ON i.id=a.intake
                LEFT JOIN partner_privacy pp ON pp.site=p.site LEFT JOIN commerce_access c ON c.site=p.site
                WHERE p.site=? AND p.kind='ADVERTISER'
                """,uid,site);
            if(launch!=null){
                launch.put("items",d.list("""
                    SELECT i.product_id id,i.title,i.category,i.landing,s.sku,i.revision,IF(w.revision=i.revision,1,0) AS `manual`
                     FROM catalog_items i LEFT JOIN sku_mapping s ON s.id=i.product_id AND s.site=i.site
                     LEFT JOIN web_catalog w ON w.site=i.site AND w.product_id=i.product_id
                     WHERE i.site=? AND i.available=1 ORDER BY i.product_id DESC
                    """,site));
                if(num(launch,"ownerAccess")==1)launch.put("offline",d.list("""
                    SELECT i.product_id id,i.title,i.category,i.landing,s.sku,i.revision,1 AS `manual`
                    FROM catalog_items i JOIN sku_mapping s ON s.id=i.product_id AND s.site=i.site
                    JOIN web_catalog w ON w.site=i.site AND w.product_id=i.product_id AND w.revision=i.revision
                    WHERE i.site=? AND i.available=0 ORDER BY w.updated DESC
                    """,site));
                out.put("commerceLaunch",launch);
            }
        }
    }
}
