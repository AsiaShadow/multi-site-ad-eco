package eco;

import java.util.*;
import static eco.ApiError.*;
import static eco.Util.*;

/** Every external identifier is scoped by the authenticated site. */
final class CatalogDao {
    private final Dao d;
    private final String site;
    CatalogDao(Dao d,String site){this.d=d;this.site=site;}

    String category(String code)throws Exception{
        if(Delivery.categories.contains(code)||code.isBlank())return code;
        var row=d.one("SELECT canonical FROM category_mapping WHERE site=? AND external_code=?",site,code);
        return row==null?"":str(row,"canonical");
    }
    String productCategory(long id,Map<String,Object> data)throws Exception{
        var row=d.one("""
            SELECT m.product_path,i.category,i.available FROM members m LEFT JOIN catalog_items i
            ON i.site=m.site AND i.product_id=? WHERE m.site=?
            """,id,site);
        if(row.get("product_path")==null){
            check("1".equals(str(row,"available")),"请先同步在售商品");
            return str(row,"category");
        }
        String cat=field(data,"category",16);
        check(Delivery.categories.contains(cat),"商品类目无效");
        return cat;
    }
    Object mapping(Map<String,Object> data)throws Exception{
        String code=field(data,"externalCode",64),cat=field(data,"category",16);
        long rev=num(data,"revision");
        check(rev>0&&!Delivery.categories.contains(code)&&Delivery.categories.contains(cat),"类目映射无效");
        d.update("""
            INSERT INTO category_mapping(site,external_code,canonical,revision) VALUES(?,?,?,?)
            ON DUPLICATE KEY UPDATE canonical=IF(revision<?,?,canonical),revision=GREATEST(revision,?)
            """,site,code,cat,rev,rev,cat,rev);
        var row=d.one("SELECT canonical,revision FROM category_mapping WHERE site=? AND external_code=?",site,code);
        if(num(row,"revision")!=rev||!cat.equals(row.get("canonical")))throw new ApiError(409,"类目映射版本冲突");
        return row;
    }
    Object product(Map<String,Object> data)throws Exception{
        long id=num(data,"productId"),rev=num(data,"revision");
        String title=field(data,"title",90),cat=category(field(data,"category",64));
        String url=LandingPolicy.validate(d,site,field(data,"landing",500));
        check(id>0&&rev>0&&!cat.isEmpty()&&data.get("available") instanceof Boolean,"商品参数无效");
        int live=Boolean.TRUE.equals(data.get("available"))?1:0;
        d.begin();
        d.update("""
            INSERT INTO catalog_items(site,product_id,title,category,landing,revision,available) VALUES(?,?,?,?,?,?,?)
            ON DUPLICATE KEY UPDATE product_id=product_id
            """,site,id,title,cat,url,rev,live);
        var row=d.one("SELECT * FROM catalog_items WHERE site=? AND product_id=? FOR UPDATE",site,id);
        boolean changed=!url.equals(row.get("landing"))||!cat.equals(row.get("category"))||!title.equals(row.get("title"));
        if(num(row,"revision")>rev||(num(row,"revision")==rev&&(changed||num(row,"available")!=live)))
            throw new ApiError(409,"商品版本冲突");
        d.update("UPDATE catalog_items SET title=?,category=?,landing=?,revision=?,available=? WHERE site=? AND product_id=?",title,cat,url,rev,live,site,id);
        d.update("""
            UPDATE campaigns SET status='PAUSED',reason='商品已下架或变更，请重新提交广告'
            WHERE advertiser=? AND productId=? AND status IN ('APPROVED','PENDING','PAUSED')
            AND (? OR BINARY landing<>BINARY ? OR category<>?)
            """,site,id,changed||live==0,url,cat);
        d.commit();return obj("productId",id,"revision",rev,"category",cat,"available",live==1);
    }
    Object list()throws Exception{
        return obj("items",d.list("SELECT product_id productId,category,title,landing,available,revision FROM catalog_items WHERE site=? ORDER BY product_id",site));
    }
}
