package eco;

import java.util.*;
import static eco.Util.*;
import static eco.ApiError.*;

/** One explicit source-to-medium grant, never an implicit, transitive global identity. */
final class Grants {
    private final Dao db;
    private final String site;
    private final String ref;
    Grants(Dao db,String site,String ref){this.db=db;this.site=site;this.ref=ref;}

    Object change(Map<String,Object> data)throws Exception{
        permit(ref.matches("[a-f0-9]{64}"));
        boolean source=db.one("SELECT 1 FROM members WHERE site=? AND kind='ADVERTISER'",site)!=null;
        String action=str(data,"action"),code="";
        db.begin();
        switch(action){
            case "issue" -> {
                String target=str(data,"target");
                permit(source&&db.one("SELECT 1 FROM members m WHERE m.site=? AND m.kind='PUBLISHER' AND "+PublisherSites.ACTIVE,target)!=null);
                db.update("UPDATE pair_grants SET phase='REVOKED',code_hash=NULL WHERE source_site=? AND source_ref=? AND target=? AND phase IN ('WAIT','CLAIMED')",site,ref,target);
                code=token().substring(0,12).toUpperCase(Locale.ROOT);
                db.update("INSERT INTO pair_grants(source_site,source_ref,target,code_hash,phase,expires) VALUES(?,?,?,?,'WAIT',NOW()+INTERVAL 5 MINUTE)",site,ref,target,digest(code));
            }
            case "claim" -> {
                permit(!source);
                String raw=field(data,"code",12).toUpperCase(Locale.ROOT);
                permit(db.update("UPDATE pair_grants SET target_ref=?,code_hash=NULL,phase='CLAIMED' WHERE target=? AND code_hash=? AND phase='WAIT' AND expires>NOW()",ref,site,digest(raw))==1);
            }
            case "confirm" -> {
                permit(source);
                long id=num(data,"id");
                var row=db.one("SELECT target,target_ref FROM pair_grants WHERE id=? AND source_site=? AND source_ref=? AND phase='CLAIMED' AND expires>NOW() FOR UPDATE",id,site,ref);
                permit(row!=null);
                var existing=db.one("SELECT id FROM pair_grants WHERE target=? AND (target_ref=? OR (source_site=? AND source_ref=?)) AND phase='ACTIVE' AND expires>NOW() FOR UPDATE",row.get("target"),row.get("target_ref"),site,ref);
                check(existing==null,"请先解除原关联");
                db.update("UPDATE pair_grants SET phase='ACTIVE',expires=NOW(3)+INTERVAL 30 DAY WHERE id=?",id);
            }
            case "revoke" -> {
                long id=num(data,"id");
                permit(db.update("""
                    UPDATE pair_grants SET phase='REVOKED',code_hash=NULL,target_ref=NULL
                    WHERE id=? AND ((source_site=? AND source_ref=?) OR (target=? AND target_ref=?)) AND phase<>'REVOKED'
                    """,id,site,ref,site,ref)==1);
                db.update("DELETE FROM behaviors WHERE uid=?",id);
            }
            case "status" -> {}
            default -> throw new ApiError(400,"未知授权操作");
        }
        var rows=db.list("""
            SELECT id,source_site sourceSite,target,phase,expires FROM pair_grants
            WHERE ((source_site=? AND source_ref=?) OR (target=? AND target_ref=?))
            AND phase<>'REVOKED' AND expires>NOW() ORDER BY id DESC
            """,site,ref,site,ref);
        db.commit();
        return obj("items",rows,"code",code,"linked",rows.stream().anyMatch(x->"ACTIVE".equals(x.get("phase"))));
    }

    long current()throws Exception{
        if(ref.isBlank())return 0;
        var pair=db.one("SELECT g.id FROM pair_grants g JOIN members m ON m.site=g.source_site AND m.status='ACTIVE' WHERE target=? AND target_ref=? AND phase='ACTIVE' AND expires>NOW() ORDER BY g.id DESC LIMIT 1",site,ref);
        return pair==null?0:num(pair,"id");
    }

    private List<Map<String,Object>> locked(long time)throws Exception{
        permit(ref.matches("[a-f0-9]{64}"));
        return db.list("""
            SELECT id FROM pair_grants WHERE source_site=? AND source_ref=? AND phase='ACTIVE'
            AND expires>NOW() AND expires-INTERVAL 30 DAY<=FROM_UNIXTIME(?/1000.0) ORDER BY id FOR UPDATE
            """,site,ref,time);
    }
    Object erase(Map<String,Object> data)throws Exception{
        long time=data.containsKey("through")?num(data,"through"):System.currentTimeMillis();
        check(time>0&&time<=System.currentTimeMillis(),"无效删除时间");
        if(!(data.getOrDefault("items",List.of(str(data,"item"))) instanceof List<?> items)||items.isEmpty()||items.size()>300)
            throw new ApiError(400,"请选择 1 至 300 条记录");
        db.begin();
        for(var g:locked(time)){
            long id=num(g,"id");
            for(var value:items){
                long item=Long.parseLong(value.toString());
                check(item>=0,"无效商品");
                db.update("""
                    INSERT INTO signal_cutoffs(grant_id,item,through_ms) VALUES(?,?,?)
                    ON DUPLICATE KEY UPDATE through_ms=GREATEST(through_ms,?)
                    """,id,item,time,time);
                db.update("DELETE FROM behaviors WHERE uid=? AND kind='VIEW' AND (?=0 OR product_id=?) AND occurred_ms<=?",id,item,item,time);
            }
        }
        db.commit();return obj("ok",true);
    }
    Object report(Map<String,Object> data)throws Exception{
        long pid=num(data,"productId"),time=num(data,"occurred");
        long now=System.currentTimeMillis();
        check(pid>0&&time>0&&time<=now,"行为时间或商品无效");
        String type=field(data,"type",16),event=field(data,"eventId",80);
        check(Set.of("VIEW","FAVORITE","ADD_CART").contains(type),"行为参数无效");
        if(time<=now-1209600000L)return obj("ok",true,"accepted",0);
        String cat=new CatalogDao(db,site).productCategory(pid,data);
        db.begin();
        int accepted=0;
        for(var g:locked(time)){
            long uid=num(g,"id");
            if(type.equals("VIEW")&&db.one("SELECT 1 FROM signal_cutoffs WHERE grant_id=? AND item IN (0,?) AND through_ms>=?",uid,pid,time)!=null)continue;
            if(db.one("SELECT 1 FROM behaviors WHERE uid=? AND product_id=? AND kind=? AND created>NOW()-INTERVAL 30 SECOND",uid,pid,type)==null)
                accepted+=db.update("""
                    INSERT IGNORE INTO behaviors(event_id,uid,product_id,category,kind,weight,occurred_ms,created)
                    VALUES(?,?,?,?,?,?,?,FROM_UNIXTIME(?/1000.0))
                    """,digest(uid+"|"+event),uid,pid,cat,type,type.equals("VIEW")?1:3,time,time);
        }
        db.commit();return obj("ok",true,"accepted",accepted);
    }
}
