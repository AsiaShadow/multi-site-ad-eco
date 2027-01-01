package eco;

import java.util.*;
import static eco.Util.*;
import static eco.ApiError.*;

/** One lock order for arrival, billing and appeals. Partners may read only their own evidence and moderator replies. */
final class TrafficReviews {
    private static final Set<String> OPEN=Set.of("HELD","APPEALED");
    private static String safe(String message){
        return message.replaceAll("(?i)(https?://|www\\.)\\S+|\\S+@\\S+|[0-9a-f]{24,}|\\d{7,}","[已隐藏]");
    }
    static void load(Dao d,Map<String,Object> out,WorkspaceDao ws,long uid)throws Exception{
        boolean admin="ADMIN".equals(ws.role()),pub="PUBLISHER".equals(ws.role());
        String site=admin?"":str(ws.owner(),"site");
        var cases=d.list("""
            SELECT t.request_id,t.site,t.campaign,t.kind,t.reason,t.phase,t.created,t.reviewed,t.appeal,t.reply,
              IF(?,t.amount*r.share_pct DIV 100,t.amount) amount,IF(?,NULL,r.payer) advertiser,
              IF(?,NULL,h.phase) arrivalState,IF(?,NULL,h.received) receivedAt,COALESCE(s.revision,0) seenRevision
            FROM traffic_cases t JOIN requests r ON r.id=t.request_id JOIN members m ON m.site=t.site
            LEFT JOIN arrival_holds h ON h.request_id=t.request_id
            LEFT JOIN traffic_seen s ON s.request_id=t.request_id AND s.uid=? AND s.side=?
            WHERE ? OR (? AND (m.site=? OR (? AND m.publisher_site=?))) OR (? AND r.payer=?)
            ORDER BY t.request_id DESC LIMIT 300
            """,pub,pub,pub,pub,uid,ws.role(),admin,pub,site,pub&&PublisherSites.manages(ws.owner(),uid),site,ws.role().equals("ADVERTISER"),site);
        out.put("cases",cases);
        if(cases.isEmpty())return;
        var byId=new LinkedHashMap<Long,Map<String,Object>>();
        var history=new HashMap<Long,List<Map<String,Object>>>();
        for(var item:cases){
            long id=num(item,"request_id");
            byId.put(id,item);
            history.put(id,new ArrayList<>());
            item.put("history",history.get(id));
            item.put("revision",1L);
            if(pub){item.remove("advertiser");item.remove("arrivalState");item.remove("receivedAt");}
            if(!admin&&!pub)item.remove("appeal");
            for(String k:List.of("reply","appeal"))if(item.get(k)!=null)item.put(k,safe(str(item,k)));
        }
        // Only numeric primary keys from our scoped SELECT enter the IN clause.
        var ids=String.join(",",byId.keySet().stream().map(String::valueOf).toList());
        for(var point:d.list("SELECT request_id,revision,side,action,note,created FROM traffic_history WHERE request_id IN ("+ids+") ORDER BY request_id,revision")){
            long id=num(point,"request_id");
            var item=byId.get(id);
            item.put("revision",point.get("revision"));
            item.put("lastAction",point.get("action"));
            item.put("lastSide",point.get("side"));
            item.put("unread",!admin&&"ADMIN".equals(point.get("side"))&&num(point,"revision")>num(item,"seenRevision"));
            point.remove("request_id");
            boolean permitted=admin||"ADMIN".equals(point.get("side"))||ws.role().equals(str(point,"side"));
            point.put("note",permitted?safe(str(point,"note")):"对方已提交说明，内容仅审核人员可见");
            history.get(id).add(point);
            // Legacy cards store only a publisher appeal. Never return the other party's note.
            item.remove("appeal");
            item.remove("reply");
        }
    }
    static Object change(Dao d,WorkspaceDao ws,long uid,Map<String,Object> input)throws Exception{
        long id=num(input,"id");
        var request=d.one("SELECT id,payer FROM requests WHERE id=? FOR UPDATE",id);
        var row=d.one("SELECT * FROM traffic_cases WHERE request_id=? FOR UPDATE",id);
        permit(row!=null&&request!=null);
        boolean admin=ws.role().equals("ADMIN"),pub=ws.role().equals("PUBLISHER");
        if(pub)PublisherSites.writable(d,ws.owner(),uid,str(row,"site"));
        else if(!admin)permit(ws.role().equals("ADVERTISER")&&str(request,"payer").equals(str(ws.owner(),"site")));
        if(!admin&&"SEEN".equals(str(input,"phase"))){
            long seen=num(input,"revision");
            permit(d.one("SELECT 1 FROM traffic_history WHERE request_id=? AND revision=? AND side='ADMIN'",id,seen)!=null);
            d.update("INSERT INTO traffic_seen VALUES(?,?,?,?) ON DUPLICATE KEY UPDATE revision=GREATEST(revision,?)",id,uid,ws.role(),seen,seen);
            return obj("ok",true);
        }
        check(OPEN.contains(str(row,"phase")),"该事件已处理");
        String reason=safe(field(input,"reason",300));
        check(reason.length()<=300&&!reason.contains("[已隐藏]")&&reason.chars().noneMatch(Character::isISOControl),
              "请仅说明业务情况，去掉网址、联系方式、密钥或订单号");
        var last=d.one("SELECT revision,action,side FROM traffic_history WHERE request_id=? ORDER BY revision DESC LIMIT 1 FOR UPDATE",id);
        long version=last==null?1:num(last,"revision");
        if(!input.containsKey("revision")||version!=num(input,"revision"))throw new ApiError(409,"复核记录已更新，请刷新后重试");
        String action=field(input,"phase",16);
        String arrival="NONE";
        if(admin){
            check(Set.of("RELEASED","INVALID","MORE").contains(action),"请选择处理方式");
            if(action.equals("MORE")){
                check(last==null||!"MORE".equals(last.get("action")),"已请求补充资料");
                d.update("UPDATE traffic_cases SET phase='APPEALED',reply=? WHERE request_id=?",reason,id);
            }else{
                if(action.equals("RELEASED"))SettlementService.release(d,row);
                arrival=AttributionDao.resolve(d,id,action.equals("RELEASED"));
                d.update("UPDATE traffic_cases SET phase=?,reply=?,reviewed=NOW(3) WHERE request_id=?",action,reason,id);
            }
        }else{
            permit("APPEALED".equals(action));
            check(last==null||!ws.role().equals(last.get("side")),"请等待审核人员回复");
            d.update("UPDATE traffic_cases SET phase='APPEALED',appeal=IF(?, ?, appeal) WHERE request_id=?",pub,reason,id);
        }
        d.update("""
           INSERT INTO traffic_history(request_id,revision,actor,side,action,note) VALUES(?,?,?,?,?,?)
           """,id,version+1,uid,ws.role(),action,reason);
        return obj("ok",true,"revision",version+1,"arrival",arrival);
    }
}
