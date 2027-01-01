package eco;

import java.time.LocalDate;
import java.util.*;
import static eco.ApiError.*;
import static eco.Util.*;

/** Aggregate-only measurement. This service never modifies delivery or billing. */
final class Measurement {
    static Object load(Dao d,WorkspaceDao ws,String period)throws Exception{
        boolean admin="ADMIN".equals(ws.role());
        permit(admin||"ADVERTISER".equals(ws.role()));
        int days;
        try { days=period==null?7:Integer.parseInt(period); }
        catch(NumberFormatException bad){throw new ApiError(400,"统计周期无效");}
        check(Set.of(1,7,14,30).contains(days),"统计周期无效");
        String site=admin?"":str(ws.owner(),"site");
        // Both sources use the same DB calendar. Keep unreported dates distinct from explicit zeroes.
        var today=LocalDate.parse(str(d.one("SELECT CURRENT_DATE AS today"),"today"));
        var start=today.minusDays(days-1);
        var rows=d.list("""
            SELECT c.id,c.title,c.advertiser,EXISTS(SELECT 1 FROM partners p WHERE p.site=c.advertiser AND p.kind='ADVERTISER') connected,c.status,c.landing,a.provider,a.reference_no referenceNo,a.expires,
              CASE WHEN a.phase='ACTIVE' AND a.expires<=NOW() THEN 'EXPIRED' ELSE a.phase END phase
            FROM campaigns c LEFT JOIN report_access a ON a.campaign=c.id
            WHERE (? OR c.advertiser=?) ORDER BY (a.phase='PENDING') DESC,c.id DESC
            """,admin,site);
        var byId=new HashMap<Long,Map<String,Object>>();
        var byDay=new HashMap<Long,Map<String,Map<String,Object>>>();
        for(var row:rows){
            long id=num(row,"id");
            byId.put(id,row);
            var daily=new TreeMap<String,Map<String,Object>>();
            byDay.put(id,daily);
            row.put("daily",daily.values());
            row.putAll(obj("clicks",0,"arrivals",0,"conversions",0,"cents",0,"reports",0,"orders",null));
        }
        for(var point:d.list("""
            SELECT r.campaign,DATE(e.created) dt,COUNT(*) clicks,COUNT(v.arrived) arrivals,
              COUNT(v.converted) conversions,COALESCE(SUM(v.cents),0) cents
            FROM events e JOIN requests r ON e.request_id=r.id LEFT JOIN verified_visits v ON v.request_id=r.id
            WHERE e.kind='CLICK' AND e.created>=? AND e.created<? AND (? OR r.payer=?)
              AND NOT EXISTS(SELECT 1 FROM traffic_cases tc WHERE tc.request_id=r.id AND tc.phase<>'RELEASED')
            GROUP BY r.campaign,DATE(e.created)
            """,start,today.plusDays(1),admin,site)){
            long id=num(point,"campaign");
            var row=byId.get(id);
            if(row==null)continue;
            point.remove("campaign");
            byDay.get(id).put(str(point,"dt"),point);
            for(String field:List.of("clicks","arrivals","conversions","cents"))
                row.put(field,num(row,field)+num(point,field));
        }
        for(var point:d.list("""
            SELECT p.campaign,p.day_date dt,p.orders_count orders FROM provider_daily p
            JOIN campaigns c ON c.id=p.campaign WHERE p.day_date BETWEEN ? AND ? AND (? OR c.advertiser=?)
            """,start,today,admin,site)){
            long id=num(point,"campaign");
            var row=byId.get(id);
            if(row==null)continue;
            var day=str(point,"dt");
            byDay.get(id).computeIfAbsent(day,k->obj("dt",k,"clicks",0)).put("orders",point.get("orders"));
            row.put("reports",num(row,"reports")+1);
            row.put("orders",(row.get("orders")==null?0:num(row,"orders"))+num(point,"orders"));
        }
        rows.sort(Comparator.<Map<String,Object>,Boolean>comparing(x->!"PENDING".equals(x.get("phase")))
            .thenComparingLong(x->-num(x,"clicks")));
        return obj("rows",rows,"through",today.toString());
    }

