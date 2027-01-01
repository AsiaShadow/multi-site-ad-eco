package eco;

import java.util.*;
import java.io.IOException;
import java.sql.*;
import static eco.Util.*;
import static eco.ApiError.*;

/** Local choices remain enforceable when the central platform is unreachable. */
public final class PrivacyQueue {
    static final Set<String> CONTROLS=Set.of("privacy","consents","erase","recommend");
    private static final Set<String> RIGHTS=Set.of("revoke","clear","revokeAll","unmeasure");
    static boolean pending(Dao d,long uid)throws SQLException{
        return uid>0 && d.one("SELECT 1 FROM privacy_tasks WHERE uid=? AND done IS NULL LIMIT 1",uid)!=null;
    }
    static long enqueue(Dao d,long uid,String action,Map<?,?> message)throws Exception{
        long id=d.insert("INSERT INTO outbox(message,due) VALUES(?,NOW()+INTERVAL 8 SECOND)",Json.M.writeValueAsString(message));
        d.update("INSERT INTO privacy_tasks(uid,outbox_id,action) VALUES(?,?,?)",uid,id,action);
        return id;
    }
    static void finish(Dao d,Object id)throws Exception{
        d.begin();
        d.update("UPDATE privacy_tasks SET done=NOW(3) WHERE outbox_id=? AND done IS NULL",id);
        d.update("DELETE FROM outbox WHERE id=?",id);
        d.commit();
    }
    public static String receipt(Connection c,long uid)throws SQLException{
        if(uid<=0)return "";
        try(var q=c.prepareStatement("""
            SELECT measurement FROM privacy_choices WHERE uid=? AND measurement IS NOT NULL AND expires>NOW(3)
            AND NOT EXISTS(SELECT 1 FROM privacy_tasks WHERE uid=? AND done IS NULL) FOR SHARE
            """)){
            q.setLong(1,uid);q.setLong(2,uid);
            try(var r=q.executeQuery()){return r.next()?r.getString(1):"";}
        }
    }
    static boolean allowed(Dao d,Map<String,Object> m)throws Exception{
        String route=str(m,"route");
        if(route.equals("behaviors")){
            var p=d.one("SELECT uid FROM local_preferences WHERE ref_id=?",str(m,"subject"));
            return p!=null&&!pending(d,num(p,"uid"));
        }
        if(route.equals("checkouts")&&m.containsKey("measurementReceipt"))
            return d.one("SELECT 1 FROM privacy_choices WHERE measurement=? AND expires>NOW(3)",str(m,"measurementReceipt"))!=null;
        return true;
    }
    private static Map<String,Object> send(Map<String,Object> msg)throws Exception{
        var result=HubClient.post("privacy",msg);
        if(result.statusCode()>=500)throw new IOException();
        if(result.statusCode()!=200)throw new ApiError(result.statusCode(),
            result.statusCode()==400?"请检查已有授权，撤销后再重试":"授权已过期或被使用，请刷新");
        return Json.parse(result.body());
    }
    static Map<String,Object> change(Dao d,long uid,String name,String ref,Map<String,Object> input)throws Exception{
        String action=field(input,"action",16);
        permit(Set.of("status","interest","measurement","start","connect","issue","claim","confirm","revoke","clear","revokeAll").contains(action));
        if(Set.of("connect","start","revokeAll","measurement").contains(action))permit(name.equals(str(input,"expectedAccount")));
        if(action.equals("measurement")||action.equals("interest")){
            check(input.get("value") instanceof Boolean,"请选择开启或关闭");
            boolean value=Boolean.TRUE.equals(input.get("value"));
            if(action.equals("measurement")){
                permit(Db.site.equals("mall"));
                action=value?"measure":"unmeasure";
            }else{
                permit(!Db.site.equals("mall"));
                d.begin();
                d.update("UPDATE local_preferences SET ad_interest=? WHERE uid=?",value?1:0,uid);
                d.update("INSERT INTO privacy_tasks(uid,action,done) VALUES(?,?,NOW(3))",uid,value?"interestOn":"interestOff");
                d.commit();action="status";
            }
        }
        boolean right=RIGHTS.contains(action);
        if(!right&&!"status".equals(action)&&pending(d,uid))throw new ApiError(409,"撤回或删除正在同步，请稍后重试");
        var msg=obj("ref",ref,"action",action);
        // Copy exactly the fields required for this operation, especially for persistent retries.
        switch(action){
            case "start" -> {if(input.containsKey("source"))msg.put("source",field(input,"source",12));}
            case "issue" -> msg.put("target",field(input,"target",12));
            case "claim" -> msg.put("code",field(input,"code",12));
            case "connect" -> {msg.put("target",field(input,"target",12));msg.put("ticket",field(input,"ticket",64));}
            case "confirm","clear","revoke" -> msg.put("id",num(input,"id"));
        }
        long id=0;
        if(right){
            if(action.equals("clear")||action.equals("revoke"))check(num(msg,"id")>0,"无效授权");
            d.begin();
            if(action.equals("unmeasure")){
                d.update("""
                    DELETE FROM outbox WHERE message->>'$.route'='checkouts' AND message->>'$.measurementReceipt'=
                    (SELECT measurement FROM privacy_choices WHERE uid=?)
                    """,uid);
                d.update("UPDATE privacy_choices SET measurement=NULL,expires=NULL,updated=NOW(3) WHERE uid=?",uid);
                d.update("UPDATE ad_click_visits SET user_id=0 WHERE user_id=?",uid);
            }else{
                msg.put("operationId",token());msg.put("through",System.currentTimeMillis());
            }
            var queued=new LinkedHashMap<>(msg);queued.put("route","privacy");
            id=enqueue(d,uid,action,queued);
            d.commit();
        }
        Map<String,Object> status=null;
        try{
            status=send(msg);
            if(right)finish(d,id);
            if(action.equals("measure")){
                d.begin();
                d.update("""
                    INSERT INTO privacy_choices(uid,measurement,expires) VALUES(?,?,?)
                    ON DUPLICATE KEY UPDATE measurement=VALUES(measurement),expires=VALUES(expires),updated=NOW(3)
                    """,uid,field(status,"measurementReceipt",64),status.get("expires"));
                d.update("INSERT INTO privacy_tasks(uid,action,done) VALUES(?,'measure',NOW(3))",uid);
                d.commit();
            }
            if(action.equals("measure")||action.equals("unmeasure"))status=send(obj("action","status","ref",ref));
        }catch(ApiError e){
            if(right)finish(d,id);
            if(!action.equals("status")&&!action.equals("unmeasure"))throw e;
            status=null;
        }catch(IOException e){
            if(!right&&!action.equals("status"))throw new ApiError(503,"广告平台暂不可用，授权未开启");
        }
        if(status==null)status=obj("peers",Map.of(),"options",List.of(),"items",List.of(),"linked",false,"offline",true);
        status.remove("measurementReceipt");
        var choice=d.one("SELECT expires FROM privacy_choices WHERE uid=? AND expires>NOW(3) AND measurement IS NOT NULL",uid);
        var tasks=d.list("""
            SELECT t.id,t.action,t.created,t.done,COALESCE(o.attempts,0) attempts,
            IF(t.done IS NULL AND t.created<NOW()-INTERVAL 1 DAY,1,0) overdue
            FROM privacy_tasks t LEFT JOIN outbox o ON o.id=t.outbox_id
            WHERE uid=? ORDER BY t.done IS NULL DESC,t.id DESC LIMIT 5
            """,uid);
        boolean pending=pending(d,uid);
        if(pending)status.put("linked",false);
        status.put("pending",pending);
        status.put("tasks",tasks);
        status.put("measurement",choice!=null);
        status.put("measurementExpires",choice==null?null:choice.get("expires"));
        status.put("accountName",name);
        status.put("interest",num(Activity.prefs(d,uid),"ad_interest")==1);
        return status;
    }
}

