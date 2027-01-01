package eco;

import java.util.*;
import java.time.*;
import static eco.Util.*;
import static eco.ApiError.*;

final class V3 {
    // Normalise old envelopes before the common policy and business layer.
    static Object legacy(Dao d,String trace,String site,String key,String path,Map<String,Object> m)throws Exception{
        AccessDao.authenticate(d,site,key);
        if(m.containsKey("route"))check(path.equals(m.remove("route")),"路由与请求不一致");
        if(m.containsKey("environment"))permit("live".equals(m.get("environment")));
        if(!Set.of("behaviors","erase","ad-requests").contains(path)||str(m,"subject").isEmpty())m.remove("subject");
        if(path.equals("privacy")){
            m.remove("identityTicket");m.remove("expectedAccount");m.remove("value");
        }
        if(path.equals("ad-requests")&&str(m,"ticket").isEmpty()){m.remove("visitor");m.remove("ticket");}
        if(path.equals("consents")&&str(m,"scope").isEmpty())m.remove("scope");
        SiteContract.checkWire(path,m,false);
        if(!SitePolicy.allow(d,site,path,m,false,false))return null;
        if(path.equals("check")){
            m.put("environment","live");
            return handle(d,false,site,key,path,m);
        }
        if(path.equals("products"))numeric(m);
        if(path.equals("campaigns"))CommerceIntake.plan(d,site,m);
        if(path.equals("ad-requests")||path.equals("ad-events")){
            String slot=str(m,"slot");
            if(!slot.isEmpty()&&d.one("SELECT 1 FROM partner_checks WHERE site=? AND slot=?",site,slot)==null){
                if(path.equals("ad-requests"))return null;
                permit(false);
            }
        }
        return IntegrationDao.trace(d,trace,site,"live",path,m,()->new Delivery(d,site,m).process(path));
    }
    private static void numeric(Map<String,Object> m){
        check(num(m,"productId")<8000000000000000L,"该编号范围为字符串商品保留");
    }
    static Object process(Dao d,String trace,String site,String key,String path,Map<String,Object> m)throws Exception{
        boolean test=key!=null&&d.one("SELECT 1 FROM sandbox_keys WHERE site=? AND key_hash=?",site,digest(key))!=null;
        if(!test)AccessDao.authenticate(d,site,key);
        permit(site.matches("[a-z][a-z0-9_]{1,11}"));
        return IntegrationDao.trace(d,trace,site,test?"sandbox":"live",path,m,()->{
            SiteContract.checkWire(path,m,true);
            SitePolicy.allow(d,site,path,m,true,test);
            return handle(d,test,site,key,path,m);
        });
    }
    private static Object handle(Dao d,boolean test,String site,String key,String path,Map<String,Object> m)throws Exception{
        permit((test?"sandbox":"live").equals(str(m,"environment")));
        var service=new Delivery(d,site,m);
        if(!test&&path.equals("measurement"))return EffectConsent.partner(d,site,m);
        if(path.equals("check")){
            d.begin();
            // Serialize successful checks with key rotation and slot changes.
            d.one("SELECT site FROM partners WHERE site=? FOR UPDATE",site);
            if(test)permit(d.one("SELECT 1 FROM sandbox_keys WHERE site=? AND key_hash=?",site,digest(key))!=null);
            else AccessDao.authenticate(d,site,key);
            Object out=service.process(path);
            if(test)CommerceIntake.checked(d,site,true);
            if(!test){
                AccessDao.checked(d,site,key);
                if(m.containsKey("slot"))d.update("REPLACE INTO partner_checks VALUES(?,?,NOW(3))",site,m.get("slot"));
            }else if(m.containsKey("slot"))d.update("REPLACE INTO integration_checks VALUES(?,?,NOW(3))",site,m.get("slot"));
            d.commit();
            return out;
        }
        if(!test&&Set.of("list","catalog","category-mappings","offline").contains(path))return service.process(path);
        if(!test&&Set.of("products","campaigns").contains(path)&&m.containsKey("productId")){
            numeric(m);
            if(path.equals("campaigns")){
                var item=d.one("SELECT category,landing FROM catalog_items WHERE site=? AND product_id=? AND available=1",site,num(m,"productId"));
                check(item!=null,"请先同步在售商品");m.putAll(item);
            }
            return service.process(path);
        }
        if(!test&&Set.of("products","campaigns","arrivals","orders").contains(path))
            return Commerce.process(d,site,path,m);
        if(!test&&Set.of("behaviors","signal-proof").contains(path)&&m.containsKey("sku")){
            check(!m.containsKey("productId"),"不可混用商品编号");
            m.put("productId",Commerce.mapped(d,site,field(m,"sku",96),false));
        }
        if(!test&&path.equals("signal-proof"))return service.process(path);
        if(!test&&path.equals("erase")&&m.get("items") instanceof List<?> items){
            check(items.size()<=300,"最多 300 条记录");
            var ids=new ArrayList<Object>();
            for(var i:items)ids.add(i instanceof String sku?Commerce.mapped(d,site,sku,false):i);
            m.put("items",ids);
        }
        if(!test&&Set.of("consents","behaviors","identity","erase").contains(path)){
            if(path.equals("identity")){
                check(Set.of("status","start","connect","clear","revoke","revokeAll").contains(str(m,"action")),"不支持的授权操作");
                m.put("ref",field(m,"subject",64));
                return service.process("privacy");
            }
            if(path.equals("erase"))return service.process(path);
            if(m.containsKey("subject")){
                check(path.equals("behaviors")&&!m.containsKey("ticket")&&!m.containsKey("visitor"),"请选择一种授权方式");
                permit(str(m,"subject").matches("[a-f0-9]{64}"));
                Grants.requireAccess(d,site);
            }else if(path.equals("behaviors")){
                field(m,"visitor",100);
                field(m,"ticket",64);
            }
            return service.process(path);
        }
        permit(Set.of("ad-events","ad-requests").contains(path));
        boolean event=path.equals("ad-events");
        String slot=field(m,"slot",32);
        if(event){
            m.put("token",field(m,"eventToken",64));
            field(m,"eventId",100);
        }
        if(test)return sandbox(d,site,m);
        d.begin();
        // A shared lock on the publisher wallet here would deadlock two concurrent charges.
        permit(d.one("SELECT 1 FROM partner_checks WHERE site=? AND slot=? FOR SHARE",site,slot)!=null);
        permit(d.one("""
            SELECT 1 FROM partner_checks p JOIN slots s ON s.site=p.site AND s.code=p.slot JOIN members m ON m.site=p.site
            WHERE p.site=? AND p.slot=? AND s.enabled=1 AND
            """+PublisherSites.ACTIVE,site,slot)!=null);
        if(event)permit(d.one("SELECT 1 FROM requests WHERE site=? AND slot=? AND token_hash=?",site,slot,digest(str(m,"token")))!=null);
        else{
            for(String k:m.keySet())check(Set.of("slot","environment","context","ticket","visitor","requestId","subject").contains(k),"不支持的请求字段");
            if(m.get("context") instanceof Map<?,?> ctx)check(ctx.size()==1&&ctx.containsKey("category"),"只可提交分类");
            check(m.get("context")==null||m.get("context") instanceof Map<?,?>,"请提交分类对象");
            if(m.containsKey("subject")){
                check(!m.containsKey("ticket")&&!m.containsKey("visitor"),"请选择一种授权方式");
                permit(str(m,"subject").matches("[a-f0-9]{64}"));
            }
            if(m.containsKey("ticket")||m.containsKey("subject"))Grants.requireAccess(d,site);
        }
        String ref=digest(path+field(m,event?"eventId":"requestId",100)),fingerprint=digest(Json.M.writeValueAsString(new TreeMap<>(m)));
        d.update("DELETE FROM v3_requests WHERE expires<NOW() LIMIT 30");
        d.update("INSERT INTO v3_requests VALUES(?,?,?,NULL,NOW()+INTERVAL 15 MINUTE) ON DUPLICATE KEY UPDATE ref=ref",site,ref,fingerprint);
        var prev=d.one("SELECT * FROM v3_requests WHERE site=? AND ref=? FOR UPDATE",site,ref);
        if(!fingerprint.equals(prev.get("fingerprint")))throw new ApiError(409,"请求编号已用于其他参数");
        if(prev.get("response")!=null){
            String saved=str(prev,"response");
            if((m.containsKey("ticket")||m.containsKey("subject"))&&!event)throw new ApiError(409,"请申请新的临时凭证");
            if(event){
                var result=Json.parse(saved.getBytes(java.nio.charset.StandardCharsets.UTF_8));
                return obj("accepted",true,"duplicate",true,"charged",false,"held",Boolean.TRUE.equals(result.get("held")));
            }
            if(saved.equals("-"))return null;
            var copy=Json.parse(saved.getBytes(java.nio.charset.StandardCharsets.UTF_8));
            // An idempotent retry must not restore a tracking link revoked after the first response.
            boolean tracked=str(copy,"clickUrl").contains("?ad_click_id=");
            return d.one("""
                SELECT 1 FROM requests r JOIN campaigns c ON c.id=r.campaign
                JOIN members m ON m.site=c.advertiser AND m.status='ACTIVE'
                LEFT JOIN site_policy sp ON sp.site=c.advertiser
                WHERE r.id=? AND c.status='APPROVED' AND (sp.site IS NULL OR sp.channel<>'PAUSED')
                  AND (c.review_until IS NULL OR c.review_until>NOW()) AND r.created>NOW()-INTERVAL 15 MINUTE
                  AND (?=0 OR (sp.attribution=1 AND (
                    m.product_path IS NOT NULL OR (sp.channel IN ('DUAL','V3_ONLY') AND EXISTS(
                      SELECT 1 FROM commerce_access a WHERE a.site=c.advertiser AND a.epoch=r.commerce_epoch
                    ))
                  )))
                """,copy.get("requestId"),tracked?1:0)==null?null:copy;
        }
        Object raw=service.process(path),out=null;
        if(raw instanceof Map<?,?> ad){
            out=event?obj("accepted",true,"duplicate",Boolean.TRUE.equals(ad.get("duplicate")),"held",Boolean.TRUE.equals(ad.get("held")),"charged",Boolean.TRUE.equals(ad.get("charged"))):
                obj("requestId",ad.get("requestId"),"creative",obj("title",ad.get("title"),"image",ad.get("image")),
                "advertiser",ad.get("brand"),"reason",ad.get("reason"),"clickUrl",ad.get("url"),
                "eventToken",ad.get("token"),"expiresAt",Instant.now().plusSeconds(900).toString());
        }
        d.update("UPDATE v3_requests SET response=? WHERE site=? AND ref=?",out==null?"-":Json.M.writeValueAsString(out),site,ref);
        d.commit();return out;
    }
    static Object sandbox(Dao d,String site,Map<String,Object> m)throws Exception{
        String slot=field(m,"slot",32);
        new Delivery(d,site,m).process("check");
        String channel=m.containsKey("environment")?"sandbox":"embed";
        d.begin();
        if(m.containsKey("type")){
            String field=switch(str(m,"type")){
                case "DISPLAY"->"displayed";case "VIEWABLE"->"viewed";case "CLICK"->"clicked";
                default->throw new ApiError(400,"无效事件");
            };
            String token=digest(field(m,"eventToken",64));
            permit(d.one("SELECT 1 FROM sandbox_receipts WHERE receipt=? AND site=? AND slot=? AND created>NOW()-INTERVAL 5 MINUTE FOR UPDATE",token,site,slot)!=null);
            IntegrityGuard.event(d,site,channel,m,token,slot);
            if(!field.equals("displayed"))check(d.one("SELECT 1 FROM sandbox_receipts WHERE receipt=? AND displayed=1",token)!=null,"请先上报展示");
            if(field.equals("viewed"))check(d.one("""
                SELECT 1 FROM event_receipts WHERE site=? AND channel=? AND fingerprint=?
                AND created<=NOW(3)-INTERVAL 1 SECOND
                """,site,channel,digest(token+"|"+slot+"|DISPLAY|"))!=null,"从确认展示起可见时长不足一秒");
            int n=d.update("UPDATE sandbox_receipts SET "+field+"=1 WHERE receipt=? AND "+field+"=0",token);
            d.commit();
            return obj("accepted",true,"duplicate",n==0,"charged",false);
        }
        String ref=digest(channel+"|ad-requests|"+field(m,"requestId",100));
        String fp=digest(Json.M.writeValueAsString(new TreeMap<>(m)));
        d.update("DELETE FROM v3_requests WHERE expires<NOW() LIMIT 30");
        d.update("INSERT INTO v3_requests VALUES(?,?,?,NULL,NOW()+INTERVAL 5 MINUTE) ON DUPLICATE KEY UPDATE ref=ref",site,ref,fp);
        var prev=d.one("SELECT * FROM v3_requests WHERE site=? AND ref=? FOR UPDATE",site,ref);
        if(!equal(str(prev,"fingerprint"),fp))throw new ApiError(409,"请求编号已用于其他参数");
        if(prev.get("response")!=null){
            var copy=Json.parse(str(prev,"response").getBytes(java.nio.charset.StandardCharsets.UTF_8));
            d.commit();
            return copy;
        }
        if(num(d.one("SELECT COUNT(*) n FROM sandbox_receipts WHERE site=? AND created>NOW()-INTERVAL 1 MINUTE",site),"n")>=120)throw new ApiError(429,"测试请求过多");
        String token=token();
        d.update("DELETE FROM sandbox_receipts WHERE created<NOW()-INTERVAL 1 DAY LIMIT 50");
        d.update("INSERT INTO sandbox_receipts(receipt,site,slot) VALUES(?,?,?)",digest(token),site,slot);
        var out=obj("requestId",field(m,"requestId",100),"creative",obj("title","把好声音带在身边","image",Db.origin+"/ads/sandbox.svg"),
          "advertiser","聚量演示","reason","沙箱 · 不产生收益","eventToken",token,"expiresAt",Instant.now().plusSeconds(300).toString());
        d.update("UPDATE v3_requests SET response=? WHERE site=? AND ref=?",Json.M.writeValueAsString(out),site,ref);
        d.commit();
        return out;
    }
}