    static Object change(Dao d,WorkspaceDao ws,long uid,Map<String,Object> input)throws Exception{
        boolean admin="ADMIN".equals(ws.role());
        long id=num(input,"id");
        var row=d.one("SELECT c.* FROM campaigns c WHERE c.id=? FOR UPDATE",id);
        permit(row!=null&&(admin||("ADVERTISER".equals(ws.role())&&row.get("advertiser").equals(ws.owner().get("site")))));
        String site=str(row,"advertiser"),op=str(input,"operation");
        permit(MerchantDao.merchant(d,site));
        var current=d.one("SELECT *,expires>NOW() fresh FROM report_access WHERE campaign=? FOR UPDATE",id);
        String phase=current==null?"":str(current,"phase");
        switch(op){
            case "request" -> {
                permit(!admin&&"APPROVED".equals(row.get("status")));
                if("PENDING".equals(phase)||("ACTIVE".equals(phase)&&num(current,"fresh")==1))throw new ApiError(409,"已有授权或待审核申请");
                String reference=field(input,"referenceNo",72);
                check(reference.matches("[A-Za-z0-9_-]{4,72}"),"请填写外部报表项目编号");
                if(current!=null&&!reference.equals(current.get("reference_no"))&&d.one("SELECT 1 FROM provider_daily WHERE campaign=? LIMIT 1",id)!=null)
                    throw new ApiError(409,"已有历史报表，请沿用原报表编号。切换来源请新建计划。");
                String host=java.net.URI.create(str(row,"landing")).getHost();
                d.update("""
                    INSERT INTO report_access(campaign,advertiser,provider,reference_no,phase) VALUES(?,?,?,?,'PENDING')
                    ON DUPLICATE KEY UPDATE reference_no=?,phase='PENDING',secret_hash=NULL,requested=NOW(),reviewed=NULL,expires=NULL,reviewer=NULL
                    """,id,site,host,reference,reference);
            }
            case "approve","reject" -> {
                permit(admin&&phase.equals("PENDING")&&str(current,"reference_no").equals(str(input,"referenceNo")));
                if(op.equals("approve")){
                    permit(Boolean.TRUE.equals(input.get("verified"))&&"APPROVED".equals(row.get("status")));
                    String secret=token();
                    d.update("UPDATE report_access SET phase='ACTIVE',secret_hash=?,reviewed=NOW(),expires=NOW()+INTERVAL 30 DAY,reviewer=? WHERE campaign=?",digest(secret),uid,id);
                    return obj("secret",secret);
                }
                d.update("UPDATE report_access SET phase='REJECTED',reviewed=NOW(),reviewer=? WHERE campaign=?",uid,id);
            }
            case "revoke" -> {
                permit(Set.of("PENDING","ACTIVE").contains(phase));
                d.update("UPDATE report_access SET phase='REVOKED',secret_hash=NULL,reviewed=NOW(),reviewer=? WHERE campaign=?",uid,id);
            }
            default -> throw new ApiError(400,"无效操作");
        }
        return obj("ok",true);
    }

    // A credential belongs to a single reviewed data adapter and campaign, never to a shop browser.
    static Object ingest(Dao d,String key,Map<String,Object> m)throws Exception{
        permit(key!=null&&key.matches("[0-9a-f]{64}"));
        check(m.keySet().equals(Set.of("campaign","referenceNo","date","orders")),"仅接收按日汇总的报表");
        check(String.valueOf(m.get("orders")).matches("0|[1-9][0-9]{0,7}"),"订单数必须是非负整数");
        long id=num(m,"campaign"),orders=num(m,"orders");
        check(orders>=0&&orders<=10000000,"订单数超出范围");
        LocalDate date;
        try{date=LocalDate.parse(str(m,"date"));}catch(Exception ex){throw new ApiError(400,"日期无效");}
        d.begin();
        var access=d.one("""
            SELECT a.campaign FROM report_access a JOIN members m ON m.site=a.advertiser
            WHERE a.campaign=? AND a.secret_hash=? AND BINARY a.reference_no=? AND a.phase='ACTIVE'
              AND a.expires>NOW() AND m.status='ACTIVE' AND ? BETWEEN DATE(a.reviewed) AND CURRENT_DATE FOR UPDATE
            """,id,digest(key),str(m,"referenceNo"),date);
        permit(access!=null);
        var prior=d.one("SELECT orders_count FROM provider_daily WHERE campaign=? AND day_date=? FOR UPDATE",id,date);
        if(prior==null)d.update("INSERT INTO provider_daily(campaign,day_date,orders_count) VALUES(?,?,?)",id,date,orders);
        else if(num(prior,"orders_count")!=orders)throw new ApiError(409,"同一天已有不同的汇总数据");
        d.commit();return obj("accepted",true,"repeat",prior!=null);
    }
}
