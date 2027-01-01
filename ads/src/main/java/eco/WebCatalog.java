package eco;

import java.util.*;
import static eco.Util.*;
import static eco.ApiError.*;

/** Owner console only. No API keys, identity signals or attribution grants are created here. */
final class WebCatalog {
    private static final Set<String> FIELDS=Set.of("sku","title","category","landing","available");

    static boolean eligible(Dao d,long uid,String site,Map<String,Object> plan)throws Exception{
        if(!"BROAD".equals(str(plan,"policy"))||!str(plan,"productId").matches("[0-9]{1,16}"))return false;
        return d.one("""
            SELECT 1 FROM commerce_sites a JOIN partners p ON p.site=a.site AND p.origin=a.origin
            JOIN members m ON m.site=a.site AND m.kind='ADVERTISER' AND m.status='ACTIVE'
            JOIN site_policy sp ON sp.site=m.site AND sp.channel IN ('DUAL','V3_ONLY') AND sp.advertising=1 AND sp.catalog=1
            JOIN web_catalog w ON w.site=m.site
            JOIN catalog_items i ON i.site=w.site AND i.product_id=w.product_id AND i.revision=w.revision AND i.available=1
            WHERE a.site=? AND m.owner_id=? AND i.product_id=? AND BINARY i.landing=BINARY ? AND i.category=? FOR UPDATE
            """,site,uid,num(plan,"productId"),str(plan,"landing"),str(plan,"category"))!=null;
    }

    @SuppressWarnings("unchecked")
    static Object run(Dao d,long uid,String site,Map<String,Object> input)throws Exception{
        permit(CommerceIntake.owner(d,uid,site));
        permit(d.one("SELECT 1 FROM site_policy WHERE site=? AND channel IN ('DUAL','V3_ONLY') AND catalog=1 FOR UPDATE",site)!=null);
        check(Set.of("site","rows","confirm").containsAll(input.keySet())&&site.equals(str(input,"site")),"请检查站点和导入字段");
        check(input.get("rows") instanceof List<?>,"请添加商品");
        List<?> rows=(List<?>)input.get("rows");
        check(!rows.isEmpty()&&rows.size()<=100,"每次请提交 1 至 100 个商品");
        var origin=str(d.one("SELECT origin FROM commerce_sites WHERE site=?",site),"origin");
        var errors=new ArrayList<Map<String,Object>>();
        var preview=new ArrayList<Map<String,Object>>();
        var seen=new HashSet<String>();
        int added=0,changed=0,disabled=0,unchanged=0,line=0;
        for(Object raw:rows){
            line++;
            try{
                check(raw instanceof Map<?,?>,"需填写商品信息");
                var row=(Map<String,Object>)raw;
                check(row.keySet().equals(FIELDS)&&row.get("available") instanceof Boolean,"请按模板填写五列，状态为在售或下架");
                for(var f:List.of("sku","title","category","landing"))check(row.get(f) instanceof String,"请使用文本填写商品资料");
                String sku=str(row,"sku"),title=str(row,"title"),category=str(row,"category"),landing=str(row,"landing");
                boolean live=Boolean.TRUE.equals(row.get("available"));
                check(sku.matches("[A-Za-z0-9_][A-Za-z0-9._:-]{0,95}"),"商品编号应为 1–96 个英文字母、数字或 . _ : -，首字符使用字母、数字或下划线");
                check(seen.add(sku),"同一批中商品编号不能重复");
                check(!title.isEmpty()&&title.length()<=90&&title.chars().noneMatch(Character::isISOControl),"商品名称应为 1–90 个可见字符");
                check(Delivery.categories.contains(category),"请选择运动、音频、摄影或户外");
                if(landing.startsWith("/"))landing=origin+landing;
                check(landing.length()<=500,"商品链接不能超过 500 个字符");
                LandingPolicy.validate(d,site,landing);
                var old=d.one("""
                    SELECT i.*,w.revision manualRevision FROM sku_mapping s JOIN catalog_items i ON i.site=s.site AND i.product_id=s.id
                    LEFT JOIN web_catalog w ON w.site=i.site AND w.product_id=i.product_id
                    WHERE s.site=? AND s.sku=? FOR UPDATE
                    """,site,sku);
                long revision=old==null?0:num(old,"revision");
                check(old==null||old.get("manualRevision")!=null&&num(old,"manualRevision")==revision,
                    "这个商品由接口同步，请在原商城更新，避免覆盖数据");
                check(old!=null||live,"不能下架尚未登记的商品");
                String result;
                if(old==null){result="新增";added++;}
                else if(title.equals(old.get("title"))&&category.equals(old.get("category"))&&landing.equals(old.get("landing"))&&live==(num(old,"available")==1)){
                    result="无变化";unchanged++;
                }else if(live){result="更新";changed++;}
                else{result="下架";disabled++;}
                preview.add(obj("line",line,"sku",sku,"title",title,"category",category,"landing",landing,
                    "available",live,"revision",revision,"result",result));
            }catch(ApiError e){
                if(e.code!=400)throw e;
                errors.add(obj("line",line,"reason",e.getMessage()));
            }catch(IllegalArgumentException e){errors.add(obj("line",line,"reason","商品链接格式错误"));}
        }
        // Optimistic preview. Rebuild from the authenticated site under row locks before writing any item.
        String stamp=digest(site+"|"+uid+"|"+Json.M.writeValueAsString(preview));
        boolean commit=input.containsKey("confirm");
        if(commit){
            if(!errors.isEmpty()||!stamp.equals(str(input,"confirm")))throw new ApiError(409,"商品或目录已变化，请重新预览");
            var catalog=new CatalogDao(d,site);
            for(var item:preview){
                if("无变化".equals(item.get("result")))continue;
                long id=Commerce.mapped(d,site,str(item,"sku"),true),rev=num(item,"revision")+1;
                var body=new LinkedHashMap<>(item);
                body.put("productId",id);
                body.put("revision",rev);
                catalog.product(body);
                d.update("""
                    INSERT INTO web_catalog(site,product_id,revision,operator_id) VALUES(?,?,?,?)
                    ON DUPLICATE KEY UPDATE revision=?,operator_id=?,updated=NOW(3)
                    """,site,id,rev,uid,rev,uid);
            }
        }
        return obj("applied",commit,"added",added,"changed",changed,"disabled",disabled,"unchanged",unchanged,
            "rows",preview,"errors",errors,"stamp",errors.isEmpty()?stamp:"");
    }
}
