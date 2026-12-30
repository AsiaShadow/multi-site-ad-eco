package eco;

import java.util.*;

import java.math.BigDecimal;
import java.time.LocalDate;
import static eco.Util.*;
import static eco.ApiError.*;

final class Delivery {
    private final Dao db;
    private final String site;
    private final Map<String,Object> data;
    static final Set<String> categories=Set.of("sports","audio","camera","outdoor");
    Delivery(Dao db,String site,Map<String,Object> data){this.db=db;this.site=site;this.data=data;}
    static long money(Map<String,Object> m,String k){
        var value=new BigDecimal(field(m,k,14));
        check(value.scale()<=2&&value.signum()>0&&value.compareTo(BigDecimal.valueOf(10000000))<=0,"金额应在 0.01 至 1000 万元之间，最多两位小数");
        return value.movePointRight(6).longValueExact();
    }
    static long rate(Map<String,Object> row){
        return num(row,"price")/("CPC".equals(row.get("mode"))?1:1000);
    }
    static Map<String,Object> format(Map<String,Object> c){
        for(String k:List.of("price","budget","daily","spent","today"))if(c.get(k)!=null)c.put(k,BigDecimal.valueOf(num(c,k),6));
        return c;
    }
    static final String DAILY="(SELECT COALESCE(SUM(amount),0) FROM ledger WHERE campaign=c.id AND created>=CURDATE()) today";
    static List<Map<String,Object>> plans(Dao d,String tenant)throws Exception{
        var rows=d.list("SELECT c.*,"+DAILY+" FROM campaigns c WHERE (?='' OR c.advertiser=?) ORDER BY id DESC",tenant,tenant);
        rows.forEach(Delivery::format);
        return rows;
    }
    private void validateImage(String img){
        check(img.length()<=1500000&&(img.matches("/[a-z0-9_]+/images/[a-zA-Z0-9_.-]+")||img.startsWith("https://")||img.startsWith("http://")||img.matches("^data:image/(png|webp|jpeg);base64,[a-zA-Z0-9+/=]+$")),"素材格式不支持");
    }
    Object create()throws Exception{
        var key=digest(site+"|"+field(data,"requestId",80));
        var member=db.one("SELECT product_path FROM members WHERE site=? AND kind='ADVERTISER' AND status='ACTIVE'",site);
        permit(member!=null);
        String landing=member.get("product_path")!=null?null:LandingPolicy.validate(db,site,field(data,"landing",500));
        String title=field(data,"title",90),img=field(data,"image",1500000),cat=new CatalogDao(db,site).category(field(data,"category",64)),mode=field(data,"mode",6);
        check(categories.contains(cat)&&Set.of("CPC","VCPM").contains(mode),"请检查类目和计费方式");
        var product=db.one("SELECT * FROM catalog_items WHERE site=? AND product_id=?",site,num(data,"productId"));
        if(product!=null)check(num(product,"available")==1&&cat.equals(product.get("category"))&&Objects.equals(landing,product.get("landing")),"请使用最新在售商品和已登记地址");
        String vertical=str(data,"reelsImage");
        validateImage(img);
        if(!vertical.isEmpty())validateImage(vertical);
        long price=money(data,"price"),budget=money(data,"budget"),daily=money(data,"daily");
        check(num(data,"productId")>0&&daily<=budget&&daily>=price/(mode.equals("CPC")?1:1000),"请检查商品、日限额和总预算");
        var media=str(data,"media");if(media.isEmpty())media="all";
        check(media.equals("all")||db.one("SELECT 1 FROM slots s JOIN members m ON s.site=m.site WHERE s.site=? AND m.kind='PUBLISHER' AND "+PublisherSites.ACTIVE,media)!=null,"媒体无效");
        String start=str(data,"startDate"),end=str(data,"endDate");
        if(!start.isEmpty()&&!end.isEmpty())check(!LocalDate.parse(start).isAfter(LocalDate.parse(end)),"结束日期早于开始日期");
        db.update("INSERT INTO campaigns(advertiser,landing,requestId,productId,title,image,reelsImage,category,mode,price,budget,daily,media,startDate,endDate) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE id=id",site,landing,key,data.get("productId"),title,img,vertical,cat,mode,price,budget,daily,media,start.isEmpty()?null:start,end.isEmpty()?null:end);
        return format(db.one("SELECT * FROM campaigns WHERE requestId=?",key));
    }
    Object process(String path)throws Exception{
        var member=db.one("SELECT m.* FROM members m WHERE m.site=? AND "+PublisherSites.ACTIVE,site);
        var grants=new Grants(db,site,str(data,"subject"));
        if(path.equals("erase"))return grants.erase(data);
        if(path.equals("privacy")&&"revoke".equals(str(data,"action")))return new Grants(db,site,str(data,"ref")).change(data);
        if(member==null&&path.equals("ad-requests"))return null;
        permit(member!=null);
        if(path.equals("check")){
            permit("PUBLISHER".equals(member.get("kind")));
            var slot=field(data,"slot",32);
            var config=db.one("SELECT * FROM slots WHERE site=? AND code=? AND enabled=1",site,slot);
            check(config!=null,"广告位未启用或不属于此站点");
            return obj("ok",true,"site",site,"slot",slot,"format",config.get("layout")==null?member.get("creative_format"):config.get("layout"),"width",config.get("width_px"),"height",config.get("height_px"));
        }
        if(path.equals("privacy"))return new Grants(db,site,str(data,"ref")).change(data);
        var catalog=new CatalogDao(db,site);
        if(path.equals("category-mappings"))return catalog.mapping(data);
        if("ADVERTISER".equals(member.get("kind"))){
            return switch(path){
                case "list" -> plans(db,site);
                case "campaigns" -> create();
                case "offline" -> obj("count",db.update("UPDATE campaigns SET status='PAUSED',reason='商品下架' WHERE advertiser=? AND productId=? AND status IN ('APPROVED','PENDING')",site,num(data,"productId")));
                case "behaviors" -> grants.report(data);
                case "attributions" -> AttributionDao.verify(db,site,data);
                case "products" -> catalog.product(data);
                case "catalog" -> catalog.list();
                default -> throw new ApiError(404,"未知接口");
            };
        }
        if(path.equals("ad-requests")&&db.one("SELECT 1 FROM partners WHERE site=? AND checked_at IS NULL",site)!=null)return null;
        return switch(path){
            case "ad-requests" -> choose(grants.current(),"VERTICAL".equals(member.get("creative_format")));
            case "ad-events" -> new SettlementService(db,site,data).record();
            default -> throw new ApiError(404,"未知接口");
        };
    }
    static final String SCORE="SUM(weight*POW(0.5,TIMESTAMPDIFF(SECOND,created,NOW())/86400))";
    private Object choose(long uid,boolean portrait)throws Exception{
        String slot=field(data,"slot",32);
        var config=db.one("""
            SELECT s.layout,m.share,m.share_version,COALESCE(m.publisher_site,m.site) payee
            FROM slots s JOIN members m ON s.site=m.site WHERE s.code=? AND s.site=? AND s.enabled=1
            """,slot,site);
        if(config==null)return null;
        if(config.get("layout")!=null)portrait="VERTICAL".equals(config.get("layout"));
        String interest=str(data,"interest"),context=str(data,"context");
        if(data.get("context") instanceof Map<?,?> ctx)context=Objects.toString(ctx.get("category"),"");
        var catalog=new CatalogDao(db,site);
        context=catalog.category(context);interest=catalog.category(interest);
        var delivery=new DeliveryDao(db,site);
        var row=delivery.candidate(uid,interest,context);
        String raw=token(),receipt=token();
        int tier=row==null?-1:(int)num(row,"tier");
        String match=switch(tier){
            case 4 -> "LINKED_PRODUCT";case 3 -> "LINKED_CATEGORY";case 2 -> "SITE_INTEREST";
            case 1 -> "CONTEXT";case 0 -> "GENERAL";default -> "NO_FILL";
        };
        long id=delivery.snapshot(uid,slot,row,config,raw,receipt,match);
        if(row==null)return null;
        boolean matched=tier>=2;
        String topic=switch(str(row,"category")){
            case "sports" -> "运动跑步";
            case "camera" -> "摄影器材";
            case "audio" -> "音频设备";
            default -> "户外露营";
        };
        var creative=portrait&&!str(row,"reelsImage").isBlank()?row.get("reelsImage"):row.get("image");
        String reason=switch(tier){
            case 4 -> "来自已授权的商品浏览兴趣 · "+topic;
            case 3 -> "来自已授权的"+topic+"兴趣";
            case 2 -> "基于本站的"+topic+"兴趣";
            case 1 -> "与当前页面主题有关";
            default -> "品牌推广 · 非个性化推荐";
        };
        String url=row.get("product_path")==null?str(row,"landing"):
            str(row,"product_path")+row.get("productId")+"?ad_click_id="+id+"."+receipt+"&from="+site;
        return obj("matched",matched,"matchType",match,"reason",reason,"title",row.get("title"),"image",creative,"url",url,
            "token",raw,"category",row.get("category"),"brand",row.get("brand"),"requestId",id);
    }
}
