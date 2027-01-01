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
        var row=d.one("SELECT category,available FROM catalog_items WHERE site=? AND product_id=? FOR SHARE",site,id);
        String cat=category(str(data,"category"));
        if(row!=null){
            check(num(row,"available")==1,"请先同步在售商品");
            check(!data.containsKey("category")||cat.equals(row.get("category")),"商品与登记类目不一致");
            return str(row,"category");
        }
        // Only a backend with a managed local catalog can attest its own stock snapshot.
        check(d.one("SELECT 1 FROM members WHERE site=? AND product_path IS NOT NULL AND kind='ADVERTISER'",site)!=null,"请先同步在售商品");
        check(Delivery.categories.contains(cat),"商品类目无效");
        if(data.containsKey("catalogRevision")){
            long rev=num(data,"catalogRevision");
            check(rev>0&&rev<=System.currentTimeMillis()+60000,"目录版本无效");
            d.update("""
                INSERT INTO signal_catalog(site,product_id,category,revision,available) VALUES(?,?,?,?,1)
                ON DUPLICATE KEY UPDATE category=IF(revision<?,?,category), available=IF(revision<?,1,available),revision=GREATEST(revision,?)
                """,site,id,cat,rev,rev,cat,rev,rev);
        }
        var local=d.one("SELECT category,available FROM signal_catalog WHERE site=? AND product_id=? FOR SHARE",site,id);
        if(local==null) // Pre-upgrade events must match a live campaign, not just a valid category.
            check(d.one("SELECT 1 FROM campaigns WHERE advertiser=? AND productId=? AND category=? AND status='APPROVED'",site,id,cat)!=null,"商品未经登记");
        else check(num(local,"available")==1&&cat.equals(local.get("category")),"商品已下架或类目不匹配");
        return cat;
    }
    Object offline(Map<String,Object> data)throws Exception{
        long pid=num(data,"productId");
        check(pid>0,"商品编号无效");
        d.begin();
        if(d.one("SELECT 1 FROM members WHERE site=? AND product_path IS NOT NULL",site)!=null){
            var revision=data.containsKey("catalogRevision")?num(data,"catalogRevision"):System.currentTimeMillis();
            check(revision>0&&revision<=System.currentTimeMillis()+60000,"目录版本无效");
            d.update("""
                INSERT INTO signal_catalog(site,product_id,category,revision,available) VALUES(?,?,'',?,0)
                ON DUPLICATE KEY UPDATE available=IF(revision<=?,0,available),revision=GREATEST(revision,?)
                """,site,pid,revision,revision,revision);
        }else d.update("UPDATE catalog_items SET available=0 WHERE site=? AND product_id=?",site,pid);
        int n=d.update("UPDATE campaigns SET status='PAUSED',reason='商品下架' WHERE advertiser=? AND productId=? AND status IN ('APPROVED','PENDING')",site,pid);
        d.commit();
        return obj("count",n);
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
        boolean own=d.c.getAutoCommit();
        if(own)d.begin();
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
        if(own)d.commit();return obj("productId",id,"revision",rev,"category",cat,"available",live==1);
    }
    Object list()throws Exception{
        return obj("items",d.list("SELECT i.product_id productId,s.sku,i.category,i.title,i.landing,i.available,i.revision FROM catalog_items i LEFT JOIN sku_mapping s ON i.product_id=s.id AND i.site=s.site WHERE i.site=? ORDER BY product_id",site));
    }
}
