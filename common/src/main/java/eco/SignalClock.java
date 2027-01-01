package eco;

import java.util.Map;
import static eco.Util.*;
import static eco.ApiError.*;

/** Allocate one server clock value and random receipt per action, even when HTTP is retried. */
final class SignalClock {
    private static String event(Map<String,Object> m){return digest(field(m,"eventId",100));}
    static void enrich(Dao d,long uid,Map<String,Object> m)throws Exception{
        String id=event(m),type=field(m,"type",12);
        check(java.util.Set.of("VIEW","FAVORITE","ADD_CART").contains(type),"未知商品行为");
        String fingerprint=digest(uid+"|"+num(m,"productId")+"|"+type);
        var product=d.one("SELECT category,CAST(UNIX_TIMESTAMP(updated_at)*1000 AS UNSIGNED) revision FROM products WHERE id=? AND status='ON_SALE'",num(m,"productId"));
        check(product!=null,"商品不可用");
        m.put("category",product.get("category"));
        m.put("catalogRevision",num(product,"revision"));
        d.update("DELETE FROM signal_clock WHERE recorded<NOW(3)-INTERVAL 14 DAY LIMIT 50");
        d.update("INSERT IGNORE INTO signal_clock(event_ref,action_hash,receipt,occurred) VALUES(?,?,?,?)",id,fingerprint,token(),System.currentTimeMillis());
        var row=d.one("SELECT * FROM signal_clock WHERE event_ref=?",id);
        if(!fingerprint.equals(row.get("action_hash")))throw new ApiError(409,"商品行为编号已使用");
        m.put("occurred",row.get("occurred"));
        m.put("receipt",row.get("receipt"));
    }

    /** Corroborate only when an independent local business operation exists. An outage never upgrades a claim. */
    static void prove(Dao d,long uid,Map<String,Object> m,byte[] response){
        try{
            var result=Json.parse(response);
            if(!"DECLARED".equals(result.get("phase"))||Boolean.TRUE.equals(result.get("duplicate")))return;
            var query=switch(str(m,"type")){
                case "VIEW" -> "SELECT 1 FROM local_history WHERE uid=? AND item=? AND ABS(TIMESTAMPDIFF(SECOND,visited,FROM_UNIXTIME(?/1000.0)))<=60";
                case "FAVORITE" -> "SELECT 1 FROM favorites WHERE user_id=? AND product_id=? AND ABS(TIMESTAMPDIFF(SECOND,created_at,FROM_UNIXTIME(?/1000.0)))<=60";
                case "ADD_CART" -> "SELECT 1 FROM cart_items WHERE user_id=? AND product_id=? AND ABS(TIMESTAMPDIFF(SECOND,updated_at,FROM_UNIXTIME(?/1000.0)))<=60";
                default -> null;
            };
            var record=d.one("SELECT receipt,occurred FROM signal_clock WHERE event_ref=?",event(m));
            if(record==null||query==null||d.one(query,uid,num(m,"productId"),record.get("occurred"))==null)return;
            HubClient.post("signal-proof",obj("eventRef",event(m),"receipt",record.get("receipt"),
                "productId",m.get("productId"),"type",m.get("type"),"occurred",record.get("occurred")));
        }catch(InterruptedException e){Thread.currentThread().interrupt();}
        catch(Exception unavailable){/* The accepted event stays self-reported and receives no verification credit. */}
    }
}
