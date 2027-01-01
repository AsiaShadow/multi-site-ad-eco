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
    static final String REVIEW="SHA2(CONCAT_WS('|',advertiser,productId,COALESCE(landing,''),category,title,SHA2(image,256),SHA2(COALESCE(reelsImage,''),256),media,mode,price,target_policy),256)";
    static final String DAILY="(SELECT COALESCE(SUM(amount),0) FROM ledger WHERE campaign=c.id AND created>=CURDATE()) today";
    static List<Map<String,Object>> plans(Dao d,String tenant)throws Exception{
        var rows=d.list("SELECT c.*,o.store,o.marketplace,o.externalId,"+DAILY+" FROM campaigns c LEFT JOIN offers o ON o.advertiser=c.advertiser AND o.id=c.productId WHERE (?='' OR c.advertiser=?) ORDER BY c.id DESC",tenant,tenant);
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
        boolean merchant=MerchantDao.merchant(db,site);
        if(merchant){
            var fields=new TreeMap<>(data);
            fields.remove("requestId");
            fields.remove("storeId"); // Name is the immutable store identity, the optional id is only a cross-check.
            String fingerprint=digest(Json.M.writeValueAsString(fields));
            db.update("INSERT IGNORE INTO campaign_submissions VALUES(?,?)",key,fingerprint);
            if(!fingerprint.equals(db.one("SELECT form_hash FROM campaign_submissions WHERE request_hash=? FOR UPDATE",key).get("form_hash")))
                throw new ApiError(409,"表单内容已改变，请重新提交");
        }
        String landing=merchant?MerchantDao.resolve(db,site,data):member.get("product_path")!=null?null:LandingPolicy.validate(db,site,field(data,"landing",500));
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
        String policy=str(data,"policy");if(policy.isEmpty())policy="AUTO";
        check(Set.of("AUTO","BROAD","RETARGET").contains(policy)&&(!policy.equals("RETARGET")||!MerchantDao.merchant(db,site)),"投放策略不可用");
        Long previous=data.containsKey("previousId")?num(data,"previousId"):null;
        if(previous!=null)permit(db.one("SELECT 1 FROM campaigns WHERE id=? AND advertiser=?",previous,site)!=null);
        db.update("INSERT INTO campaigns(advertiser,landing,requestId,productId,title,image,reelsImage,category,mode,price,budget,daily,media,startDate,endDate,target_policy,previous_id) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE id=id",site,landing,key,data.get("productId"),title,img,vertical,cat,mode,price,budget,daily,media,start.isEmpty()?null:start,end.isEmpty()?null:end,policy,previous);
        return format(db.one("SELECT * FROM campaigns WHERE requestId=?",key));
    }
    Object process(String path)throws Exception{
        if(path.equals("consents"))return BrowserMatches.consent(db,site,data);
        if(path.equals("ad-requests"))return choose(null);
        var member=db.one("SELECT m.* FROM members m WHERE m.site=? AND "+PublisherSites.ACTIVE,site);
        var grants=new Grants(db,site,str(data,"subject"));
        if(path.equals("erase"))return grants.erase(data);
        if(path.equals("privacy")&&Set.of("revoke","clear","revokeAll","unmeasure").contains(str(data,"action")))return new Grants(db,site,str(data,"ref")).change(data);
        permit(member!=null);
        if(path.equals("health"))return obj("ok",true);
        if(path.equals("check")){
            if("ADVERTISER".equals(member.get("kind"))){
                check(!data.containsKey("slot"),"电商联调无需广告位");
                return obj("ok",true,"site",site,"kind","ADVERTISER","environment",str(data,"environment"),"catalog","v2");
            }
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
                case "offline" -> catalog.offline(data);
                case "signal-proof" -> SignalEvidence.verify(db,site,data);
                case "behaviors" -> data.containsKey("visitor")?BrowserMatches.report(db,site,data):grants.report(data);
                case "checkouts" -> AttributionDao.checkout(db,site,data);
                case "attributions" -> AttributionDao.verify(db,site,data);
                case "products" -> catalog.product(data);
                case "catalog" -> catalog.list();
                default -> throw new ApiError(404,"未知接口");
            };
        }
        return switch(path){
            case "ad-events" -> new SettlementService(db,site,data).record();
            default -> throw new ApiError(404,"未知接口");
        };
    }
    static final String SCORE="SUM(weight*POW(0.5,TIMESTAMPDIFF(SECOND,created,NOW())/86400))";
    /** A server-only grant digest. Raw browser request IDs are never used as grant keys. */
    private String webMatch;
    static Object web(Dao d,String site,String slot,String category,String source,String match)throws Exception{
        var request=new Delivery(d,site,obj("slot",slot,"context",category));
        request.webMatch=match;
        return request.choose(Objects.requireNonNull(source));
    }
    private Object choose(String webSource)throws Exception{
        String slot=field(data,"slot",32);
        var config=db.one("""
            SELECT COALESCE(s.layout,m.creative_format) layout,m.share,m.share_version,
                   COALESCE(m.publisher_site,m.site) payee, addr.ads, addr.mall, p.site partnerSite
            FROM slots s JOIN members m ON s.site=m.site LEFT JOIN partners p ON p.site=m.site
            JOIN site_addresses addr ON addr.id=1
            WHERE s.code=? AND s.site=? AND s.enabled=1 AND m.kind='PUBLISHER'
              AND (p.site IS NULL OR p.checked_at IS NOT NULL OR ?=1) AND
            """+PublisherSites.ACTIVE,slot,site,webSource==null?0:1);
        if(config==null)return null;
        boolean portrait="VERTICAL".equals(config.get("layout"));
        long uid=new Grants(db,site,str(data,"subject")).current();
        String interest=str(data,"interest"),context=str(data,"context");
        if(data.get("context") instanceof Map<?,?> ctx)context=Objects.toString(ctx.get("category"),"");
        var catalog=new CatalogDao(db,site);
        context=catalog.category(context);interest=catalog.category(interest);
        var delivery=new DeliveryDao(db,site);
        boolean own=db.c.getAutoCommit();
        if(own)db.begin();
        var proof=uid==0?BrowserMatches.consume(db,site,"request",data):null;
        if(webSource==null&&uid==0&&proof==null&&!data.containsKey("ticket"))
            webMatch=WebAuto.nativeMatch(db,site,slot,str(data,"requestId"));
        String browser=proof==null?null:proof.browser(),origin=proof==null?null:BrowserMatches.origin(db,site);
        String freq=webMatch!=null?digest("web|"+site+"|"+webMatch):proof==null?null:digest(site+"|"+proof.consent()+"|"+browser);
        long signals=webMatch!=null?1:uid>0?num(db.one("SELECT COUNT(*) n FROM behaviors b JOIN pair_grants g ON g.id=b.uid WHERE b.uid=? AND g.phase='ACTIVE' AND g.expires>NOW() AND b.created>NOW()-INTERVAL 14 DAY",uid),"n"):proof==null?0:num(db.one("""
            SELECT COUNT(*) n FROM source_events e JOIN ad_consents a ON a.id=e.consent AND a.closed=0 AND a.expires>NOW(3)
            JOIN consent_scope s ON s.consent=a.id AND s.target=? AND BINARY s.origin=?
            WHERE e.browser=? AND e.created>NOW()-INTERVAL 14 DAY
            """,site,origin,browser),"n");
        var row=delivery.candidate(uid,interest,context,browser,origin,freq,webSource,webMatch);
        String raw=token(),receipt=token();
        int tier=row==null?-1:(int)num(row,"tier");
        String match=switch(tier){
            case 4 -> "LINKED_PRODUCT";case 3 -> "LINKED_CATEGORY";case 2 -> "SITE_INTEREST";
            case 1 -> "CONTEXT";case 0 -> "GENERAL";default -> "NO_FILL";
        };
        long id=delivery.snapshot(uid,slot,row,config,raw,receipt,match);
        if(freq!=null)db.update("UPDATE requests SET freq_key=? WHERE id=?",freq,id);
        db.update("INSERT INTO match_diagnostics VALUES(?,?,?,?)",id,uid>0?"ACCOUNT":proof==null&&webMatch==null?"NONE":"BROWSER",signals,
            uid==0&&proof==null&&webMatch==null?"NO_PROOF":signals==0?"NO_SHARED_EVENT":tier<3?"NO_ELIGIBLE_PLAN":"");
        if(own)db.commit();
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
        var addresses=new SiteAddressDao(config);
        String url=row.get("product_path")==null?str(row,"landing"):
            addresses.mallOrigin()+str(row,"product_path")+row.get("productId");
        if(row.get("product_path")!=null&&db.one("SELECT 1 FROM site_policy WHERE site=? AND channel<>\'PAUSED\' AND attribution=1",row.get("advertiser"))!=null)
            url+="?ad_click_id="+id+"."+receipt+"&from="+site;
        if(row.get("product_path")==null&&db.update("""
                UPDATE requests r JOIN commerce_access a ON a.site=r.payer
                JOIN site_policy sp ON sp.site=r.payer AND sp.attribution=1 AND sp.channel IN (\'DUAL\',\'V3_ONLY\')
                JOIN catalog_items i ON i.site=r.payer AND i.product_id=? AND i.available=1
                SET r.commerce_epoch=a.epoch WHERE r.id=?
                """,row.get("productId"),id)==1)url+="?ad_click_id="+id+"."+receipt+"&from="+site;
        if(creative instanceof String path&&path.startsWith("/mall/images/"))
            creative=addresses.assetsBase()+path;
        // In a single-origin installation the bundled stores use relative paths. External publishers do not share that origin.
        if(config.get("partnerSite")!=null){
            if(url.startsWith("/mall/"))url=addresses.origins.get("mall")+url;
            if(creative instanceof String path&&path.startsWith("/mall/images/"))creative=addresses.origins.get("mall")+path;
        }
        return obj("matched",matched,"matchType",match,"reason",reason,"title",row.get("title"),"image",creative,"url",url,
            "token",raw,"category",row.get("category"),"brand",row.get("brand"),"requestId",id);
    }
}
