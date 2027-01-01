package eco;

import java.util.*;
import static eco.Util.*;
import static eco.ApiError.*;

final class Operations {
    static void load(Dao d,Map<String,Object> out,WorkspaceDao ws,long userId)throws Exception{
        boolean admin="ADMIN".equals(ws.role()),pub="PUBLISHER".equals(ws.role());
        String site=admin?"":str(ws.owner(),"site");
        if(!pub){
            out.put("reviews",d.list("SELECT * FROM ad_reviews WHERE ? OR advertiser=? ORDER BY id DESC LIMIT 200",admin,site));
            if(!admin)out.put("shops",d.list("""
                SELECT s.id,s.name,s.note,s.enabled,COUNT(DISTINCT o.id) offers,COUNT(c.id) plans,
                SUM(IF(c.status='APPROVED' AND c.review_until>NOW(),1,0)) running,
                COALESCE(SUM(c.spent),0)/1000000 spent FROM shop_profiles s
                LEFT JOIN offers o ON o.advertiser=s.advertiser AND o.store=s.name
                LEFT JOIN campaigns c ON c.advertiser=o.advertiser AND c.productId=o.id
                WHERE s.advertiser=? GROUP BY s.id ORDER BY s.enabled DESC,s.id DESC
                """,site));
        }
        if(admin)out.put("commerce",d.list("""
            SELECT p.site,m.name,p.origin,p.checked_at,a.granted,
            (SELECT COUNT(*) FROM catalog_items WHERE site=p.site AND available=1) products
            FROM partners p JOIN members m USING(site) LEFT JOIN commerce_access a USING(site)
            WHERE p.kind='ADVERTISER' AND m.status='ACTIVE' ORDER BY p.site
            """));
        TrafficReviews.load(d,out,ws,userId);
    }
    static void snapshot(Dao d,long uid,long id,String decision,String reason)throws Exception{
        d.update("""
            INSERT INTO ad_reviews(campaign,advertiser,reviewer,decision,reason,title,landing,previous_id,fingerprint)
            SELECT id,advertiser,?,?,?,title,landing,previous_id,
            """+Delivery.REVIEW+" FROM campaigns WHERE id=?",uid,decision,reason,id);
    }
    static Object change(Dao d,WorkspaceDao ws,long uid,String path,Map<String,Object> m)throws Exception{
        boolean admin="ADMIN".equals(ws.role());
        String site=admin?str(m,"site"):str(ws.owner(),"site");
        switch(path){
            case "incident" -> {
                site=field(m,"site",12);
                if(!admin){
                    permit("PUBLISHER".equals(ws.role()));
                    PublisherSites.writable(d,ws.owner(),uid,site);
                }
                String trace=field(m,"trace",16),phase=field(m,"phase",12),note=field(m,"memo",240);
                check(Set.of("WORKING","DONE","REOPENED").contains(phase),"请选择处理状态");
                var receipt=d.one("""
                    SELECT id FROM integration_log WHERE site=? AND trace=? AND created>=CURDATE()-INTERVAL 29 DAY
                    AND (status_code=204 OR status_code>=400) FOR UPDATE
                    """,site,trace);
                permit(receipt!=null);
                Object id=receipt.get("id");
                var last=d.one("SELECT revision,phase FROM incident_updates WHERE receipt=? ORDER BY revision DESC LIMIT 1 FOR UPDATE",id);
                long version=last==null?0:num(last,"revision");
                if(version!=num(m,"revision"))throw new ApiError(409,"处理进度已变化，请刷新回执");
                boolean done=last!=null&&"DONE".equals(last.get("phase"));
                check(done=="REOPENED".equals(phase),"已处理的异常请先重新打开");
                d.update("INSERT INTO incident_updates(receipt,site,revision,phase,memo,operator_id) VALUES(?,?,?,?,?,?)",id,site,version+1,phase,note,uid);
                return obj("ok",true,"revision",version+1);
            }
            case "commerce-access" -> {
                permit(admin&&m.get("enabled") instanceof Boolean);
                if(Boolean.TRUE.equals(m.get("enabled"))){
                    permit(d.one("""
                        SELECT 1 FROM partners p JOIN members m USING(site)
                        WHERE p.site=? AND p.kind='ADVERTISER' AND p.checked_at IS NOT NULL AND m.status='ACTIVE' FOR UPDATE
                        """,site)!=null);
                    d.update("INSERT IGNORE INTO commerce_access(site,epoch) VALUES(?,?)",site,token());
                }else d.update("DELETE FROM commerce_access WHERE site=?",site);
            }
            case "store" -> {
                permit("ADVERTISER".equals(ws.role())&&MerchantDao.merchant(d,site));
                String note=str(m,"note").strip();check(note.length()<=140,"备注最多 140 字");
                if(!m.containsKey("id")){
                    String name=field(m,"name",60);
                    check(d.update("INSERT IGNORE INTO shop_profiles(advertiser,name,note) VALUES(?,?,?)",site,name,note)==1,"同名店铺已存在");
                }else{
                    long id=num(m,"id");
                    var shop=d.one("SELECT name FROM shop_profiles WHERE id=? AND advertiser=? FOR UPDATE",id,site);
                    permit(shop!=null);
                    if(m.containsKey("enabled")){
                        check(m.get("enabled") instanceof Boolean,"请选择店铺状态");
                        boolean enabled=Boolean.TRUE.equals(m.get("enabled"));
                        d.update("UPDATE shop_profiles SET enabled=? WHERE id=?",enabled,id);
                        if(!enabled)d.update("""
                            UPDATE campaigns c JOIN offers o ON o.advertiser=c.advertiser AND o.id=c.productId
                            SET c.status='PAUSED',c.reason='店铺停用，请重新提交审核'
                            WHERE c.advertiser=? AND o.store=? AND c.status IN ('PENDING','APPROVED','PAUSED')
                            """,site,shop.get("name"));
                    }else d.update("UPDATE shop_profiles SET note=? WHERE id=?",note,id);
                }
            }
            case "recheck" -> {
                permit(admin);
                long id=num(m,"id");
                var row=d.one("SELECT * FROM campaigns WHERE id=? AND landing IS NOT NULL AND status='APPROVED' AND review_hash="+Delivery.REVIEW+" FOR UPDATE",id);
                check(row!=null,"计划状态或素材已变更，请重新送审");
                LandingPolicy.verify(d,row);
                d.update("UPDATE campaigns SET review_until=NOW()+INTERVAL 30 DAY WHERE id=?",id);
                snapshot(d,uid,id,"RECHECKED",field(m,"reason",180));
            }
            case "traffic" -> {return TrafficReviews.change(d,ws,uid,m);}
        }
        return obj("ok",true);
    }
}
