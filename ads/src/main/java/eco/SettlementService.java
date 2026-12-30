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
    Object record()throws Exception{
        String type=field(data,"type",12);
        check(Set.of("DISPLAY","VIEWABLE","CLICK").contains(type),"无效事件");
        String hash=digest(field(data,"token",64));
        if(type.equals("CLICK")){
            var dest=db.one("SELECT c.advertiser,c.landing FROM requests r JOIN campaigns c ON r.campaign=c.id AND r.payer=c.advertiser WHERE r.site=? AND r.token_hash=? AND r.created>NOW()-INTERVAL 15 MINUTE AND c.status='APPROVED'",site,hash);
            permit(dest!=null);
            LandingPolicy.verify(db,dest);
        }
        db.begin();
        var r=db.one("SELECT *,TIMESTAMPDIFF(MICROSECOND,created,NOW(3)) age_us FROM requests WHERE site=? AND token_hash=? AND created>NOW()-INTERVAL 15 MINUTE FOR UPDATE",site,hash);
        permit(r!=null&&r.get("campaign")!=null);
        long id=num(r,"id");
        if(db.one("SELECT 1 FROM events WHERE request_id=? AND kind=?",id,type)!=null){db.commit();return obj("duplicate",true);}
        permit(site.equals(r.get("site"))&&r.get("payer")!=null);
        if(type.equals("VIEWABLE"))check(num(r,"age_us")>=1000000,"可见时长不足");
        db.update("INSERT INTO events(request_id,kind) VALUES(?,?)",id,type);
        long amount=0;
        if(!type.equals("DISPLAY")){
            var c=db.one("SELECT *,"+DAILY+" FROM campaigns c WHERE c.id=? FOR UPDATE",r.get("campaign"));
            permit(c!=null&&r.get("payer").equals(c.get("advertiser"))&&num(r,"unit_cost")==rate(c)
                &&digest(str(c,"landing")+"|"+c.get("productId")).equals(r.get("target_hash")));
            if(type.equals("CLICK"))permit("APPROVED".equals(c.get("status")));
            boolean bill=type.equals(c.get("mode").equals("CPC")?"CLICK":"VIEWABLE");
            if(bill){
                // Serialize all charges for this campaign before re-reading today's ledger.
                long today=num(db.one("SELECT COALESCE(SUM(amount),0) total FROM ledger WHERE campaign=? AND created>=CURDATE()",c.get("id")),"total");
                long cost=rate(c);
                var publisher=db.one("SELECT COALESCE(m.publisher_site,m.site) payee FROM members m WHERE m.site=? AND "+PublisherSites.ACTIVE+" FOR UPDATE",site);
                if(publisher!=null&&publisher.get("payee").equals(r.get("payee"))&&c.get("status").equals("APPROVED")&&num(c,"spent")+cost<=num(c,"budget")&&today+cost<=num(c,"daily")&&
                    db.update("UPDATE members SET balance=balance-? WHERE site=? AND status='ACTIVE' AND balance>=?",cost,c.get("advertiser"),cost)==1){
                    long income=cost*num(r,"share_pct")/100;
                    db.update("UPDATE campaigns SET spent=spent+? WHERE id=?",cost,c.get("id"));
                    db.update("UPDATE members SET balance=balance+? WHERE site=?",income,site);
                    db.insert("INSERT INTO ledger(request_id,campaign,site,kind,amount,income,fee) VALUES(?,?,?,?,?,?,?)",id,c.get("id"),site,type,cost,income,cost-income);
                    amount=cost;
                }else db.update("UPDATE requests SET reason='已记录，因状态或预算限制未扣费' WHERE id=?",id);
            }
        }
        db.commit();return obj("ok",true,"charged",amount>0);
    }
}
