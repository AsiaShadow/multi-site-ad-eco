package eco;

import java.util.*;
import static eco.ApiError.*;
import static eco.Util.*;

/** Rule evaluation is pure. Only an explicit administrator decision changes the active revision. */
final class BillingRules {
    static final int CLICKS=6, VIEWS=60;
    record Threshold(long revision,int clicks,int views){
        int limit(String kind){return "CLICK".equals(kind)?clicks:views;}
        Map<String,Object> fields(){return obj("revision",revision,"clicks",clicks,"views",views);}
    }
    private static final Threshold DEFAULT=new Threshold(0,CLICKS,VIEWS);
    private static Threshold from(Map<String,Object> row){
        return row==null?DEFAULT:new Threshold(num(row,"revision"),(int)num(row,"clicks"),(int)num(row,"views"));
    }
    static Threshold active(Dao d,String site,String slot)throws Exception{
        return from(d.one("""
            SELECT revision,click_limit clicks,view_limit views FROM billing_rules
             WHERE site=? AND slot=? AND phase='ACTIVE' ORDER BY revision DESC LIMIT 1
            """,site,slot));
    }
    static void sample(Dao d,String site,String slot,long id,String kind,long recent,boolean stopped,Threshold rule)throws Exception{
        d.update("""
            INSERT INTO billing_samples(request_id,site,slot,media_type,event_kind,recent_events,threshold_used,rule_revision,stopped)
              SELECT ?,?,?,COALESCE(media_type,'其他'),?,?,?,?,? FROM members WHERE site=?
            """,id,site,slot,kind,recent,rule.limit(kind),rule.revision(),stopped?1:0,site);
    }
    private static Map<String,Object> inspectSlot(Dao d,String site,String slot,boolean lock)throws Exception{
        var row=d.one("""
            SELECT s.code,m.media_type mediaType FROM slots s JOIN members m USING(site)
             WHERE s.site=? AND s.code=? AND m.kind='PUBLISHER'
            """+(lock?" FOR UPDATE":""),site,slot);
        check(row!=null,"请选择有效广告位");
        return row;
    }
    private static Threshold proposed(Map<String,Object> body,long revision){
        long clicks=num(body,"clicks"),views=num(body,"views");
        check(clicks>=2&&clicks<=12&&views>=20&&views<=120,"10 秒内点击阈值允许 2 至 12，可见曝光允许 20 至 120");
        return new Threshold(revision,(int)clicks,(int)views);
    }
    private static List<Map<String,Object>> history(Dao d,String site,String slot)throws Exception{
        return d.list("""
            SELECT revision,click_limit clicks,view_limit views,phase,origin_revision sourceRevision,created,activated,reason
            FROM billing_rules WHERE site=? AND slot=? ORDER BY revision DESC LIMIT 30
            """,site,slot);
    }
    static Object load(Dao d,String site,String slot)throws Exception{
        var detail=inspectSlot(d,site,slot,false);
        var versions=history(d,site,slot);
        return obj("active",active(d,site,slot).fields(),"history",versions,"mediaType",detail.get("mediaType"),
            "version",versions.isEmpty()?0:num(versions.get(0),"revision"));
    }
    private static void compare(List<Map<String,Object>> samples,String ref,String kind,long count,boolean stopped,String label,
                                String origin,Threshold before,Threshold after){
        boolean current=stopped||count>before.limit(kind),candidate=stopped||count>after.limit(kind);
        samples.add(obj("ref",ref,"kind",kind,"count",count,"stopped",stopped,"label",label,"source",origin,
            "before",current,"after",candidate,"changed",current!=candidate,
            "beforeFalsePositive",current&&label.equals("NORMAL"),"afterFalsePositive",candidate&&label.equals("NORMAL"),
            "missed",!candidate&&label.equals("INVALID")));
    }
    private static Object replay(Dao d,String site,String slot,String media,Threshold current,Threshold target,boolean approved)throws Exception{
        // All simulated cases are a fixed local dataset. No ad requests, callbacks, campaigns or ledger writes.
        var samples=new ArrayList<Map<String,Object>>();
        for(int n:new int[]{2,4,6,7,8,10,13})
            compare(samples,"C"+n,"CLICK",n,false,n<=7?"NORMAL":"INVALID","SYNTHETIC",current,target);
        for(int n:new int[]{12,42,58,60,61,70,90,125})
            compare(samples,"V"+n,"VIEWABLE",n,false,n<=61?"NORMAL":"INVALID","SYNTHETIC",current,target);
        compare(samples,"H1","CLICK",1,true,"UNKNOWN","SYNTHETIC",current,target);
        if(approved){
            var rows=d.list("""
                SELECT b.request_id,b.event_kind,b.recent_events,b.stopped,t.phase FROM billing_samples b
                LEFT JOIN traffic_cases t ON t.request_id=b.request_id
                WHERE b.site=? AND b.slot=? AND b.media_type=? AND b.created>NOW(3)-INTERVAL 30 DAY
                ORDER BY b.created DESC,b.request_id DESC LIMIT 200
                """,site,slot,media);
            for(var item:rows){
                String label=switch(str(item,"phase")){case "RELEASED"->"NORMAL";case "INVALID"->"INVALID";default->"UNKNOWN";};
                compare(samples,"#"+num(item,"request_id"),str(item,"event_kind"),num(item,"recent_events"),num(item,"stopped")==1,label,"HISTORIC",current,target);
            }
        }
        return obj("current",current.fields(),"target",target.fields(),"samples",samples,"mediaType",media,
             "changed",samples.stream().filter(x->Boolean.TRUE.equals(x.get("changed"))).count(),
             "oldFalsePositive",samples.stream().filter(x->Boolean.TRUE.equals(x.get("beforeFalsePositive"))).count(),
             "newFalsePositive",samples.stream().filter(x->Boolean.TRUE.equals(x.get("afterFalsePositive"))).count(),
             "misses",samples.stream().filter(x->Boolean.TRUE.equals(x.get("missed"))).count());
    }
    static Object action(Dao d,long uid,Map<String,Object> body)throws Exception{
        String site=field(body,"site",12),slot=field(body,"slot",32),operation=field(body,"operation",16);
        check(Set.of("observe","replay","activate","rollback","discard").contains(operation),"请指定规则操作");
        var info=inspectSlot(d,site,slot,!operation.equals("replay"));
        var versions=history(d,site,slot);
        var now=active(d,site,slot);
        long version=versions.isEmpty()?0:num(versions.get(0),"revision");
        if(version!=num(body,"version")||now.revision()!=num(body,"active"))throw new ApiError(409,"规则状态已改变，请刷新再试");
        var pending=versions.stream().filter(x->"OBSERVING".equals(x.get("phase"))).findFirst().orElse(null);
        if(operation.equals("observe")){
            check(pending==null,"请先处理已保存的观察版本");
            var target=proposed(body,version+1);
            check(now.clicks()!=target.clicks()||now.views()!=target.views(),"请调整至少一个阈值再观察");
            d.update("""
                INSERT INTO billing_rules(site,slot,revision,click_limit,view_limit,phase,created_by,origin_revision)
                  VALUES(?,?,?,?,?,'OBSERVING',?,?)
                """,site,slot,target.revision(),target.clicks(),target.views(),uid,now.revision());
            return replay(d,site,slot,str(info,"mediaType"),now,target,Boolean.TRUE.equals(body.get("approvedSamples")));
        }
        if(operation.equals("replay")){
            check(pending!=null,"请先进入观察期");
            return replay(d,site,slot,str(info,"mediaType"),now,from(pending),Boolean.TRUE.equals(body.get("approvedSamples")));
        }
        if(operation.equals("discard")){
            check(pending!=null,"没有可撤销的观察版本");
            d.update("UPDATE billing_rules SET phase='ARCHIVED',decided_by=?,reason='放弃观察' WHERE site=? AND slot=? AND phase='OBSERVING'",uid,site,slot);
            return obj("ok",true);
        }
        check(Boolean.TRUE.equals(body.get("confirmed")),"请审核差异并确认变更");
        String reason=field(body,"reason",180);
        check(!reason.matches("(?is).*(?:@|https?://|[0-9a-f]{24,}|[0-9]{7,}).*"),"请勿填写个人资料或凭证");
        d.update("UPDATE billing_rules SET phase='ARCHIVED' WHERE site=? AND slot=? AND phase='ACTIVE'",site,slot);
        if(operation.equals("activate")){
            check(pending!=null&&num(pending,"revision")==num(body,"revision"),"观察版本已改变");
            check(d.update("""
                UPDATE billing_rules SET phase='ACTIVE',activated=NOW(3),decided_by=?,reason=?
                  WHERE site=? AND slot=? AND revision=? AND phase='OBSERVING'
                """,uid,reason,site,slot,version)==1,"规则已处理");
        }else{
            check(pending==null,"请先结束观察再回退");
            long ref=num(body,"revision");
            check(ref>=0&&ref<now.revision(),"请选择以前启用过的版本");
            var target=ref==0?DEFAULT:from(versions.stream().filter(x->num(x,"revision")==ref&&x.get("activated")!=null)
                .findFirst().orElseThrow(()->new ApiError(400,"该版本未曾启用")));
            d.update("""
                INSERT INTO billing_rules(site,slot,revision,click_limit,view_limit,phase,created_by,decided_by,activated,origin_revision,reason)
                  VALUES(?,?,?,?,?,'ACTIVE',?,?,NOW(3),?,?)
                """,site,slot,version+1,target.clicks(),target.views(),uid,uid,ref,reason);
        }
        return obj("ok",true);
    }
}
