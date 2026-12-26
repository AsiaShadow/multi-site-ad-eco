package eco;

import java.util.*;
import java.sql.SQLException;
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
    static List<Map<String,Object>> plans(Dao d)throws Exception{
        var rows=d.list("SELECT c.*,"+DAILY+" FROM campaigns c ORDER BY id DESC");
        rows.forEach(Delivery::format);
        return rows;
    }
    private void validateImage(String img){
        check(img.length()<=1500000&&(img.startsWith("/mall/")||img.startsWith("https://")||img.startsWith("http://")||img.matches("^data:image/(png|webp|jpeg);base64,[a-zA-Z0-9+/=]+$")),"素材格式不支持");
    }
    Object create()throws Exception{
        var key=field(data,"requestId",80);
        String title=field(data,"title",90),img=field(data,"image",1500000),cat=field(data,"category",16),mode=field(data,"mode",6);
        check(categories.contains(cat)&&Set.of("CPC","VCPM").contains(mode),"请检查类目和计费方式");
        String vertical=str(data,"reelsImage");
        validateImage(img);
        if(!vertical.isEmpty())validateImage(vertical);
        long price=money(data,"price"),budget=money(data,"budget"),daily=money(data,"daily");
        check(num(data,"productId")>0&&daily<=budget&&daily>=price/(mode.equals("CPC")?1:1000),"请检查商品、日限额和总预算");
        var media=str(data,"media");if(media.isEmpty())media="all";
        check(Set.of("all","news","reels").contains(media),"媒体无效");
        String start=str(data,"startDate"),end=str(data,"endDate");
        if(!start.isEmpty()&&!end.isEmpty())check(!LocalDate.parse(start).isAfter(LocalDate.parse(end)),"结束日期早于开始日期");
        db.update("INSERT INTO campaigns(requestId,productId,title,image,reelsImage,category,mode,price,budget,daily,media,startDate,endDate) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE id=id",key,data.get("productId"),title,img,vertical,cat,mode,price,budget,daily,media,start.isEmpty()?null:start,end.isEmpty()?null:end);
        return format(db.one("SELECT * FROM campaigns WHERE requestId=?",key));
    }
    Object process(String path)throws Exception{
        if(path.equals("link-status"))return obj("active",db.one("SELECT 1 FROM identities WHERE site=? AND subject=?",site,str(data,"subject"))!=null);
        if(path.equals("unlink")){
            db.update("DELETE FROM identities WHERE site=? AND subject=?",site,str(data,"subject"));return obj("ok",true);
        }
        var member=db.one("SELECT * FROM members WHERE site=? AND status='ACTIVE'",site);
        if(member==null&&path.equals("ad-requests"))return null;
        permit(member!=null);
        if(path.equals("exchange")){
            db.begin();
            var g=db.one("SELECT * FROM grants_pending WHERE code=? AND site=? AND expires>NOW() FOR UPDATE",digest(field(data,"code",64)),site);
            permit(g!=null);
            db.update("DELETE FROM grants_pending WHERE code=?",g.get("code"));
            var subject=token();
            db.update("INSERT INTO identities(subject,uid,site) VALUES(?,?,?) ON DUPLICATE KEY UPDATE subject=?",subject,g.get("uid"),site,subject);
            db.commit();return obj("subject",subject);
        }
        var person=db.one("SELECT uid FROM identities WHERE subject=? AND site=?",str(data,"subject"),site);
        long uid=person==null?0:num(person,"uid");
        if(site.equals("mall")){
            return switch(path){
                case "list" -> plans(db);
                case "campaigns" -> create();
                case "offline" -> obj("count",db.update("UPDATE campaigns SET status='PAUSED',reason='商品下架' WHERE productId=? AND status IN ('APPROVED','PENDING')",num(data,"productId")));
                case "behaviors" -> behavior(uid);
                default -> throw new ApiError(404,"未知接口");
            };
        }
        return switch(path){
            case "ad-requests" -> choose(uid);
            case "ad-events" -> event();
            default -> throw new ApiError(404,"未知接口");
        };
    }
    private Object behavior(long uid)throws Exception{
        permit(uid!=0);
        String type=field(data,"type",16),cat=field(data,"category",16);
        check(categories.contains(cat)&&Set.of("VIEW","FAVORITE","ADD_CART").contains(type),"行为参数无效");
        long pid=num(data,"productId");
        db.begin();
        db.one("SELECT id FROM users WHERE id=? FOR UPDATE",uid);
        boolean fresh=db.one("SELECT 1 FROM behaviors WHERE uid=? AND product_id=? AND kind=? AND created>NOW()-INTERVAL 30 SECOND",uid,pid,type)==null;
        if(fresh)db.update("INSERT INTO behaviors(event_id,uid,product_id,category,kind,weight) VALUES(?,?,?,?,?,?) ON DUPLICATE KEY UPDATE event_id=event_id",field(data,"eventId",80),uid,pid,cat,type,type.equals("VIEW")?1:3);
        db.commit();return obj("ok",true);
    }
    static final String SCORE="SUM(weight*POW(0.5,TIMESTAMPDIFF(SECOND,created,NOW())/86400))";
    private Object choose(long uid)throws Exception{
        String slot=field(data,"slot",32);
        if(db.one("SELECT 1 FROM slots WHERE code=? AND site=? AND enabled=1",slot,site)==null)return null;
        var wallet=db.one("SELECT balance FROM members WHERE site='mall' AND status='ACTIVE'");
        var row=wallet==null?null:db.one("""
            SELECT c.*,COALESCE(p.score,0) score,
            (SELECT COUNT(*) FROM requests r JOIN events e ON e.request_id=r.id AND e.kind='VIEWABLE'
             WHERE r.uid=? AND r.site=? AND r.campaign=c.id AND r.created>=CURDATE()) freq,
            (SELECT COALESCE(SUM(amount),0) FROM ledger WHERE campaign=c.id AND created>=CURDATE()) today,
            IF(c.mode='CPC',c.price,c.price DIV 1000) cost
            FROM campaigns c LEFT JOIN
            (SELECT category,SUM(weight*POW(0.5,TIMESTAMPDIFF(MICROSECOND,created,NOW(3))/86400000000)) score
             FROM behaviors WHERE uid=? AND created>NOW()-INTERVAL 14 DAY GROUP BY category) p ON p.category=c.category
            WHERE c.status='APPROVED' AND c.media IN ('all',?) AND (startDate IS NULL OR startDate<=CURDATE())
            AND (endDate IS NULL OR endDate>=CURDATE())
            HAVING cost<=? AND spent+cost<=budget AND today+cost<=daily AND (freq<3 OR ?=0)
            ORDER BY score DESC, (c.productId=(SELECT product_id FROM behaviors WHERE uid=? AND created>NOW()-INTERVAL 14 DAY ORDER BY created DESC LIMIT 1)) DESC,
              freq ASC,c.id ASC LIMIT 1
            """,uid,site,uid,site,wallet.get("balance"),uid,uid);
        String raw=token();
        String why=row==null?"没有符合预算和投放条件的广告":Double.parseDouble(str(row,"score"))>0?"兴趣匹配 · "+row.get("category"):"通投 · 无对应兴趣";
        long id=db.insert("INSERT INTO requests(token_hash,uid,site,slot,campaign,reason) VALUES(?,?,?,?,?,?)",digest(raw),uid,site,slot,row==null?null:row.get("id"),why);
        if(row==null)return null;
        boolean matched=Double.parseDouble(str(row,"score"))>0;
        String topic=switch(str(row,"category")){
            case "sports" -> "运动跑步";
            case "camera" -> "摄影器材";
            case "audio" -> "音频设备";
            default -> "户外露营";
        };
        var creative=site.equals("reels")&&!str(row,"reelsImage").isBlank()?row.get("reelsImage"):row.get("image");
        return obj("matched",matched,"reason",matched?"基于近期的"+topic+"偏好推荐":"品牌推广 · 非个性化推荐","title",row.get("title"),"image",creative,"url","/mall/#/product/"+row.get("productId")+"?ad_click_id="+id+"&from="+site,
            "token",raw,"category",row.get("category"),"brand","星选商城","requestId",id);
    }
    private Object event()throws Exception{
        String type=field(data,"type",12);
        check(Set.of("DISPLAY","VIEWABLE","CLICK").contains(type),"无效事件");
        db.begin();
        var r=db.one("SELECT *,TIMESTAMPDIFF(MICROSECOND,created,NOW(3)) age_us FROM requests WHERE site=? AND token_hash=? AND created>NOW()-INTERVAL 15 MINUTE FOR UPDATE",site,digest(field(data,"token",64)));
        permit(r!=null&&r.get("campaign")!=null);
        long id=num(r,"id");
        if(db.one("SELECT 1 FROM events WHERE request_id=? AND kind=?",id,type)!=null)return obj("duplicate",true);
        if(type.equals("VIEWABLE"))check(num(r,"age_us")>=1000000,"可见时长不足");
        db.update("INSERT INTO events(request_id,kind) VALUES(?,?)",id,type);
        long amount=0;
        if(!type.equals("DISPLAY")){
            var c=db.one("SELECT *,"+DAILY+" FROM campaigns c WHERE c.id=? FOR UPDATE",r.get("campaign"));
            boolean bill=type.equals(c.get("mode").equals("CPC")?"CLICK":"VIEWABLE");
            if(bill){
                // Serialize all charges for this campaign before re-reading today's ledger.
                long today=num(db.one("SELECT COALESCE(SUM(amount),0) total FROM ledger WHERE campaign=? AND created>=CURDATE()",c.get("id")),"total");
                long cost=rate(c);
                var publisher=db.one("SELECT share FROM members WHERE site=? AND status='ACTIVE' FOR UPDATE",site);
                if(publisher!=null&&c.get("status").equals("APPROVED")&&num(c,"spent")+cost<=num(c,"budget")&&today+cost<=num(c,"daily")&&
                    db.update("UPDATE members SET balance=balance-? WHERE site='mall' AND status='ACTIVE' AND balance>=?",cost,cost)==1){
                    long income=cost*num(publisher,"share")/100;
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