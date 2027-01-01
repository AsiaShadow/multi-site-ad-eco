package eco;

import java.util.*;
import static eco.Util.*;
import static eco.ApiError.*;
import static eco.Delivery.*;

/** Charge only against the terms captured at delivery, subject to live account and budget checks. */
final class SettlementService {
    private final Dao db;
    private final String site;
    private final Map<String,Object> data;
    SettlementService(Dao db,String site,Map<String,Object> data){this.db=db;this.site=site;this.data=data;}
    Object record()throws Exception{return record(null,null);}
    // The web receipt never leaves the frame. The internal delivery token is never returned to a browser.
    Object recordWeb(String requestHash,String risk)throws Exception{
        return record(Objects.requireNonNull(requestHash),risk);
    }
    private Object record(String webHash,String risk)throws Exception{
        String type=field(data,"type",12);
        check(Set.of("DISPLAY","VIEWABLE","CLICK").contains(type),"无效事件");
        String hash=webHash==null?digest(field(data,"token",64)):webHash;
        if(type.equals("CLICK")){
            var dest=db.one("SELECT c.advertiser,c.landing FROM requests r JOIN campaigns c ON r.campaign=c.id AND r.payer=c.advertiser WHERE r.site=? AND r.token_hash=? AND r.created>NOW()-INTERVAL 15 MINUTE AND (c.review_until IS NULL OR c.review_until>NOW()) AND c.status='APPROVED'",site,hash);
            permit(dest!=null);
            LandingPolicy.verify(db,dest);
        }
        boolean own=db.c.getAutoCommit();if(own)db.begin();
        var r=db.one("SELECT * FROM requests WHERE site=? AND token_hash=? AND created>NOW()-INTERVAL 15 MINUTE AND created<=NOW(3) FOR UPDATE",site,hash);
        permit(r!=null&&r.get("campaign")!=null);
        long id=num(r,"id");
        permit(site.equals(r.get("site"))&&r.get("payer")!=null);
        String slot=field(r,"slot",32);
        if(data.containsKey("slot"))permit(slot.equals(str(data,"slot")));
        if(data.containsKey("requestId"))permit(num(data,"requestId")==id);
        permit(db.one("SELECT 1 FROM slots WHERE site=? AND code=? AND enabled=1",site,slot)!=null);
        IntegrityGuard.event(db,site,webHash==null?"live":"web",data,hash,slot);
        if(db.one("SELECT 1 FROM events WHERE request_id=? AND kind=?",id,type)!=null){
            boolean held=db.one("SELECT 1 FROM traffic_cases WHERE request_id=? AND kind=? AND phase IN ('HELD','APPEALED')",id,type)!=null;
            if(own)db.commit();return obj("duplicate",true,"held",held,"charged",false);
        }
        if(!type.equals("DISPLAY")){
            var display=db.one("SELECT TIMESTAMPDIFF(MICROSECOND,created,NOW(3)) elapsed FROM events WHERE request_id=? AND kind='DISPLAY'",id);
            check(display!=null&&num(display,"elapsed")>=0,"请先上报展示");
            if(type.equals("VIEWABLE"))check(num(display,"elapsed")>=1000000,"从确认展示起可见时长不足一秒");
        }
        db.update("INSERT INTO events(request_id,kind) VALUES(?,?)",id,type);
        long amount=0;
        if(!type.equals("DISPLAY")){
            var c=db.one("SELECT *,"+DAILY+" FROM campaigns c WHERE c.id=? AND (review_until IS NULL OR review_until>NOW()) AND (review_hash IS NULL OR review_hash="+REVIEW+") FOR UPDATE",r.get("campaign"));
            permit(c!=null&&r.get("payer").equals(c.get("advertiser"))&&num(r,"unit_cost")==rate(c)
                &&digest(str(c,"landing")+"|"+c.get("productId")).equals(r.get("target_hash")));
            if(type.equals("CLICK"))permit("APPROVED".equals(c.get("status")));
            boolean bill=type.equals(c.get("mode").equals("CPC")?"CLICK":"VIEWABLE");
            if(bill){
                var rule=BillingRules.active(db,site,slot);
                int limit=rule.limit(type);
                long recent=num(db.one("""
                    SELECT COUNT(*) n FROM events e JOIN requests r ON e.request_id=r.id
                    WHERE r.site=? AND r.campaign=? AND e.kind=? AND e.created>=NOW(3)-INTERVAL 10 SECOND
                    """,site,c.get("id"),type),"n");
                boolean limited=IntegrityGuard.limited(db,site,"BILLING");
                BillingRules.sample(db,site,slot,id,type,recent,limited,rule);
                if(limited||recent>limit||risk!=null){
                    String cause=risk!=null?risk:limited?"该站点的计费能力待复验":"同一站点同一计划 10 秒内计费事件超过 "+limit+" 次";
                    db.update("INSERT INTO traffic_cases(request_id,site,campaign,kind,amount,reason) VALUES(?,?,?,?,?,?)",id,site,c.get("id"),type,rate(c),cause+" · 规则 "+IntegrityGuard.VERSION+" / "+rule.revision());
                    // A single abusive source must not be able to suspend an entire publisher.
                    if(!limited&&risk==null)IntegrityGuard.strike(db,site,"BILLING");
                    db.update("UPDATE requests SET reason='异常流量，待复核' WHERE id=?",id);
                    if(own)db.commit();
                    return obj("ok",true,"held",true,"charged",false);
                }
                amount=charge(db,site,id,type,r,c);
            }
        }
        if(own)db.commit();return obj("ok",true,"charged",amount>0);
    }
    static void release(Dao db,Map<String,Object> row)throws Exception{
        long id=num(row,"request_id");
        var r=db.one("SELECT * FROM requests WHERE id=? FOR UPDATE",id);
        var c=db.one("SELECT * FROM campaigns WHERE id=? AND (review_until IS NULL OR review_until>NOW()) AND (review_hash IS NULL OR review_hash="+REVIEW+") FOR UPDATE",row.get("campaign"));
        permit(c!=null&&r.get("payer").equals(c.get("advertiser"))&&num(r,"unit_cost")==rate(c)
            &&digest(str(c,"landing")+"|"+c.get("productId")).equals(r.get("target_hash")));
        check(num(row,"amount")==num(r,"unit_cost")&&num(row,"campaign")==num(r,"campaign")
            &&str(row,"site").equals(str(r,"site"))&&num(r,"share_pct")>=0&&num(r,"share_pct")<=100
            &&num(r,"share_version")>0,"原计费快照不一致，请继续人工复核");
        check(charge(db,str(row,"site"),id,str(row,"kind"),r,c)>0,"余额、预算或状态不允许结算");
        db.update("UPDATE requests SET reason='人工复核通过' WHERE id=?",id);
    }
    private static long charge(Dao db,String site,long id,String type,Map<String,Object> r,Map<String,Object> c)throws Exception{
        long amount=0;
        // Serialize all charges for this campaign before re-reading today's ledger.
        long today=num(db.one("SELECT COALESCE(SUM(amount),0) total FROM ledger WHERE campaign=? AND created>=CURDATE()",c.get("id")),"total");
        long cost=rate(c);
        var publisher=db.one("SELECT COALESCE(m.publisher_site,m.site) payee FROM members m WHERE m.site=? AND "+PublisherSites.ACTIVE+" FOR UPDATE",site);
        boolean available=db.one("SELECT 1 FROM site_policy WHERE site IN (?,?) AND channel=\'PAUSED\'",site,r.get("payer"))==null;
        if(available&&publisher!=null&&publisher.get("payee").equals(r.get("payee"))&&c.get("status").equals("APPROVED")&&num(c,"spent")+cost<=num(c,"budget")&&today+cost<=num(c,"daily")&&
            db.update("UPDATE members SET balance=balance-? WHERE site=? AND status='ACTIVE' AND balance>=?",cost,c.get("advertiser"),cost)==1){
            long income=cost*num(r,"share_pct")/100;
            db.update("UPDATE campaigns SET spent=spent+? WHERE id=?",cost,c.get("id"));
            permit(db.update("UPDATE members SET balance=balance+? WHERE site=? AND status='ACTIVE'",income,r.get("payee"))==1);
            db.insert("INSERT INTO ledger(request_id,campaign,site,kind,amount,income,fee) VALUES(?,?,?,?,?,?,?)",id,c.get("id"),site,type,cost,income,cost-income);
            amount=cost;
        }else db.update("UPDATE requests SET reason='已记录，因状态或预算限制未扣费' WHERE id=?",id);
        return amount;
    }
}
