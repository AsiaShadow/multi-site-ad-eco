package eco;

import java.util.*;
import static eco.Util.*;
import static eco.ApiError.*;

/** One rights check for all HTTP adapters. Client fields never determine the role. */
final class SitePolicy {
    static final String SHARED = """
        EXISTS (SELECT 1 FROM site_policy sp JOIN partner_privacy pp ON pp.site=sp.site
        LEFT JOIN partners pk ON pk.site=sp.site
        WHERE sp.site=m.site AND sp.channel<>'PAUSED' AND pp.enabled=1
          AND (sp.registration='CONFIG' OR (pk.checked_at IS NOT NULL AND pk.kind=m.kind)))
        """;

    static void enroll(Dao d,String site)throws Exception{
        d.update("""
            INSERT IGNORE INTO site_policy(site,registration,catalog,advertising,serving,attribution)
            SELECT m.site,'PARTNER',m.kind='ADVERTISER',m.kind='ADVERTISER',m.kind='PUBLISHER',m.kind='ADVERTISER'
            FROM members m JOIN partners p USING(site) WHERE m.site=? AND p.kind=m.kind
            """,site);
    }
    static void sharing(Dao d,String site)throws Exception{
        permit(d.one("SELECT 1 FROM members m WHERE m.site=? AND "+PublisherSites.ACTIVE+" AND "+SHARED+" FOR SHARE",site)!=null);
    }
    static boolean cleanup(String path,Map<String,Object> m){
        return path.equals("erase")||Set.of("privacy","identity","consents","measurement").contains(path)
                &&Set.of("clear","revoke","revokeAll","unmeasure").contains(str(m,"action"));
    }
    static boolean allow(Dao d,String site,String path,Map<String,Object> data,boolean modern,boolean sandbox)throws Exception{
        var p=d.one("""
            SELECT sp.*,m.kind,m.product_path,pk.checked_at,pk.kind partnerKind,
            EXISTS(SELECT 1 FROM partner_privacy a WHERE a.site=m.site AND a.enabled=1) sharing,
            ("""+PublisherSites.ACTIVE+") active FROM members m JOIN site_policy sp USING(site) LEFT JOIN partners pk USING(site) WHERE m.site=?",site);
        permit(p!=null);
        if(!sandbox&&cleanup(path,data))return true;
        boolean configured="CONFIG".equals(p.get("registration"));
        boolean checked=configured||p.get("checked_at")!=null&&p.get("kind").equals(p.get("partnerKind"));
        boolean media="PUBLISHER".equals(p.get("kind"));
        String channel=str(p,"channel");
        if(!"1".equals(str(p,"active"))){
            if(!modern&&path.equals("ad-requests"))return false;
            permit(false);
        }
        if(path.equals("check")||path.equals("health"))return true;
        boolean pending=path.equals("ad-events")||Set.of("attributions","checkouts","orders","arrivals").contains(path);
        permit(!channel.equals("PAUSED"));
        if(!pending)permit(modern?!channel.equals("COMPAT"):!channel.equals("V3_ONLY"));
        if(sandbox)permit(Set.of("ad-requests","ad-events").contains(path));
        switch(path){
            case "ad-events","ad-requests" -> {
                permit(media&&num(p,"serving")==1);
                if(!sandbox&&!checked){
                    if(!modern&&path.equals("ad-requests"))return false;
                    permit(false);
                }
                if(path.equals("ad-requests")){
                    if(!str(data,"interest").isBlank()){
                        if(num(p,"local_interest")==0)data.remove("interest");
                        else check(Delivery.categories.contains(str(data,"interest")),"请使用标准兴趣分类");
                    }
                    if(!str(data,"subject").isBlank()||data.containsKey("ticket")){
                        if(num(p,"sharing")==0&&!modern&&configured){
                            data.remove("ticket");data.remove("subject");data.remove("visitor");
                        }else permit(num(p,"sharing")==1);
                    }
                }
            }
            case "products","catalog","campaigns","list","offline" -> {
                if(media)throw new ApiError(404,"接口或方法不存在");
                permit(num(p,Set.of("list","campaigns").contains(path)?"advertising":"catalog")==1);
                permit(checked);
            }
            case "category-mappings" -> permit((media?num(p,"serving"):num(p,"catalog"))==1&&checked);
            case "privacy","identity","behaviors","consents","signal-proof" -> {
                permit(checked);
                if(Set.of("measure","unmeasure").contains(str(data,"action")))permit(!media&&num(p,"attribution")==1);
                else permit(num(p,"sharing")==1);
                if(path.equals("behaviors")||path.equals("signal-proof"))permit(!media);
            }
            case "arrivals","orders","attributions","checkouts","measurement" -> {
                permit(!media&&checked&&num(p,"attribution")==1);
                if(path.equals("checkouts")||path.equals("attributions"))permit(p.get("product_path")!=null);
            }
            default -> throw new ApiError(404,"未登记的站点动作");
        }
        return true;
    }
    // Link-only merchants have no site credentials or integration row.
    static void requirePlanAccess(Dao d,String site)throws Exception{
        permit(d.one("""
            SELECT 1 FROM members m LEFT JOIN site_policy sp ON m.site=sp.site
            LEFT JOIN partners p ON p.site=m.site
            WHERE m.site=? AND m.kind='ADVERTISER' AND m.status='ACTIVE'
              AND (EXISTS(SELECT 1 FROM merchants k WHERE k.site=m.site)
                OR (sp.channel<>'PAUSED' AND sp.advertising=1 AND
                    (sp.registration='CONFIG' OR p.checked_at IS NOT NULL)))
            """,site)!=null);
    }
    static Object change(Dao d,long uid,Map<String,Object> data)throws Exception{
        String site=field(data,"site",12), mode=field(data,"channel",12);
        check(Set.of("DUAL","V3_ONLY","COMPAT","PAUSED").contains(mode),"未知接入模式");
        var row=d.one("SELECT sp.*,m.kind FROM site_policy sp JOIN members m USING(site) WHERE sp.site=? FOR UPDATE",site);
        check(row!=null,"该站点未登记");
        long rev=num(data,"revision");
        if(num(row,"revision")!=rev)throw new ApiError(409,"策略已变化，请刷新后重试");
        boolean media="PUBLISHER".equals(row.get("kind"));
        for(String col:List.of("catalog","advertising","serving","local_interest","attribution")){
            if(!data.containsKey(col))continue;
            check(data.get(col) instanceof Boolean,"能力开关须为布尔值");
            boolean on=Boolean.TRUE.equals(data.get(col));
            check(!on||media==Set.of("serving","local_interest").contains(col),"能力与站点角色不符");
            row.put(col,on?1:0);
        }
        d.update("""
            UPDATE site_policy SET channel=?,catalog=?,advertising=?,serving=?,local_interest=?,attribution=?,
            revision=revision+1,updated=NOW(3) WHERE site=?
            """,mode,row.get("catalog"),row.get("advertising"),row.get("serving"),row.get("local_interest"),row.get("attribution"),site);
        if(mode.equals("PAUSED")||num(row,"attribution")==0&&!media){
            d.update("DELETE FROM commerce_access WHERE site=?",site);
            d.update("UPDATE effect_permissions SET phase=\'CLOSED\',receipt=NULL,challenge=NULL WHERE site=? AND phase<>\'CLOSED\'",site);
        }
        if(mode.equals("PAUSED"))Grants.disable(d,site);
        else if(data.containsKey("sharing")){
            check(data.get("sharing") instanceof Boolean,"请确认跨站权限");
            if(Boolean.TRUE.equals(data.get("sharing"))){
                permit("CONFIG".equals(row.get("registration"))||d.one("SELECT 1 FROM partners p JOIN site_policy sp ON sp.site=p.site WHERE p.site=? AND (p.checked_at IS NOT NULL OR "+WebPlacement.VERIFIED+") FOR UPDATE",site)!=null);
                d.update("INSERT INTO partner_privacy(site,enabled) VALUES(?,1) ON DUPLICATE KEY UPDATE enabled=1",site);
            }else Grants.disable(d,site);
        }
        d.update("INSERT INTO policy_history(site,revision,channel,operator_id) VALUES(?,?,?,?)",site,rev+1,mode,uid);
        return obj("ok",true,"revision",rev+1);
    }
}
