package eco;

import java.util.*;
import static eco.ApiError.*;
import static eco.Util.*;

/**
 * One source action can feed several grants. A receipt identifies a source action, never a user.
 * The source row and every eligible grant projection are committed in the same transaction.
 */
final class SignalEvidence {
    private final Dao db;
    private final String site, event, type, ref, proof, fingerprint, receipt;
    private final long pid, occurred;
    private final Map<String,Object> input;

    SignalEvidence(Dao d,String site,Map<String,Object> m,boolean visitor){
        this.db=d;this.site=site;input=m;
        pid=num(m,"productId");occurred=num(m,"occurred");
        event=field(m,"eventId",100);ref=digest(event);
        type=field(m,"type",16);
        check(Set.of("VIEW","FAVORITE","ADD_CART").contains(type)&&pid>0,"行为参数无效");
        long age=System.currentTimeMillis()-occurred;
        check(occurred>0&&age>=0,"行为时间无效");
        receipt=m.containsKey("receipt")?field(m,"receipt",64):"";
        check(receipt.isEmpty()||receipt.matches("[a-f0-9]{32,64}"),"操作回执格式不正确");
        proof=proof(m);
        // Do not store the sender's identifiers, product or time in an audit record.
        String subject=visitor?"visitor:"+digest(field(m,"visitor",100))+"|"+digest(field(m,"ticket",64))
                :"account:"+digest(field(m,"subject",64));
        fingerprint=digest(subject+"|"+proof+"|"+str(m,"category")+"|"+str(m,"catalogRevision")+"|"+str(m,"sku"));
    }

    private static String proof(Map<String,Object> m){
        return digest(num(m,"productId")+"|"+num(m,"occurred")+"|"+field(m,"type",16)+"|"+str(m,"receipt"));
    }
    private Map<String,Object> reply(String phase,String cause,boolean duplicate,int count){
        return obj("ok",true,"accepted",count>0?1:0,"sourceAccepted",count>0?1:0,"duplicate",duplicate,
            "held","HELD".equals(phase),"phase",phase,"rule",cause,"version",IntegrityGuard.VERSION,"eventRef",ref);
    }
    private Object finish(String phase,String reason,int n)throws Exception{
        db.update("UPDATE signal_evidence SET phase=?,reason=? WHERE site=? AND event_ref=?",phase,reason,site,ref);
        if("HELD".equals(phase)&&!"LIMITED".equals(reason))IntegrityGuard.strike(db,site,"SIGNALS");
        db.commit();
        return reply(phase,reason,false,n);
    }

    /** Returns null only for a new action under the current transaction. */
    private Object reserve()throws Exception{
        if(System.currentTimeMillis()-occurred>=1209600000L){
            db.commit();return obj("ok",true,"accepted",0,"phase","EXPIRED");
        }
        db.update("""
            INSERT INTO signal_evidence(site,event_ref,fingerprint,proof_hash,phase,reason,version,expires)
            VALUES(?,?,?,?,'NEW','',?,FROM_UNIXTIME(?/1000.0)+INTERVAL 14 DAY)
            ON DUPLICATE KEY UPDATE event_ref=event_ref
            """,site,ref,fingerprint,receipt.isEmpty()?null:proof,IntegrityGuard.VERSION,occurred);
        var prev=db.one("SELECT * FROM signal_evidence WHERE site=? AND event_ref=? FOR UPDATE",site,ref);
        if(prev==null)throw new ApiError(409,"事件写入失败，请重试");
        if(!equal(str(prev,"fingerprint"),fingerprint))throw new ApiError(409,"该行为编号已用于其他参数");
        if("NEW".equals(prev.get("phase")))return null;
        db.commit();return reply(str(prev,"phase"),str(prev,"reason"),true,0);
    }

    private Object screen()throws Exception{
        if(IntegrityGuard.limited(db,site,"SIGNALS"))return finish("HELD","LIMITED",0);
        if(!receipt.isEmpty()){
            try{
                db.update("UPDATE signal_evidence SET receipt_hash=? WHERE site=? AND event_ref=?",digest(receipt),site,ref);
            }catch(java.sql.SQLIntegrityConstraintViolationException e){
                if(e.getErrorCode()!=1062)throw e;
                return finish("HELD","RECEIPT_REUSE",0);
            }
        }
        return null;
    }

