package eco;

import java.util.Map;
import static eco.Util.*;
import static eco.ApiError.*;

final class AttributionDao {
    static Object verify(Dao d,String site,Map<String,Object> data)throws Exception{
        String ref=str(data,"clickRef");
        if(!ref.matches("[1-9][0-9]{0,17}[.][0-9a-f]{64}"))return obj("valid",false);
        long id=Long.parseLong(ref.substring(0,ref.indexOf('.')));
        boolean own=d.c.getAutoCommit();
        if(own)d.begin();
        var row=d.one("""
            SELECT r.id FROM requests r JOIN events e ON e.request_id=r.id AND e.kind='CLICK' AND e.created<=NOW(3)
            JOIN campaigns c ON c.id=r.campaign
            WHERE r.id=? AND r.attribution_hash=? AND r.payer=? AND c.advertiser=? AND c.productId=?
            AND r.site=? AND r.created>NOW(3)-INTERVAL 15 MINUTE AND r.created<=NOW(3) FOR UPDATE
            """,id,digest(ref.substring(ref.indexOf('.')+1)),site,site,num(data,"productId"),str(data,"sourceSite"));
        if(row!=null){
            var traffic=d.one("SELECT phase FROM traffic_cases WHERE request_id=? FOR UPDATE",id);
            if(traffic!=null&&"INVALID".equals(traffic.get("phase"))){
                if(own)d.commit();
                return obj("valid",false,"requestId",id);
            }
            String receipt=str(data,"measurementReceipt");
            EffectConsent.require(d,site,id,receipt,false);
            if(traffic!=null&&!"RELEASED".equals(traffic.get("phase"))){
                // Pending clicks may qualify for an arrival only. Never backfill an order.
                permit(!receipt.isEmpty());
                d.update("""
                    INSERT INTO arrival_holds(request_id,permission_id,proof)
                     SELECT request_id,permission_id,? FROM effect_requests WHERE request_id=?
                    ON DUPLICATE KEY UPDATE received=arrival_holds.received
                    """,digest(receipt),id);
                permit(d.one("""
                   SELECT 1 FROM arrival_holds WHERE request_id=? AND proof=? AND phase='WAITING'
                   """,id,digest(receipt))!=null);
                if(own)d.commit();
                return obj("valid",false,"pending",true,"requestId",id);
            }
            permit(d.one("SELECT 1 FROM arrival_holds WHERE request_id=? AND phase='DROPPED'",id)==null);
            d.update("INSERT INTO verified_visits(request_id) VALUES(?) ON DUPLICATE KEY UPDATE request_id=request_id",id);
        }
        if(own)d.commit();
        return obj("valid",row!=null,"requestId",id);
    }
    /** Request and billing case are already locked. A later grant or a new API epoch cannot revive a claim. */
    static String resolve(Dao d,long id,boolean released)throws Exception{
        var prior=d.one("SELECT phase FROM arrival_holds WHERE request_id=? FOR UPDATE",id);
        if(prior==null||!"WAITING".equals(prior.get("phase")))return "NONE";
        boolean qualified=released&&d.one("""
            SELECT 1 FROM arrival_holds h
            JOIN requests r ON r.id=h.request_id
            JOIN events e ON e.request_id=r.id AND e.kind='CLICK'
            JOIN members m ON m.site=r.payer AND m.status='ACTIVE'
            JOIN campaigns c ON c.id=r.campaign AND c.advertiser=r.payer
            JOIN site_policy sp ON sp.site=r.payer AND sp.channel<>'PAUSED' AND sp.attribution=1
            JOIN effect_requests er ON er.request_id=h.request_id AND er.permission_id=h.permission_id
            JOIN effect_permissions p ON p.id=er.permission_id AND p.site=r.payer
            WHERE r.id=? AND h.received>=r.created AND h.received>=e.created AND h.received<r.created+INTERVAL 15 MINUTE
              AND h.received<=NOW(3) AND h.received>NOW(3)-INTERVAL 7 DAY
              AND p.phase='ACTIVE' AND p.since<=h.received AND p.expires>NOW(3) AND SHA2(p.receipt,256)=h.proof
              AND (er.receipt_hash IS NULL OR er.receipt_hash=h.proof)
              AND (m.product_path IS NOT NULL OR EXISTS(
                SELECT 1 FROM commerce_access a WHERE a.site=r.payer AND a.epoch=r.commerce_epoch FOR SHARE
              )) FOR UPDATE
            """,id)!=null;
        if(qualified)d.update("""
            INSERT INTO verified_visits(request_id,arrived)
              SELECT request_id,received FROM arrival_holds WHERE request_id=?
            ON DUPLICATE KEY UPDATE arrived=verified_visits.arrived
            """,id);
        String phase=qualified?"ACCEPTED":"DROPPED";
        d.update("UPDATE arrival_holds SET phase=?,resolved=NOW(3) WHERE request_id=?",phase,id);
        return phase;
    }

    // Only the authenticated mall backend may send a demo order. No browser order claims.
    static Object checkout(Dao d,String site,Map<String,Object> data)throws Exception{
        eco.ApiError.permit("mall".equals(site));
        d.begin();
        return complete(d,site,data);
    }
    static Object complete(Dao d,String site,Map<String,Object> data)throws Exception{
        long request=num(data,"requestId"),cents=num(data,"cents");
        String order=field(data,"order",64);
        eco.ApiError.check(order.matches("[a-f0-9]{64}")&&cents>0&&cents<=100000000000L,"订单参数无效");
        var visit=d.one("""
            SELECT v.checkout_ref,v.cents FROM verified_visits v JOIN requests r ON r.id=v.request_id
            JOIN campaigns c ON c.id=r.campaign WHERE r.payer=? AND c.advertiser=? AND c.productId=?
            AND v.request_id=? AND v.arrived>=NOW()-INTERVAL 7 DAY FOR UPDATE
            """,site,site,num(data,"productId"),request);
        eco.ApiError.permit(visit!=null);
        EffectConsent.require(d,site,request,str(data,"measurementReceipt"),true);
        boolean repeat=visit.get("checkout_ref")!=null;
        if(repeat&&(!equal(str(visit,"checkout_ref"),order)||num(visit,"cents")!=cents))throw new ApiError(409,"回执已使用");
        if(!repeat&&d.one("SELECT 1 FROM verified_visits WHERE checkout_ref=?",order)!=null)throw new ApiError(409,"订单已归因");
        if(!repeat)d.update("UPDATE verified_visits SET checkout_ref=?,converted=NOW(3),cents=? WHERE request_id=?",order,cents,request);
        d.commit();return obj("accepted",true,"repeat",repeat);
    }
}
