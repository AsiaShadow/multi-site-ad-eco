package eco;

import java.util.*;
import static eco.ApiError.*;
import static eco.Util.*;

final class ConsoleService {
    static Object action(Dao d,long uid,WorkspaceDao workspace,String path,Map<String,Object> m)throws Exception{
        String role=workspace.role();
        String status=str(m,"status"),site=str(m,"site");
        boolean admin=role.equals("ADMIN");
        var owner=workspace.owner();
        permit(admin||(owner!=null&&role.equals(owner.get("kind"))&&"ACTIVE".equals(owner.get("status"))));
        switch(path){
            case "interests" -> {permit(admin);return InterestCenter.run(d,m);}
            case "site-policy" -> {permit(admin);return SitePolicy.change(d,uid,m);}
            case "billing-rules" -> {permit(admin);return BillingRules.action(d,uid,m);}
            case "signal-reset" -> {
                permit(admin);
                return IntegrityGuard.resume(d,uid,m);
            }
            case "commerce-invite" -> {
                permit(admin);
                return CommerceIntake.invite(d,uid,m);
            }
            case "commerce-proof","commerce-review","commerce-cert" -> {
                permit(admin);
                return CommerceIntake.review(d,uid,path,m);
            }
            case "catalog-import" -> {
                permit(role.equals("ADVERTISER"));
                return WebCatalog.run(d,uid,str(owner,"site"),m);
            }
            case "commerce-keys" -> {
                permit(role.equals("ADVERTISER"));
                return CommerceIntake.issue(d,uid,str(owner,"site"));
            }
            case "addresses" -> {
                permit(admin);
                return SiteAddressDao.save(d,uid,m);
            }
            case "incident","store","commerce-access","recheck","traffic" -> {return Operations.change(d,workspace,uid,path,m);}
            case "report-access" -> {return Measurement.change(d,workspace,uid,m);}
            case "site-request" -> {
                permit(PublisherSites.manages(owner,uid));
                return PublisherSites.request(d,uid,str(owner,"site"),m);
            }
            case "site-review" -> {
                permit(admin);
                PublisherSites.review(d,uid,m);
            }
            case "partner" -> {
                permit(admin);
                String kind=field(m,"kind",16),origin=PublisherSites.origin(field(m,"origin",240));
                PublisherSites.validate(site);
                check(Set.of("ADVERTISER","PUBLISHER").contains(kind),"请选择机构类型");
                d.update("INSERT INTO claimed_origins(origin,site) VALUES(?,?)",origin,site);
                String key=token();
                boolean publisher=kind.equals("PUBLISHER");
                String medium=publisher?str(m,"mediaType").strip():null;
                if(publisher&&medium.isBlank())medium="其他";
                String format=publisher&&m.containsKey("creativeFormat")?str(m,"creativeFormat"):"STANDARD";
                check((!publisher||medium.length()<=32)&&Set.of("STANDARD","VERTICAL").contains(format),"媒体形式或素材版式无效");
                d.update("INSERT INTO members(site,name,balance,kind,media_type,creative_format) VALUES(?,?,0,?,?,?)",site,field(m,"name",60),kind,medium,format);
                d.update("INSERT INTO partners(site,kind,origin,key_hash,issued_at) VALUES(?,?,?,?,NOW())",site,kind,origin,digest(key));
                SitePolicy.enroll(d,site);
                if(kind.equals("PUBLISHER"))d.update("INSERT INTO slots(site,code,label) VALUES(?,?,?)",site,site.toUpperCase(Locale.ROOT)+"_FEED","信息流");
                String sandboxKey=token();
                d.update("REPLACE INTO sandbox_keys VALUES(?,?)",site,digest(sandboxKey));
                return obj("key",key,"site",site,"sandboxKey",sandboxKey);
            }
            case "partner-privacy" -> {
                permit(admin&&d.one("SELECT 1 FROM site_policy sp LEFT JOIN partners p USING(site) WHERE sp.site=? AND (sp.registration='CONFIG' OR p.checked_at IS NOT NULL OR "+WebPlacement.VERIFIED+") FOR UPDATE",site)!=null);
                boolean enabled=Boolean.TRUE.equals(m.get("enabled"));
                d.update("REPLACE INTO partner_privacy VALUES(?,?)",site,enabled?1:0);
                if(!enabled)Grants.disable(d,site);
                return obj("ok",true);
            }
            case "business-link" -> {
                permit(admin);
                permit(d.one("SELECT 1 FROM members WHERE site=? AND kind='PUBLISHER' AND publisher_site IS NULL AND status='ACTIVE' FOR UPDATE",site)!=null);
                String buyer=str(m,"advertiser");
                d.update("DELETE FROM business_links WHERE publisher=?",site);
                if(!buyer.isEmpty()){
                    permit(d.one("SELECT 1 FROM members WHERE site=? AND kind='ADVERTISER' AND status='ACTIVE' FOR UPDATE",buyer)!=null);
                    d.update("INSERT INTO business_links(publisher,advertiser) VALUES(?,?)",site,buyer);
                }
            }
            case "publisher" -> {
                permit(admin);
                if(m.containsKey("share")){
                    long share=num(m,"share");
                    check(share>=0&&share<=100,"分成比例应为 0 到 100 之间的整数");
                    d.update("UPDATE members SET share=?,share_version=share_version+1 WHERE site=? AND kind='PUBLISHER' AND share<>?",share,site,share);
                }
                String format=field(m,"creativeFormat",12);
                check(Set.of("STANDARD","VERTICAL").contains(format),"请选择素材版式");
                check(d.update("UPDATE members SET media_type=?,creative_format=? WHERE site=? AND kind='PUBLISHER'",
                    field(m,"mediaType",32),format,site)==1,"发布商不存在");
            }
            case "rotate" -> {
                if(role.equals("ADVERTISER")){
                    permit(site.equals(str(owner,"site"))&&CommerceIntake.owner(d,uid,site));
                }else if(!admin){
                    permit(PublisherSites.manages(owner,uid));
                    PublisherSites.writable(d,owner,uid,site);
                }
                CommerceIntake.rotate(d,site);
                String key=token();
                d.update("DELETE FROM commerce_access WHERE site=?",site);
                check(d.update("UPDATE partners SET key_hash=?,issued_at=NOW(),checked_at=NULL WHERE site=?",digest(key),site)==1,"外部站点不存在");
                String sandboxKey=token();
                d.update("REPLACE INTO sandbox_keys VALUES(?,?)",site,digest(sandboxKey));
                Grants.disable(d,site);
                d.update("DELETE FROM partner_checks WHERE site=?",site);
                d.update("DELETE FROM integration_checks WHERE site=?",site);
                return obj("key",key,"sandboxKey",sandboxKey);
            }
            case "application" -> {
                permit(admin&&Set.of("APPROVED","REJECTED","REVOKED").contains(status));
                String reason=status.equals("APPROVED")?"":field(m,"reason",180);
                String before=status.equals("REVOKED")?"APPROVED":"PENDING";
                check(d.update("UPDATE applications SET status=?,reason=?,reviewed=NOW() WHERE id=? AND status=?",status,reason,num(m,"id"),before)==1,"申请状态已更新，请刷新");
                var application=d.one("SELECT a.site,a.uid,m.kind,m.status,m.publisher_site FROM applications a JOIN members m ON m.site=a.site WHERE a.id=? FOR UPDATE",num(m,"id"));
                if(status.equals("APPROVED"))check("ACTIVE".equals(application.get("status")),"请先恢复所属机构");
                if(status.equals("APPROVED")&&Boolean.TRUE.equals(m.get("orgAccess"))){
                    check("PUBLISHER".equals(application.get("kind"))&&application.get("publisher_site")==null,"仅主站可分配机构管理权限");
                    d.update("UPDATE applications SET org_access=1 WHERE id=?",num(m,"id"));
                }
                String newRole=status.equals("APPROVED")?str(application,"kind"):"INACTIVE";
                d.update("UPDATE users SET role=? WHERE id=?",newRole,application.get("uid"));
                d.update("DELETE FROM devices WHERE uid=?",application.get("uid"));
            }
            case "review" -> {
                permit(admin&&Set.of("APPROVED","REJECTED","PAUSED").contains(status));
                String reason=status.equals("APPROVED")?"":field(m,"reason",180);
                if(status.equals("APPROVED")){
                    var pending=d.one("SELECT advertiser,landing FROM campaigns WHERE id=? AND status='PENDING' FOR UPDATE",num(m,"id"));
                    check(pending!=null,"计划已经处理");
                    LandingPolicy.verify(d,pending);
                    d.update("UPDATE campaigns SET review_until=IF(landing IS NULL,NULL,NOW()+INTERVAL 30 DAY),review_hash="+Delivery.REVIEW+" WHERE id=?",num(m,"id"));
                }
                check(d.update("UPDATE campaigns SET status=?,reason=? WHERE id=? AND (status='PENDING' OR (?='PAUSED' AND status='APPROVED'))",status,reason,num(m,"id"),status)==1,"审核状态已更新，请刷新");
                String focus="APPROVED".equals(status)?"":str(m,"focus");
                check(Set.of("","landing","store","title","image","budget","declaration").contains(focus),"审核项无效");
                d.update("UPDATE campaigns SET review_field=? WHERE id=?",focus,num(m,"id"));
                Operations.snapshot(d,uid,num(m,"id"),status,reason);
            }
            case "member" -> {
                permit(admin&&Set.of("ACTIVE","FROZEN").contains(status));
                check(d.update("UPDATE members SET status=? WHERE site=?",status,site)==1,"会员不存在");
                if(status.equals("FROZEN"))d.update("DELETE FROM commerce_access WHERE site=?",site);
                if(status.equals("FROZEN"))for(var row:d.list("SELECT site FROM members WHERE site=? OR publisher_site=?",site,site))Grants.disable(d,str(row,"site"));
            }
            case "profile" -> {
                permit(admin);
                field(m,"reason",80);
                long person=num(m,"uid");
                permit(d.one("SELECT id FROM pair_grants WHERE id=? AND phase='ACTIVE' AND expires>NOW() FOR UPDATE",person)!=null);
                String cat=field(m,"category",16);
                check(Delivery.categories.contains(cat),"类目无效");
                d.update("DELETE FROM behaviors WHERE uid=? AND category=?",person,cat);
                long weight=num(m,"weight");check(weight>=0&&weight<=100,"权重范围 0 到 100");
                if(weight>0)d.insert("INSERT INTO behaviors(event_id,uid,product_id,category,kind,weight) VALUES(?,?,0,?,'MANUAL',?)",token(),person,cat,weight);
            }
            case "slot" -> {
                permit(role.equals("PUBLISHER"));
                if(site.isBlank())site=str(owner,"site");
                PublisherSites.writable(d,owner,uid,site);
                String code=field(m,"code",32);
                check(code.matches("[A-Z0-9_]{3,32}"),"请使用大写字母、数字和下划线");
                if(m.containsKey("label")){
                    String layout=str(m,"layout");
                    check(Set.of("","STANDARD","VERTICAL").contains(layout),"请选择素材版式");
                    Long w=str(m,"width").isEmpty()?null:num(m,"width"),h=str(m,"height").isEmpty()?null:num(m,"height");
                    check((w==null&&h==null)||(w!=null&&h!=null&&w>=1&&w<=8192&&h>=1&&h<=8192),"请同时填写有效宽高");
                    d.update("INSERT INTO slots(site,code,label,layout,width_px,height_px) VALUES(?,?,?,?,?,?)",site,code,field(m,"label",50),layout.isEmpty()?null:layout,w,h);
                }
                else {
                    check(d.update("UPDATE slots SET enabled=1-enabled WHERE site=? AND code=?",site,code)==1,"未找到广告位");
                    d.update("DELETE FROM partner_checks WHERE site=? AND slot=?",site,code);
                    d.update("DELETE FROM integration_checks WHERE site=? AND slot=?",site,code);
                }
            }
            case "credit" -> {
                permit(admin);
                check(d.update("UPDATE members m SET m.balance=m.balance+? WHERE m.site=? AND (EXISTS(SELECT 1 FROM partners WHERE site=m.site) OR EXISTS(SELECT 1 FROM merchants WHERE site=m.site)) AND m.kind='ADVERTISER'",Delivery.money(m,"amount"),site)==1,"广告主不存在");
            }
            case "fund" -> {
                permit(role.equals("ADVERTISER"));
                long money=Delivery.money(m,"amount");
                d.update("UPDATE members SET balance=balance+? WHERE site=?",money,owner.get("site"));
            }
            case "preview" -> {
                permit(role.equals("ADVERTISER"));
                return MerchantDao.parse(field(m,"landing",500));
            }
            case "create" -> {
                permit(role.equals("ADVERTISER"));
                if(!WebCatalog.eligible(d,uid,str(owner,"site"),m)){
                    SitePolicy.requirePlanAccess(d,str(owner,"site"));
                    CommerceIntake.plan(d,str(owner,"site"),m);
                }
                return new Delivery(d,str(owner,"site"),m).create();
            }
            case "toggle" -> {
                permit(role.equals("ADVERTISER"));
                var paused=d.one("SELECT productId,landing,category,target_policy policy FROM campaigns WHERE id=? AND advertiser=? AND status='PAUSED' FOR UPDATE",num(m,"id"),owner.get("site"));
                if(paused!=null&&!WebCatalog.eligible(d,uid,str(owner,"site"),paused))SitePolicy.requirePlanAccess(d,str(owner,"site"));
                check(d.update("UPDATE campaigns SET status=IF(status='APPROVED','PAUSED','APPROVED') WHERE id=? AND status IN ('APPROVED','PAUSED') AND reason='' AND (review_until IS NULL OR review_until>NOW()) AND advertiser=?",num(m,"id"),owner.get("site"))==1,"当前计划不可切换");
            }
            default -> throw new ApiError(404,"操作不存在");
        }
        return obj("ok",true);
    }
}
