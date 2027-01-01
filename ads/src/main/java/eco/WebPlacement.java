package eco;

import java.util.*;
import static eco.Util.*;
import static eco.ApiError.*;

/** Both registration paths resolve the same isolated, origin-bound web placement. */
final class WebPlacement {
    private final Dao d;
    private final String site,slot,source;
    private final String registered;
    final String layout;

    static final String BUILTIN="(sp.registration='CONFIG' AND m.site IN ('news','reels') AND m.kind='PUBLISHER')";
    static final String VERIFIED="(sp.registration='PARTNER' AND p.kind='PUBLISHER' AND EXISTS(SELECT 1 FROM claimed_origins co WHERE co.site=p.site AND BINARY co.origin=p.origin))";
    static final String READY="("+BUILTIN+" OR "+VERIFIED+")";
    static String address(Dao d,String site,Object external)throws Exception{
        String host=external==null?new SiteAddressDao(d).origins.get(site):external.toString();
        if(external==null&&Db.origin.equals(host)&&MallTicket.sibling(host,host))return host;
        return PublisherSites.origin(host);
    }
    static List<Map<String,Object>> sites(Dao d)throws Exception{
        return d.list("""
            SELECT m.site,m.name,p.origin FROM members m JOIN site_policy sp ON sp.site=m.site
            LEFT JOIN partners p ON p.site=m.site AND sp.registration='PARTNER'
            WHERE m.kind='PUBLISHER' AND sp.serving=1 AND sp.channel IN ('DUAL','V3_ONLY') AND
            """+READY+" AND "+PublisherSites.ACTIVE);
    }
    static boolean originAllowed(Dao d,String origin)throws Exception{
        if(d.one("""
            SELECT 1 FROM partners p JOIN members m ON m.site=p.site JOIN site_policy sp ON sp.site=m.site
            WHERE BINARY p.origin=? AND m.kind='PUBLISHER' AND sp.serving=1 AND sp.channel IN ('DUAL','V3_ONLY') AND
            """+VERIFIED+" AND "+PublisherSites.ACTIVE,origin)!=null)return true;
        var addresses=new SiteAddressDao(d).origins;
        for(String site:List.of("news","reels"))
            if(origin.equals(addresses.get(site))&&d.one("SELECT 1 FROM members m JOIN site_policy sp ON sp.site=m.site WHERE m.site=? AND sp.serving=1 AND sp.channel IN ('DUAL','V3_ONLY') AND "+BUILTIN+" AND "+PublisherSites.ACTIVE,site)!=null)return true;
        return false;
    }
    private String resolve()throws Exception{
        var row=d.one("""
            SELECT p.origin FROM members m JOIN site_policy sp ON sp.site=m.site
            LEFT JOIN partners p ON p.site=m.site AND sp.registration='PARTNER'
            WHERE BINARY m.site=? AND m.kind='PUBLISHER' AND
            """+READY+" AND "+PublisherSites.ACTIVE,site);
        permit(row!=null);
        return address(d,site,row.get("origin"));
    }
    WebPlacement(Dao d,String site,String slot,String source)throws Exception{
        this.d=d;this.site=site;this.slot=slot;this.source=source;
        var row=d.one("""
            SELECT COALESCE(s.layout,m.creative_format) layout
            FROM members m JOIN slots s ON s.site=m.site JOIN site_policy sp ON sp.site=m.site
            WHERE BINARY m.site=? AND BINARY s.code=? AND s.enabled=1 AND sp.serving=1 AND sp.channel IN ('DUAL','V3_ONLY')
            """,site,slot);
        permit(row!=null);
        registered=resolve();
        // An approved publisher must be independent of the ad frame's security origin.
        permit(!registered.equals(Db.origin));
        layout="VERTICAL".equals(row.get("layout"))?"vertical":"standard";
    }
    String origin(){return registered;}

    /** Serialize the sliding window for this source, including concurrent tabs and multiple slots. */
    private void lock()throws Exception{
        d.begin();
        d.update("""
            INSERT INTO web_sources(source_hash) VALUES(?)
            ON DUPLICATE KEY UPDATE touched=NOW(3)
            """,source);
        // A pause or a policy change takes effect on already-issued tickets too.
        permit(d.one("""
            SELECT 1 FROM site_policy sp JOIN slots s ON s.site=sp.site
            WHERE sp.site=? AND s.code=? AND s.enabled=1
              AND sp.serving=1 AND sp.channel IN ('DUAL','V3_ONLY') FOR SHARE
            """,site,slot)!=null);
        permit(registered.equals(resolve()));
    }

