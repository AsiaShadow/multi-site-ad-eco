package eco;

import jakarta.servlet.annotation.WebServlet;
import jakarta.servlet.http.*;
import java.io.*;
import java.util.*;
import static eco.ApiError.*;
import static eco.Util.*;

@WebServlet({"/api/hub/*","/api/console/*"})
public class Platform extends HttpServlet {
    protected void service(HttpServletRequest r,HttpServletResponse res)throws IOException{
        try(var d=new Dao()){
            String path=Objects.toString(r.getPathInfo(),"").replaceFirst("^/","");
            String verb=r.getMethod();
            boolean post=verb.equals("POST");
            var data=post?Json.read(r):new LinkedHashMap<String,Object>();
            Object out;
            if(r.getServletPath().equals("/api/hub")){
                String site=r.getHeader("X-Site");
                permit(post&&site!=null&&Set.of("news","mall","reels").contains(site)&&equal(Db.config.getProperty("key."+site),r.getHeader("X-Key")));
                out=new Delivery(d,site,data).process(path);
            }else{
                long uid=Auth.id(r);String role=Auth.role(r);
                if(uid==0)throw new ApiError(401,"登录已过期");
                if(role.equals("USER")&&"team".equals(r.getParameter("workspace"))){
                    var team=owner(d,uid);
                    permit(team!=null&&"ACTIVE".equals(team.get("status")));
                    role="mall".equals(team.get("site"))?"ADVERTISER":"PUBLISHER";
                }
                if(post&&path.equals("authorize")){
                    String site=field(data,"site",12),state=field(data,"state",64);
                    permit(role.equals("USER")&&Set.of("mall","news","reels").contains(site)&&state.matches("[a-f0-9]{64}"));
                    String code=token();
                    d.update("INSERT INTO grants_pending VALUES(?,?,?,NOW()+INTERVAL 60 SECOND)",digest(code),uid,site);
                    out=obj("url","/"+site+"/api/callback?code="+code+"&state="+state);
                }else if(verb.equals("GET")&&path.equals("dashboard")){
                    out=dashboard(d,uid,role,r);
                }else{
                    permit(post);
                    d.begin();out=action(d,uid,role,path,data);
                    d.insert("INSERT INTO audit_log(operator_id,action,detail) VALUES(?,?,?)",uid,path,str(data,"id")+" "+str(data,"site")+" "+str(data,"status"));
                    d.commit();
                }
            }
            if(out==null)res.setStatus(204);else Json.send(res,out);
        }catch(ApiError e){throw e;}
        catch(java.sql.SQLIntegrityConstraintViolationException ex){throw new ApiError(409,"记录重复或数据冲突");}
        catch(IllegalArgumentException|IOException ex){throw ex;}
        catch(Exception ex){throw new IOException(ex);}
    }
    private Map<String,Object> owner(Dao d,long uid)throws Exception{
        return d.one("SELECT * FROM members WHERE owner_id=? OR site IN (SELECT site FROM applications WHERE uid=? AND status='APPROVED')",uid,uid);
    }
    private Object dashboard(Dao d,long uid,String role,HttpServletRequest r)throws Exception{
        boolean admin=role.equals("ADMIN"),pub=role.equals("PUBLISHER");
        if(role.equals("USER"))return obj("application",d.one("SELECT * FROM applications WHERE uid=? ORDER BY id DESC LIMIT 1",uid),"links",d.list("SELECT site FROM identities WHERE uid=?",uid));
        permit(pub||admin||role.equals("ADVERTISER"));
        var owner=owner(d,uid);
        if(!admin)permit(owner!=null&&owner.get("status").equals("ACTIVE"));
        String site=pub?str(owner,"site"):Objects.toString(r.getParameter("site"),"");
        var filter=Objects.toString(r.getParameter("plan"),"");
        long plan=filter.isBlank()?0:Long.parseLong(filter);
        int days=Math.min(90,Math.max(1,Integer.parseInt(Objects.toString(r.getParameter("days"),"7"))));
        var out=obj("owner",owner,"days",days);
        if(!pub)out.put("plans",Delivery.plans(d));
        if(admin||pub)out.put("slots",d.list("SELECT * FROM slots WHERE ? OR site=?",admin,site));
        if(admin){
            out.put("applications",d.list("SELECT a.*,u.username FROM applications a JOIN users u ON u.id=a.uid ORDER BY (a.status='PENDING') DESC,a.id DESC"));
            out.put("members",d.list("SELECT * FROM members"));
            out.put("profiles",d.list("SELECT uid,category,ROUND("+Delivery.SCORE+",2) score,COUNT(*) activity,MAX(created) updated FROM behaviors GROUP BY uid,category ORDER BY updated DESC LIMIT 150"));
            out.put("audit",d.list("SELECT * FROM audit_log ORDER BY id DESC LIMIT 80"));
            out.put("requests",d.list("SELECT r.id,r.site,r.slot,r.campaign,r.uid,r.reason,r.created,l.amount,l.kind,(SELECT GROUP_CONCAT(e.kind ORDER BY e.created) FROM events e WHERE e.request_id=r.id) AS steps FROM requests r LEFT JOIN ledger l ON l.request_id=r.id ORDER BY r.id DESC LIMIT 100"));
        }
        String filters=" WHERE r.created>=CURDATE()-INTERVAL ? DAY AND (?='' OR r.site=?) AND (?=0 OR r.campaign=?) ";
        Object[] args={days-1,site,site,plan,plan};
        String summary="""
            SELECT COUNT(*) requests,COUNT(r.campaign) filled,COUNT(v.request_id) displays,COUNT(i.request_id) views,COUNT(k.request_id) clicks, COUNT(IF(v.request_id IS NOT NULL,k.request_id,NULL)) matchedClicks, COUNT(IF(v.request_id IS NOT NULL,i.request_id,NULL)) matchedViews,
            COALESCE(SUM(l.amount),0) amount,COALESCE(SUM(l.income),0) income,COALESCE(SUM(l.fee),0) fee,
            DATE(r.created) AS day,r.site,r.campaign,r.slot
            FROM requests r LEFT JOIN events v ON v.request_id=r.id AND v.kind='DISPLAY'
             LEFT JOIN events i ON i.request_id=r.id AND i.kind='VIEWABLE'
             LEFT JOIN events k ON k.request_id=r.id AND k.kind='CLICK'
             LEFT JOIN ledger l ON l.request_id=r.id
            """;
        var stats=d.list(summary+filters+" GROUP BY DATE(r.created),r.site,r.campaign,r.slot ORDER BY day",args);
        var ledger=d.list("SELECT l.*,r.slot FROM ledger l JOIN requests r ON r.id=l.request_id"+filters+" ORDER BY l.id DESC",args);
        if(!admin)for(var rows:List.of(stats,ledger))for(var row:rows){row.remove("fee");row.remove(pub?"amount":"income");}
        out.put("stats",stats);out.put("ledger",ledger);
        return out;
    }
    private Object action(Dao d,long uid,String role,String path,Map<String,Object> m)throws Exception{
        String status=str(m,"status"),site=str(m,"site");
        boolean admin=role.equals("ADMIN");
        if(role.equals("USER")&&path.equals("forget")){
            d.update("DELETE FROM grants_pending WHERE uid=?",uid);
            d.update("DELETE FROM identities WHERE uid=?",uid);
            d.update("DELETE FROM behaviors WHERE uid=?",uid);
            return obj("ok",true);
        }
        if(role.equals("USER")&&path.equals("apply")){
            permit(Set.of("mall","news","reels").contains(site));
            d.one("SELECT id FROM users WHERE id=? FOR UPDATE",uid);
            check(d.one("SELECT id FROM applications WHERE uid=? AND status IN ('APPROVED','PENDING') FOR UPDATE",uid)==null,"已有申请或运营权限");
            long id=d.insert("INSERT INTO applications(uid,site,note) VALUES (?,?,?)",uid,site,field(m,"note",180));
            return obj("id",id);
        }
        var owner=owner(d,uid);
        permit(admin||(!role.equals("USER")&&owner!=null&&"ACTIVE".equals(owner.get("status"))));
        switch(path){
            case "application" -> {
                permit(admin&&Set.of("APPROVED","REJECTED","REVOKED").contains(status));
                String reason=status.equals("APPROVED")?"":field(m,"reason",180);
                String before=status.equals("REVOKED")?"APPROVED":"PENDING";
                check(d.update("UPDATE applications SET status=?,reason=?,reviewed=NOW() WHERE id=? AND status=?",status,reason,num(m,"id"),before)==1,"申请状态已更新，请刷新");
            }
            case "review" -> {
                permit(admin&&Set.of("APPROVED","REJECTED","PAUSED").contains(status));
                String reason=status.equals("APPROVED")?"":field(m,"reason",180);
                check(d.update("UPDATE campaigns SET status=?,reason=? WHERE id=? AND (status='PENDING' OR (?='PAUSED' AND status='APPROVED'))",status,reason,num(m,"id"),status)==1,"审核状态已更新，请刷新");
            }
            case "member" -> {
                permit(admin&&Set.of("ACTIVE","FROZEN").contains(status));
                check(d.update("UPDATE members SET status=? WHERE site=?",status,site)==1,"会员不存在");
            }
            case "profile" -> {
                permit(admin);
                long person=num(m,"uid");String cat=field(m,"category",16);
                check(Delivery.categories.contains(cat),"类目无效");
                d.update("DELETE FROM behaviors WHERE uid=? AND category=?",person,cat);
                long weight=num(m,"weight");check(weight>=0&&weight<=100,"权重范围 0 到 100");
                if(weight>0)d.insert("INSERT INTO behaviors(event_id,uid,product_id,category,kind,weight) VALUES(?,?,0,?,'MANUAL',?)",token(),person,cat,weight);
            }
            case "slot" -> {
                permit(role.equals("PUBLISHER"));
                String code=field(m,"code",32);
                check(code.matches("[A-Z0-9_]{3,32}"),"请使用大写字母、数字和下划线");
                if(m.containsKey("label"))d.insert("INSERT INTO slots(site,code,label) VALUES(?,?,?)",owner.get("site"),code,field(m,"label",50));
                else check(d.update("UPDATE slots SET enabled=1-enabled WHERE site=? AND code=?",owner.get("site"),code)==1,"未找到广告位");
            }
            case "fund" -> {
                permit(role.equals("ADVERTISER"));
                long money=Delivery.money(m,"amount");
                d.update("UPDATE members SET balance=balance+? WHERE site=?",money,owner.get("site"));
            }
            case "create" -> {
                permit(role.equals("ADVERTISER"));
                return new Delivery(d,"mall",m).create();
            }
            case "toggle" -> {
                permit(role.equals("ADVERTISER"));
                check(d.update("UPDATE campaigns SET status=IF(status='APPROVED','PAUSED','APPROVED') WHERE id=? AND status IN ('APPROVED','PAUSED') AND reason=''",num(m,"id"))==1,"当前计划不可切换");
            }
            default -> throw new ApiError(404,"操作不存在");
        }
        return obj("ok",true);
    }
}