    Object account(List<Map<String,Object>> grants)throws Exception{
        if(grants.isEmpty()){db.commit();return obj("ok",true,"accepted",0,"phase","NO_GRANT");}
        var prior=reserve();if(prior!=null)return prior;
        var eligible=new ArrayList<Long>();
        for(var grant:grants){
            long uid=num(grant,"id");
            if(db.one("SELECT 1 FROM signal_cutoffs WHERE grant_id=? AND (item=-1 OR (?='VIEW' AND item IN (0,?))) AND through_ms>=?",uid,type,pid,occurred)==null)
                eligible.add(uid);
        }
        if(eligible.isEmpty())return finish("IGNORED","NO_GRANT",0);
        String cat=new CatalogDao(db,site).productCategory(pid,input);
        var hold=screen();if(hold!=null)return hold;
        var fresh=new ArrayList<Long>();
        for(long uid:eligible){
            // Also honor event keys already recorded by V3, before the new source journal existed.
            if(db.one("SELECT 1 FROM behaviors WHERE event_id=?",digest(uid+"|"+event))!=null)return finish("IGNORED","LEGACY_DUPLICATE",0);
            var rate=db.one("""
                SELECT COUNT(*) n,COUNT(IF(product_id=? AND kind=? AND
                  ABS(occurred_ms-?)<30000,1,NULL)) repeated FROM behaviors
                WHERE uid=? AND occurred_ms BETWEEN ? AND ?
                """,pid,type,occurred,uid,occurred-60000,occurred+60000);
            if(num(rate,"n")>=12)return finish("HELD","DENSITY",0);
            if(num(rate,"repeated")==0)fresh.add(uid);
        }
        if(fresh.isEmpty())return finish("IGNORED","COOLDOWN",0);
        for(long uid:fresh)db.update("""
            INSERT INTO behaviors(event_id,uid,product_id,category,kind,weight,occurred_ms,created)
            VALUES(?,?,?,?,?,?,?,FROM_UNIXTIME(?/1000.0))
            """,digest(uid+"|"+ref),uid,pid,cat,type,"VIEW".equals(type)?1:3,occurred,occurred);
        return finish("DECLARED","SELF_REPORT",fresh.size());
    }
    Object browser()throws Exception{
        // A visitor's short-lived ticket is a one-time authorization, never an idempotency key.
        // Authenticate it before looking up the source journal, including on exact retries.
        var match=BrowserMatches.consume(db,site,"signal",input);
        permit(match!=null);
        permit(db.one("SELECT 1 FROM ad_consents WHERE id=? AND closed=0 AND expires>NOW(3) AND since<=FROM_UNIXTIME(?/1000.0) FOR UPDATE",match.consent(),occurred)!=null);
        check(System.currentTimeMillis()-occurred<=60000,"访客事件已过期");
        var prior=reserve();if(prior!=null)return prior;
        String cat=new CatalogDao(db,site).productCategory(pid,input);
        var hold=screen();if(hold!=null)return hold;
        var rate=db.one("""
            SELECT COUNT(*) n,COUNT(IF(product_id=? AND weight=? AND ABS(TIMESTAMPDIFF(MICROSECOND,created,FROM_UNIXTIME(?/1000.0)))<30000000,1,NULL)) repeated
            FROM source_events WHERE site=? AND consent=? AND created>NOW(3)-INTERVAL 60 SECOND
            """,pid,"VIEW".equals(type)?1:3,occurred,site,match.consent());
        if(num(rate,"n")>=12)return finish("HELD","DENSITY",0);
        if(num(rate,"repeated")>0)return finish("IGNORED","COOLDOWN",0);
        int n=db.update("""
            INSERT IGNORE INTO source_events(site,event_id,consent,browser,product_id,category,weight,created)
            VALUES(?,?,?,?,?,?,?,FROM_UNIXTIME(?/1000.0))
            """,site,ref,match.consent(),match.browser(),pid,cat,"VIEW".equals(type)?1:3,occurred);
        return n==0?finish("IGNORED","LEGACY_DUPLICATE",0):finish("DECLARED","SELF_REPORT",1);
    }

    /** Reconcile an opaque action receipt. No new signals are created by reconciliation. */
    static Object verify(Dao d,String site,Map<String,Object> m)throws Exception{
        String ref=field(m,"eventRef",64);
        check(ref.matches("[a-f0-9]{64}")&&field(m,"receipt",64).matches("[a-f0-9]{32,64}")&&
            Set.of("VIEW","ADD_CART","FAVORITE").contains(str(m,"type"))&&num(m,"occurred")>0&&num(m,"productId")>0,"无效核对凭证");
        d.begin();
        Grants.requireAccess(d,site);
        var row=d.one("SELECT * FROM signal_evidence WHERE site=? AND event_ref=? AND expires>NOW(3) FOR UPDATE",site,ref);
        permit(row!=null&&row.get("proof_hash")!=null);
        String phase=str(row,"phase");
        if("HELD".equals(phase)||"IGNORED".equals(phase)){d.commit();return obj("phase",phase,"accepted",false);}
        boolean ok=equal(str(row,"proof_hash"),proof(m));
        if(!ok){
            d.update("""
                DELETE b FROM behaviors b JOIN pair_grants g ON g.id=b.uid
                WHERE g.source_site=? AND b.event_id=SHA2(CONCAT(b.uid,'|',?),256)
                """,site,ref);
            d.update("DELETE FROM source_events WHERE site=? AND event_id=?",site,ref);
            IntegrityGuard.strike(d,site,"SIGNALS");
        }
        d.update("UPDATE signal_evidence SET phase=?,reason=?,checked_at=NOW(3) WHERE site=? AND event_ref=?",
            ok?"CORROBORATED":"HELD",ok?"RECEIPT_MATCH":"RECEIPT_CONFLICT",site,ref);
        d.commit();return obj("phase",ok?"CORROBORATED":"HELD","accepted",ok,"held",!ok);
    }
}
