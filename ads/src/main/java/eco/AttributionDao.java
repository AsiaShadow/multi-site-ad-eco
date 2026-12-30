package eco;

import java.util.Map;
import static eco.Util.*;

final class AttributionDao {
    static Object verify(Dao d,String site,Map<String,Object> data)throws Exception{
        String ref=str(data,"clickRef");
        if(!ref.matches("[1-9][0-9]{0,17}[.][0-9a-f]{64}"))return obj("valid",false);
        long id=Long.parseLong(ref.substring(0,ref.indexOf('.')));
        var row=d.one("""
            SELECT r.id FROM requests r JOIN events e ON e.request_id=r.id AND e.kind='CLICK'
            JOIN campaigns c ON c.id=r.campaign
            WHERE r.id=? AND r.attribution_hash=? AND r.payer=? AND c.advertiser=? AND c.productId=?
            AND r.site=? AND r.created>NOW()-INTERVAL 15 MINUTE
            """,id,digest(ref.substring(ref.indexOf('.')+1)),site,site,num(data,"productId"),str(data,"sourceSite"));
        return obj("valid",row!=null,"requestId",id);
    }
}
