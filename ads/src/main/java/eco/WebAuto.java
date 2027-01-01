package eco;

import java.util.*;
import static eco.ApiError.*;
import static eco.Util.*;

/** Shop opt-in for an explicit set of current publisher origins. A new site never inherits consent. */
final class WebAuto {
    private WebAuto(){}
    private static final Set<String> BUNDLED=Set.of("news","reels");
    static String shop(Dao d)throws Exception{
        return new SiteAddressDao(d).origins.get("mall");
    }
    static boolean sameSite(String site,String shop,String host){
        // A co-hosted web publisher must be distinct from the ad and shop origins.
        // Only the bundled native apps also run in the single-origin developer server.
        return MallTicket.sibling(shop,host)&&(BUNDLED.contains(site)||!host.equals(Db.origin)&&!host.equals(shop));
    }
    private static boolean target(Dao d,String site,String shop,String host)throws Exception{
        if(!sameSite(site,shop,host)||!WebChoice.enabled(d,site))return false;
        for(var row:WebPlacement.sites(d))if(site.equals(row.get("site")))
            return host.equals(WebPlacement.address(d,site,row.get("origin")));
        return false;
    }
    static Object config(Dao d,String site,String host)throws Exception{
        String shop=shop(d);
        return obj("shop",target(d,site,shop,host)?shop:"");
    }
    static String bridge(Dao d,String site,String host)throws Exception{
        String shop=shop(d);
        return target(d,site,shop,host)?shop+"/mall/recommend-ticket":"";
    }
    static Object authorize(Dao d,String owner,String shop,Map<String,Object> data)throws Exception{
        permit(data.get("targets") instanceof List<?>);
        var selected=(List<?>)data.get("targets");
        check(!selected.isEmpty()&&selected.size()<=20,"请选择 1 至 20 个站点");
        var pending=new TreeMap<String,String>();
        for(Object selectedSite:selected){
            permit(selectedSite instanceof Map<?,?>);
            var t=(Map<?,?>)selectedSite;
            permit(t.keySet().equals(Set.of("site","host"))&&t.get("site") instanceof String&&t.get("host") instanceof String);
            permit(pending.put((String)t.get("site"),(String)t.get("host"))==null);
        }
        boolean item=data.containsKey("productId");
        if(item)permit(num(data,"productId")>0&&Delivery.categories.contains(field(data,"category",80)));
        var approvals=new ArrayList<Map<String,Object>>();
        d.begin();
        for(var row:WebPlacement.sites(d)){
            String site=str(row,"site");
            if(!pending.containsKey(site))continue;
            String host=WebPlacement.address(d,site,row.get("origin"));
            permit(host.equals(pending.remove(site)));
            boolean same=sameSite(site,shop,host);
            permit(same?WebChoice.enabled(d,site):!host.equals(Db.origin)&&shop.equals(WebChoice.shopOrigin(d,site,host)));
            String code=token(),challenge=token();
            d.update("""
                REPLACE INTO web_auto(owner_hash,site,origin_hash,shop_hash,grant_hash,product_id,category,views,
                    code_hash,challenge_hash,created,updated_at,expires)
                VALUES(?,?,?,?,?,?,?,?,?,?,NOW(3),NOW(3),NOW(3)+INTERVAL 14 DAY)
                """,owner,site,digest(host),digest(shop),digest(token()),data.get("productId"),data.get("category"),
                item?1:0,same?null:digest(code),same?null:digest(challenge));
            // A manual receipt for this owner must not resurface after the new grant is withdrawn.
            d.update("DELETE FROM web_choices WHERE owner_hash=? AND site=?",owner,site);
            var approval=obj("site",site,"host",host,"sameSite",same);
            if(!same){approval.put("code",code);approval.put("challenge",challenge);}
            approvals.add(approval);
        }
        permit(pending.isEmpty());
        d.commit();
        return obj("ads",Db.origin,"approvals",approvals);
    }
    static Object view(Dao d,String owner,String shop,Map<String,Object> data)throws Exception{
        long id=num(data,"productId");
        String category=field(data,"category",80);
        permit(id>0&&Delivery.categories.contains(category));
        int updates=0;
        d.begin();
        var available=new HashMap<String,String>();
        for(var row:WebPlacement.sites(d)){
            String site=str(row,"site");
            available.put(site,WebPlacement.address(d,site,row.get("origin")));
        }
        var grants=d.list("""
            SELECT site,origin_hash FROM web_auto WHERE owner_hash=? AND shop_hash=? AND expires>NOW(3) FOR UPDATE
            """,owner,digest(shop));
        for(var row:grants){
            String site=str(row,"site"),host=available.get(site);
            if(host==null||!digest(host).equals(row.get("origin_hash"))||!WebChoice.enabled(d,site))continue;
            updates+=d.update("""
                UPDATE web_auto SET product_id=?,category=?,updated_at=NOW(3),views=views+1
                WHERE owner_hash=? AND site=? AND expires>NOW(3)
                """,id,category,owner,site);
        }
        d.commit();
        return obj("ok",true,"active",!grants.isEmpty(),"updated",updates);
    }
    // The cookie route is optional. Its one-use confirmation cannot be submitted by the publisher.
    static boolean remember(Dao d,String site,String host,String shop,String code,String challenge,String receipt)throws Exception{
        return d.update("""
            UPDATE web_auto SET cookie_hash=?,code_hash=NULL,challenge_hash=NULL
            WHERE site=? AND origin_hash=? AND shop_hash=? AND code_hash=? AND challenge_hash=?
             AND created>NOW(3)-INTERVAL 60 SECOND AND expires>NOW(3) AND cookie_hash IS NULL
            """,digest(receipt),site,digest(host),digest(shop),digest(code),digest(challenge))==1;
    }
    private static String nativeId(){
        // Existing request IDs disallow phone-like numeric sequences. Generate another
        // random token when necessary, without relaxing the wire validator.
        String id;
        do{id=token();}while(id.matches(".*[0-9]{11}.*"));
        return id;
    }
    // Only the authenticated shop can bind a publisher pass to a live opt-in. The public
    // response has exactly the same shape when consent is absent, revoked, or expired.
    static Object bind(Dao d,Map<String,Object> data)throws Exception{
        String shop=shop(d),host=field(data,"host",240);
        permit(shop.equals(str(data,"shop")));
        if("preflight".equals(data.get("action"))){
            for(var row:WebPlacement.sites(d)){
                String site=str(row,"site");
                if(sameSite(site,shop,host)&&host.equals(WebPlacement.address(d,site,row.get("origin")))&&WebChoice.enabled(d,site))
                    return obj("ok",true);
            }
            throw new ApiError(403,"站点地址未登记");
        }
        String site=field(data,"site",12),slot=field(data,"slot",32);
        permit(target(d,site,shop,host));
        permit(d.one("SELECT 1 FROM slots WHERE BINARY site=? AND BINARY code=? AND enabled=1",site,slot)!=null);
        boolean frame=data.containsKey("pass");
        permit(frame||BUNDLED.contains(site));
        String pass=frame?field(data,"pass",64):nativeId();
        permit(pass.matches("[a-f0-9]{64}"));
        String hash=digest(pass);
        d.begin();
        if(frame)permit(d.one("""
            SELECT 1 FROM web_sessions WHERE pass_hash=? AND site=? AND slot=? AND origin_hash=?
            AND used_at IS NULL AND expires>NOW(3) FOR UPDATE
            """,hash,site,slot,digest(host))!=null);
        String owner=str(data,"owner");
        if(owner.matches("[a-f0-9]{64}")){
            var grant=d.one("""
                SELECT grant_hash FROM web_auto WHERE site=? AND owner_hash=? AND origin_hash=? AND shop_hash=?
                AND expires>NOW(3) AND product_id IS NOT NULL FOR SHARE
                """,site,digest(owner),digest(host),digest(shop));
            if(grant!=null)d.update("""
                INSERT INTO web_auto_tickets(pass_hash,grant_hash,site,slot,channel,expires)
                VALUES(?,?,?,?,?,NOW(3)+INTERVAL 60 SECOND) ON DUPLICATE KEY UPDATE pass_hash=pass_hash
                """,hash,grant.get("grant_hash"),site,slot,frame?"FRAME":"NATIVE");
        }
        d.commit();
        return frame?obj("ok",true):obj("requestId",pass);
    }
    private static final String LIVE="""
        AND w.expires>NOW(3) AND w.product_id IS NOT NULL
        AND NOT EXISTS(SELECT 1 FROM catalog_items c WHERE c.site='mall' AND c.product_id=w.product_id
               AND (c.available=0 OR c.category<>w.category))
        AND NOT EXISTS(SELECT 1 FROM signal_catalog c WHERE c.site='mall' AND c.product_id=w.product_id
               AND (c.available=0 OR c.category<>w.category))
        """;
    static String nativeMatch(Dao d,String site,String slot,String requestId)throws Exception{
        if(!BUNDLED.contains(site)||!requestId.matches("[a-f0-9]{64}"))return null;
        String shop=shop(d),host=WebPlacement.address(d,site,null);
        if(!target(d,site,shop,host))return null;
        return fromTicket(d,site,slot,host,shop,digest(requestId),true);
    }
    static String frameMatch(Dao d,String site,String slot,String host,String passHash,String cookie)throws Exception{
        String shop=shop(d);
        if(sameSite(site,shop,host)&&WebChoice.enabled(d,site))
            return fromTicket(d,site,slot,host,shop,passHash,false);
        if(cookie.isEmpty()||!shop.equals(WebChoice.shopOrigin(d,site,host)))return null;
        var row=d.one("""
            SELECT w.grant_hash FROM web_auto w WHERE w.site=? AND w.origin_hash=? AND w.shop_hash=? AND w.cookie_hash=?
            """+LIVE+" FOR SHARE",site,digest(host),digest(shop),digest(cookie));
        return row==null?null:str(row,"grant_hash");
    }
    private static String fromTicket(Dao d,String site,String slot,String host,String shop,String passHash,boolean nativeMode)throws Exception{
        var row=d.one("""
            SELECT w.grant_hash FROM web_auto_tickets t JOIN web_auto w ON w.grant_hash=t.grant_hash AND w.site=t.site
            WHERE t.pass_hash=? AND t.channel=? AND t.site=? AND t.slot=? AND w.origin_hash=? AND w.shop_hash=?
            AND t.expires>NOW(3)
            """+LIVE+" FOR UPDATE",passHash,nativeMode?"NATIVE":"FRAME",site,slot,digest(host),digest(shop));
        if(row==null)return null;
        // Web passes are consumed by the enclosing WebPlacement.fill transaction; keep only a
        // short linkage to its event so the isolated frame can offer one-click withdrawal.
        if(nativeMode)d.update("DELETE FROM web_auto_tickets WHERE pass_hash=?",passHash);
        else d.update("UPDATE web_auto_tickets SET expires=NOW(3)+INTERVAL 15 MINUTE WHERE pass_hash=?",passHash);
        return str(row,"grant_hash");
    }
    static void forget(Dao d,String site,String host,String cookie,String event)throws Exception{
        if(!cookie.isEmpty())d.update("DELETE FROM web_auto WHERE site=? AND origin_hash=? AND cookie_hash=?",site,digest(host),digest(cookie));
        if(!event.isEmpty())d.update("""
            DELETE w FROM web_auto w JOIN web_auto_tickets t ON w.grant_hash=t.grant_hash
            JOIN web_sessions s ON t.pass_hash=s.pass_hash AND s.site=t.site AND s.slot=t.slot
            WHERE s.event_hash=? AND s.site=? AND w.origin_hash=? AND s.expires>NOW(3) AND t.channel='FRAME'
            """,digest(event),site,digest(host));
    }
}
