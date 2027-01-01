package eco;

import java.util.*;
import static eco.Util.*;
import static eco.ApiError.*;

/** Measurement is independent from interest sharing. Validate again when committing an order. */
final class EffectConsent {
    static Object account(Dao d,String site,String ref,boolean source,String action)throws Exception{
        // Only the packaged shop stores this account preference. Partners use a platform-hosted prompt.
        permit(source&&"mall".equals(site));
        String scope=digest("account|"+site+"|"+ref);
        if(action.equals("unmeasure")){
            var grant=d.one("SELECT id FROM effect_permissions WHERE site=? AND scope_hash=? FOR UPDATE",site,scope);
            if(grant!=null)revoke(d,site,num(grant,"id"));
            d.commit();
            return obj("active",false);
        }
        permit(d.one("SELECT 1 FROM members WHERE site=? AND status='ACTIVE' FOR SHARE",site)!=null);
        String proof=token();
        d.update("""
            INSERT INTO effect_permissions(site,scope_hash,receipt,phase,since,expires)
            VALUES(?,?,?,'ACTIVE',NOW(3),NOW(3)+INTERVAL 30 DAY)
            ON DUPLICATE KEY UPDATE phase='ACTIVE',since=NOW(3),expires=NOW(3)+INTERVAL 30 DAY,receipt=VALUES(receipt)
            """,site,scope,proof);
        var row=d.one("SELECT id,expires FROM effect_permissions WHERE site=? AND scope_hash=?",site,scope);
        ConsentJournal.record(d,site,"ads","MEASUREMENT",num(row,"id"),"grant",row.get("expires"),null);
        d.commit();
        return obj("active",true,"measurementReceipt",proof,"expires",row.get("expires"));
    }
    private static void revoke(Dao d,String site,long id)throws Exception{
        if(d.update("UPDATE effect_permissions SET phase='CLOSED',receipt=NULL,challenge=NULL WHERE id=? AND phase<>'CLOSED'",id)>0)
            ConsentJournal.record(d,site,"ads","MEASUREMENT",id,"revoke",null,null);
    }
    static Object partner(Dao d,String site,Map<String,Object> m)throws Exception{
        check(Set.of("environment","sku","clickRef","sourceSite","action").containsAll(m.keySet()),"不支持的效果授权字段");
        String ref=field(m,"clickRef",90),action=field(m,"action",10);
        check(ref.matches("[1-9][0-9]{0,17}[.][0-9a-f]{64}"),"无效点击回执");
        String scope=digest("click|"+site+"|"+ref);
        long request=Long.parseLong(ref.substring(0,ref.indexOf('.')));
        long product=Commerce.mapped(d,site,field(m,"sku",96),false);
        d.begin();
        var click=d.one("""
            SELECT r.id, r.created>NOW(3)-INTERVAL 15 MINUTE fresh FROM requests r JOIN campaigns c ON r.campaign=c.id
            JOIN events e ON e.request_id=r.id AND e.kind='CLICK'
            JOIN members m ON m.site=r.payer
            WHERE r.id=? AND r.payer=? AND r.site=? AND c.productId=? AND r.attribution_hash=?
            AND (?='revoke' OR (m.status='ACTIVE' AND EXISTS(SELECT 1 FROM commerce_access a WHERE a.site=r.payer AND a.epoch=r.commerce_epoch)))
            FOR UPDATE
            """,request,site,field(m,"sourceSite",12),product,digest(ref.substring(ref.indexOf('.')+1)),action);
        permit(click!=null);
        var old=d.one("SELECT id,phase,receipt,expires,expires>NOW(3) fresh FROM effect_permissions WHERE site=? AND scope_hash=? FOR UPDATE",site,scope);
        if(action.equals("revoke")){
            if(old!=null)revoke(d,site,num(old,"id"));
            d.commit();return obj("active",false);
        }
        if(action.equals("status")){
            boolean active=old!=null&&"ACTIVE".equals(old.get("phase"))&&num(old,"fresh")==1;
            d.commit();
            return obj("active",active,"measurementReceipt",active?old.get("receipt"):null,"expires",active?old.get("expires"):null);
        }
        check(action.equals("start"),"无效授权操作");
        permit(num(click,"fresh")==1&&(old==null||"PENDING".equals(old.get("phase"))));
        String challenge=token();
        d.update("""
            INSERT INTO effect_permissions(site,scope_hash,challenge,phase,since,expires)
            VALUES(?,?,?,'PENDING',NOW(3),NOW(3)+INTERVAL 2 MINUTE)
            ON DUPLICATE KEY UPDATE challenge=VALUES(challenge),since=NOW(3),expires=NOW(3)+INTERVAL 2 MINUTE
            """,site,scope,digest(challenge));
        var grant=d.one("SELECT id FROM effect_permissions WHERE site=? AND scope_hash=?",site,scope);
        d.update("INSERT INTO effect_requests(request_id,permission_id) VALUES(?,?) ON DUPLICATE KEY UPDATE permission_id=VALUES(permission_id)",request,grant.get("id"));
        d.commit();
        return obj("url",Db.origin+"/ads/measure.html#"+challenge,"remainingSeconds",120);
    }
    static Object decide(Dao d,String code,String action)throws Exception{
        d.begin();
        var row=d.one("""
            SELECT p.id,p.site,m.name,c.title,r.site AS publisher FROM effect_permissions p
            JOIN effect_requests t ON t.permission_id=p.id JOIN requests r ON r.id=t.request_id
            JOIN commerce_access a ON a.site=p.site AND a.epoch=r.commerce_epoch
            JOIN site_policy sp ON sp.site=p.site AND sp.attribution=1 AND sp.channel<>\'PAUSED\'
            JOIN members m ON m.site=p.site JOIN campaigns c ON c.id=r.campaign
            WHERE p.challenge=? AND p.phase='PENDING' AND p.expires>NOW(3) AND m.status='ACTIVE'
            AND r.created>NOW(3)-INTERVAL 15 MINUTE FOR UPDATE
            """,digest(code));
        permit(row!=null);
        String site=str(row,"site");
        if(action.equals("preview")){
            d.commit();return obj("name",row.get("name"),"title",row.get("title"),"publisher",row.get("publisher"));
        }
        long id=num(row,"id");
        if("accept".equals(action)){
            d.update("""
                UPDATE effect_permissions SET phase='ACTIVE',receipt=?,since=NOW(3),expires=NOW(3)+INTERVAL 7 DAY,challenge=NULL WHERE id=?
                """,token(),id);
            var fresh=d.one("SELECT expires FROM effect_permissions WHERE id=?",id);
            ConsentJournal.record(d,site,"ads","MEASUREMENT",id,"grant",fresh.get("expires"),null);
        }else{
            check("deny".equals(action),"请选择同意或拒绝");
            revoke(d,site,id);
        }
        d.commit();return obj("active","accept".equals(action));
    }
    static void require(Dao d,String site,long request,String receipt,boolean order)throws Exception{
        if(receipt.isEmpty()){
            // Only pre-upgrade clicks remain eligible, and only for their original 15 min / 7 day window.
            permit(d.one("""
                SELECT 1 FROM requests r JOIN privacy_cutover v ON v.id=1
                JOIN events e ON e.request_id=r.id AND e.kind='CLICK' AND e.created<v.started
                WHERE r.id=? AND r.payer=? AND NOT EXISTS(SELECT 1 FROM effect_requests t WHERE t.request_id=r.id)
                """,request,site)!=null);
            return;
        }
        permit(receipt.matches("[a-f0-9]{64}"));
        var permission=d.one("""
            SELECT id FROM effect_permissions WHERE site=? AND BINARY receipt=? AND phase='ACTIVE'
            AND expires>NOW(3) FOR SHARE
            """,site,receipt);
        permit(permission!=null);
        String proof=digest(receipt);
        if(!order&&site.equals("mall"))
            d.update("INSERT IGNORE INTO effect_requests(request_id,permission_id,receipt_hash) VALUES(?,?,?)",request,permission.get("id"),proof);
        permit(d.one("""
            SELECT 1 FROM effect_requests WHERE request_id=? AND permission_id=? AND (receipt_hash IS NULL OR receipt_hash=?)
            """,request,permission.get("id"),proof)!=null);
    }
}