    Object issue(String topic)throws Exception{
        check(topic.isEmpty()||Delivery.categories.contains(topic),"只支持标准页面分类");
        lock();
        var rate=d.one("""
            SELECT COUNT(*) total,COUNT(IF(slot=?,1,NULL)) sameSlot
              FROM web_sessions WHERE source_hash=? AND created>NOW(3)-INTERVAL 60 SECOND
            """,slot,source);
        if(num(rate,"total")>=36||num(rate,"sameSlot")>=12)throw new ApiError(429,"广告请求过于频繁");
        String pass=token();
        d.update("""
            INSERT INTO web_sessions(pass_hash,site,slot,source_hash,origin_hash,topic,expires)
            VALUES(?,?,?,?,?,?,NOW(3)+INTERVAL 60 SECOND)
            """,digest(pass),site,slot,source,digest(registered),topic);
        d.commit();
        String bridge=WebAuto.bridge(d,site,registered);
        var result=obj("pass",pass,"layout",layout);
        if(!bridge.isEmpty())result.put("bridge",bridge);
        return result;
    }

    Object fill(String pass,String receipt,String cookie)throws Exception{
        lock();
        String hash=digest(pass);
        var session=d.one("""
            SELECT topic,used_at FROM web_sessions WHERE pass_hash=? AND site=? AND slot=? AND source_hash=?
                AND origin_hash=? AND expires>NOW(3) FOR UPDATE
            """,hash,site,slot,source,digest(registered));
        permit(session!=null);
        if(session.get("used_at")!=null)throw new ApiError(409,"此广告位已请求过内容");
        String matched=WebAuto.frameMatch(d,site,slot,registered,hash,cookie);
        if(matched==null)matched=WebChoice.match(d,site,registered,receipt);
        if(matched==null&&!cookie.equals(receipt))matched=WebChoice.match(d,site,registered,cookie);
        var selected=Delivery.web(d,site,slot,str(session,"topic"),source,matched);
        if(selected==null){
            d.update("UPDATE web_sessions SET used_at=NOW(3) WHERE pass_hash=?",hash);
            d.commit();
            return null;
        }
        var ad=(Map<?,?>)selected;
        String event=token();
        // The bearer returned to this frame cannot be presented to the normal keyed settlement API.
        permit(d.update("""
            UPDATE web_sessions w JOIN requests r ON r.id=? AND r.site=w.site AND r.slot=w.slot
            SET w.used_at=NOW(3),w.event_hash=?,w.request_id=r.id,w.campaign=r.campaign,
                w.expires=r.created+INTERVAL 15 MINUTE
            WHERE w.pass_hash=? AND w.used_at IS NULL AND r.campaign IS NOT NULL
            """,ad.get("requestId"),digest(event),hash)==1);
        d.commit();
        return obj("title",ad.get("title"),"image",ad.get("image"),"brand",ad.get("brand"),
            "url",ad.get("url"),"reason",ad.get("reason"),"event",event,"authorized",matched!=null);
    }

    private String risk(long id,String type)throws Exception{
        if(type.equals("DISPLAY"))return null;
        if(type.equals("CLICK")){
            var display=d.one("""
                SELECT TIMESTAMPDIFF(MICROSECOND,created,NOW(3)) elapsed
                FROM events WHERE request_id=? AND kind='DISPLAY'
                """,id);
            if(display!=null&&num(display,"elapsed")<350000)return "网页广告展示后不足 350 毫秒即点击";
        }
        var count=d.one("""
            SELECT COUNT(*) n,COUNT(IF(w.slot=?,1,NULL)) sameSlot
            FROM web_sessions w JOIN events e ON e.request_id=w.request_id
            WHERE w.source_hash=? AND e.kind=? AND e.created>=NOW(3)-INTERVAL 60 SECOND
              AND w.request_id<>?
            """,slot,source,type,id);
        if(type.equals("CLICK")&&num(count,"n")>=2)return "同一来源 60 秒内多次点击网页广告";
        if(type.equals("VIEWABLE")&&(num(count,"sameSlot")>=5||num(count,"n")>=16))
            return "同一来源 60 秒内反复触发网页可见曝光";
        return null;
    }

    Object event(String event,String type)throws Exception{
        check(Set.of("DISPLAY","VIEWABLE","CLICK").contains(type),"事件类型无效");
        lock();
        var row=d.one("""
            SELECT w.request_id,r.token_hash FROM web_sessions w
            JOIN requests r ON r.id=w.request_id AND r.campaign=w.campaign AND r.site=w.site AND r.slot=w.slot
            WHERE w.event_hash=? AND w.site=? AND w.slot=? AND w.source_hash=?
              AND w.origin_hash=? AND w.expires>NOW(3) FOR UPDATE
            """,digest(event),site,slot,source,digest(registered));
        permit(row!=null);
        long id=num(row,"request_id");
        var fields=obj("type",type,"requestId",id,"slot",slot,"eventId",digest(event+"|"+type));
        new SettlementService(d,site,fields).recordWeb(str(row,"token_hash"),risk(id,type));
        d.commit();
        // Do not disclose review signals, pricing, duplicate status, balances or ledger IDs to the host.
        return obj("accepted",true);
    }
}
