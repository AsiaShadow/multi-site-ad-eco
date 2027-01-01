package eco;

import java.util.*;
import static eco.Util.*;
import static eco.ApiError.*;

final class Commerce {
    static long mapped(Dao d,String site,String sku,boolean create)throws Exception{
        check(sku.matches("[A-Za-z0-9_][A-Za-z0-9._:-]{0,95}"),"商品编号需为 1–96 位字母、数字或 . _ : -");
        if(create)d.update("INSERT IGNORE INTO sku_mapping(site,sku) VALUES(?,?)",site,sku);
        var row=d.one("SELECT id FROM sku_mapping WHERE site=? AND sku=?",site,sku);
        check(row!=null,"请先同步商品编号");
        return num(row,"id");
    }
    static Object process(Dao d,String site,String path,Map<String,Object> m)throws Exception{
        permit(d.one("""
            SELECT 1 FROM partners p JOIN members w USING(site)
            WHERE p.site=? AND p.checked_at IS NOT NULL AND p.kind='ADVERTISER' AND w.status='ACTIVE'
            """,site)!=null);
        String sku=field(m,"sku",96);
        check(!m.containsKey("productId"),"不可混用商品编号");
        long pid=mapped(d,site,sku,path.equals("products"));
        m.put("productId",pid);
        if(path.equals("products")){
            var result=new CatalogDao(d,site).product(m);
            return obj("sku",sku,"item",result);
        }
        if(path.equals("campaigns")){
            var item=d.one("SELECT category,landing FROM catalog_items WHERE site=? AND product_id=? AND available=1",site,pid);
            check(item!=null,"请先同步在售商品");
            m.putAll(item);
            return new Delivery(d,site,m).create();
        }
        boolean order=path.equals("orders");
        for(String k:m.keySet())check(Set.of("sku","productId","environment","sourceSite","clickRef","consent","measurementReceipt").contains(k)
            ||order&&Set.of("order","cents").contains(k),"存在不支持的字段");
        permit(Boolean.TRUE.equals(m.get("consent")));
        String ref=field(m,"clickRef",90);
        check(ref.matches("[1-9][0-9]{0,17}[.][0-9a-f]{64}"),"无效点击回执");
        long id=Long.parseLong(ref.substring(0,ref.indexOf('.')));
        d.begin();
        permit(d.one("""
            SELECT 1 FROM requests r JOIN commerce_access a ON r.payer=a.site AND r.commerce_epoch=a.epoch
            JOIN campaigns c ON c.id=r.campaign
            WHERE r.id=? AND r.attribution_hash=? AND r.payer=? AND c.productId=? AND r.site=?
            AND NOT EXISTS(SELECT 1 FROM traffic_cases t WHERE t.request_id=r.id AND (t.phase='INVALID' OR (? AND t.phase<>'RELEASED'))) FOR UPDATE
            """,id,digest(ref.substring(ref.indexOf('.')+1)),site,pid,field(m,"sourceSite",12),order)!=null);
        if(!order){
            Object result=AttributionDao.verify(d,site,m);
            d.commit();return result;
        }
        check(m.get("cents") instanceof Integer||m.get("cents") instanceof Long,"请使用整数分");
        check(field(m,"order",64).matches("[a-f0-9]{64}"),"请提供随机订单回执");
        m.put("order",digest(site+"|"+m.get("order")));
        m.put("requestId",id);
        return AttributionDao.complete(d,site,m);
    }
}
