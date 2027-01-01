package eco;

import java.util.*;
import static eco.Util.*;
import static eco.ApiError.*;

/** One explicit product, one exact publisher origin. Never accept a publisher-supplied product or identity. */
final class WebChoice {
    private WebChoice(){}
    static boolean enabled(Dao d,String site)throws Exception{
        return MallTicket.sibling(Db.origin,Db.origin) && d.one("""
            SELECT 1 FROM partner_privacy a JOIN partner_privacy b ON b.site='mall'
              JOIN site_policy t ON t.site=a.site JOIN site_policy s ON s.site=b.site
              JOIN members m ON m.site=b.site
            WHERE a.site=? AND a.enabled=1 AND b.enabled=1 AND t.serving=1 AND t.channel IN ('DUAL','V3_ONLY')
              AND s.registration='CONFIG' AND s.channel<>'PAUSED' AND m.status='ACTIVE'
              AND NOT EXISTS(SELECT 1 FROM integrity_limits WHERE site='mall' AND capability='SIGNALS' AND stopped IS NOT NULL)
            """,site)!=null;
    }
    static String shopOrigin(Dao d,String site,String host)throws Exception{
        if(!host.startsWith("https://")||!enabled(d,site))return "";
        String url=new SiteAddressDao(d).mallOrigin();
        if(!url.startsWith("https://")||url.equals(Db.origin)||url.equals(host))return "";
        return PublisherSites.origin(url);
    }
    private static String hex(Map<String,Object> data,String name){
        String x=field(data,name,64);
        permit(x.matches("[a-f0-9]{64}"));return x;
    }
    static Object shop(Dao d,Map<String,Object> data)throws Exception{
        String action=field(data,"action",16);
        if(action.equals("preflight")||action.equals("bind"))return WebAuto.bind(d,data);
        String owner=digest(hex(data,"owner"));
        if(action.equals("reset")){
            d.begin();
            d.update("DELETE FROM web_auto WHERE owner_hash=?",owner);
            d.update("DELETE FROM web_choices WHERE owner_hash=?",owner);
            d.commit();
            return obj("ok",true);
        }
        String site=str(data,"site");
        if(action.equals("remove")){
            d.begin();
            d.update("DELETE FROM web_auto WHERE owner_hash=? AND site=?",owner,field(data,"site",12));
            d.update("DELETE FROM web_choices WHERE owner_hash=? AND site=?",owner,site);
            boolean remaining=d.one("SELECT 1 FROM web_auto WHERE owner_hash=? AND expires>NOW(3) LIMIT 1",owner)!=null;
            d.commit();
            return obj("ok",true,"automaticRemaining",remaining);
        }
        permit(Set.of("options","grant","auto","view").contains(action));
        String shop=WebAuto.shop(d);
        permit(shop.equals(str(data,"shop")));
        if(action.equals("auto"))return WebAuto.authorize(d,owner,shop,data);
        if(action.equals("view"))return WebAuto.view(d,owner,shop,data);
        var options=new ArrayList<Map<String,Object>>();
        var active=d.list("""
            SELECT w.site,m.name,w.product_id productId,w.expires FROM web_choices w JOIN members m ON w.site=m.site
             WHERE w.owner_hash=? AND w.key_hash IS NOT NULL AND w.expires>NOW(3)
            """,owner);
        for(var row:WebPlacement.sites(d)){
            String target=str(row,"site");
            if(!site.isBlank()&&!target.equals(site))continue;
            String host=WebPlacement.address(d,target,row.get("origin"));
            if(action.equals("options")&&WebAuto.sameSite(target,shop,host)){
                if(enabled(d,target))options.add(obj("site",target,"name",row.get("name"),"origin",host,"sameSite",true));
                continue;
            }
            if(host.equals(Db.origin)||!shop.equals(shopOrigin(d,target,host)))continue;
            if(action.equals("options")){
                options.add(obj("site",target,"name",row.get("name"),"origin",host,"sameSite",false));continue;
            }
            permit(host.equals(str(data,"host")));
            String code=token();
            // An abandoned approval has no usable key and is removed within one minute.
            d.update("""
                REPLACE INTO web_choices(owner_hash,site,origin_hash,shop_hash,product_id,category,code_hash,challenge_hash,created,expires)
                VALUES(?,?,?,?,?,?,?,?,NOW(3),NOW(3)+INTERVAL 60 SECOND)
                """,owner,site,digest(host),digest(shop),num(data,"productId"),field(data,"category",80),digest(code),digest(hex(data,"challenge")));
            return obj("code",code);
        }
        permit(action.equals("options"));
        var automatic=d.list("""
            SELECT w.site,m.name,w.product_id productId,w.category,w.views,w.updated_at updatedAt,w.expires,
                   w.origin_hash,w.shop_hash
            FROM web_auto w JOIN members m ON m.site=w.site WHERE w.owner_hash=? AND w.expires>NOW(3)
            ORDER BY w.site
            """,owner);
        for(var grant:automatic){
            Object originHash=grant.remove("origin_hash"),shopHash=grant.remove("shop_hash");
            grant.put("valid",digest(shop).equals(shopHash)&&options.stream().anyMatch(t->
                t.get("site").equals(grant.get("site"))&&digest(str(t,"origin")).equals(originHash)));
        }
        return obj("targets",options,"active",active,"automatic",automatic,"ads",Db.origin);
    }
    static String redeem(Dao d,String site,String host,String code,String challenge)throws Exception{
        String shop=shopOrigin(d,site,host);
        permit(!shop.isEmpty());
        String receipt=token();
        permit(d.update("""
            UPDATE web_choices SET key_hash=?,code_hash=NULL,challenge_hash=NULL,expires=NOW(3)+INTERVAL 24 HOUR
             WHERE site=? AND origin_hash=? AND shop_hash=? AND code_hash=? AND challenge_hash=?
               AND key_hash IS NULL AND expires>NOW(3)
            """,digest(receipt),site,digest(host),digest(shop),digest(code),digest(challenge))==1);
        return receipt;
    }
    static String match(Dao d,String site,String host,String key)throws Exception{
        if(key.isBlank())return null;
        String shop=shopOrigin(d,site,host);
        if(shop.isEmpty())return null;
        String hash=digest(key);
        var row=d.one("""
            SELECT 1 FROM web_choices w WHERE w.site=? AND w.origin_hash=? AND w.shop_hash=?
             AND w.key_hash=? AND w.expires>NOW(3)
             AND NOT EXISTS(SELECT 1 FROM catalog_items c WHERE c.site='mall' AND c.product_id=w.product_id
                    AND (c.available=0 OR c.category<>w.category))
             AND NOT EXISTS(SELECT 1 FROM signal_catalog c WHERE c.site='mall' AND c.product_id=w.product_id
                    AND (c.available=0 OR c.category<>w.category)) FOR SHARE
            """,site,digest(host),digest(shop),hash);
        return row==null?null:hash;
    }
}
