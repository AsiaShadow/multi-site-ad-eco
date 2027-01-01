package eco;

import java.util.*;
import jakarta.servlet.http.HttpServletRequest;
import static eco.ApiError.*;
import static eco.Util.*;

/** The request ledger and partner day reports have different grains. Never join or sum them. */
final class Reconciliation {
    private static long number(HttpServletRequest r,String k){
        String text=Objects.toString(r.getParameter(k),"").strip();
        if(text.isEmpty())return 0;
        check(text.matches("[0-9]{1,18}"),"请使用数字编号");
        return Long.parseLong(text);
    }
    static Object load(Dao d,WorkspaceDao ws,long uid,HttpServletRequest r)throws Exception{
        boolean admin=ws.role().equals("ADMIN"),pub=ws.role().equals("PUBLISHER");
        permit(admin||ws.owner()!=null&&"ACTIVE".equals(ws.owner().get("status"))&&ws.role().equals(ws.owner().get("kind")));
        String account=admin?"":str(ws.owner(),"site");
        long days=number(r,"days"),plan=number(r,"plan"),request=number(r,"request"),before=number(r,"before");
        check(days==1||days==7||days==14||days==30,"请选择对账周期");
        String site=Objects.toString(r.getParameter("site"),"");
        check(site.isEmpty()||site.matches("[a-z][a-z0-9_]{1,11}"),"请选择发布商");
        if("reports".equals(r.getParameter("mode"))){
            permit(!pub);
            check(site.isEmpty()&&request==0,"按日汇总不能拆分到单个媒体或请求");
            var rows=d.list("""
                WITH RECURSIVE report_days(dt,n) AS (
                    SELECT CURDATE(),1 UNION ALL SELECT DATE_SUB(dt,INTERVAL 1 DAY),n+1 FROM report_days WHERE n<?
                )
                SELECT c.id campaign,c.advertiser,report_days.dt reportDate,
                  CASE WHEN a.phase IS NULL OR a.phase<>'ACTIVE' OR a.expires<=NOW() OR report_days.dt<DATE(a.reviewed) THEN 'NO_ACCESS'
                       WHEN p.orders_count IS NULL THEN 'MISSING'
                       WHEN p.orders_count=0 THEN 'ZERO' ELSE 'REPORTED' END reportState,
                  IF(a.phase='ACTIVE' AND a.expires>NOW() AND report_days.dt>=DATE(a.reviewed),p.orders_count,NULL) ordersCount
                FROM campaigns c CROSS JOIN report_days
                LEFT JOIN report_access a ON a.campaign=c.id
                LEFT JOIN provider_daily p ON p.campaign=c.id AND p.day_date=report_days.dt
                WHERE c.landing IS NOT NULL AND NOT EXISTS(SELECT 1 FROM partners b WHERE b.site=c.advertiser AND b.kind='ADVERTISER')
                  AND (? OR c.advertiser=?) AND (?=0 OR c.id=?) AND DATE(c.created)<=report_days.dt
                  AND (?=0 OR c.id<?)
                ORDER BY c.id DESC,report_days.dt DESC LIMIT 3001
                """,days,admin,account,plan,plan,before,before);
            long next=0;
            if(rows.size()>3000){
                long tail=num(rows.get(3000),"campaign");
                rows.removeIf(x->num(x,"campaign")==tail);
                next=num(rows.get(rows.size()-1),"campaign");
            }
            return obj("rows",rows,"next",next,"mode","reports");
        }
        // No raw request/click tokens, account handles or checkout references leave the server.
        String columns="""
            SELECT r.id requestId,r.created,r.site,r.slot,r.campaign,
              v.created displayAt,w.created viewAt,k.created clickAt,
              l.id ledgerId,l.kind billedAs,tc.phase reviewState,tc.reason holdReason,
              CASE WHEN tc.phase IN ('HELD','APPEALED') THEN 'PENDING'
                   WHEN tc.phase='INVALID' THEN 'INVALID'
                   WHEN l.id IS NOT NULL THEN 'BOOKED' ELSE 'UNBILLED' END billState,
              IF(k.request_id IS NOT NULL AND (tc.phase IS NULL OR tc.phase='RELEASED'),1,0) validClick,
              IF(w.request_id IS NOT NULL AND (tc.kind IS NULL OR tc.kind<>'VIEWABLE' OR tc.phase='RELEASED'),1,0) validView
            """;
        if(admin||pub)columns+=",r.share_pct sharePct,r.share_version shareVersion,l.income ";
        if(!pub)columns+="""
             ,r.payer,l.amount,h.phase arrivalState,b.arrived,
              CASE WHEN b.converted IS NULL THEN NULL WHEN r.payer='mall' THEN 'SIMULATED' ELSE 'DECLARED' END orderSource,
              IF(b.converted IS NULL,NULL,b.cents) orderCents
            """;
        if(admin)columns+="""
             ,l.fee,r.payee,r.unit_cost unitCost,
              IF(l.id IS NOT NULL AND (l.income+l.fee<>l.amount OR r.unit_cost<>l.amount OR
                l.income<>l.amount*r.share_pct DIV 100 OR (tc.phase IS NOT NULL AND tc.phase<>'RELEASED')),1,0) mismatch
            """;
        String query=columns+"""
            FROM requests r JOIN members m ON m.site=r.site
              LEFT JOIN events v ON v.request_id=r.id AND v.kind='DISPLAY'
              LEFT JOIN events w ON w.request_id=r.id AND w.kind='VIEWABLE'
              LEFT JOIN events k ON k.request_id=r.id AND k.kind='CLICK'
              LEFT JOIN ledger l ON l.request_id=r.id LEFT JOIN traffic_cases tc ON tc.request_id=r.id
            """+(pub?"":" LEFT JOIN verified_visits b ON b.request_id=r.id LEFT JOIN arrival_holds h ON h.request_id=r.id ")+"""
            WHERE r.campaign IS NOT NULL AND r.created>=CURDATE()-INTERVAL ? DAY AND r.created<=NOW(3)
             AND (?='' OR r.site=?) AND (?=0 OR r.campaign=?) AND (?=0 OR r.id=?) AND (?=0 OR r.id<?)
             AND (? OR (? AND (m.site=? OR (? AND m.publisher_site=?))) OR (? AND r.payer=?))
            ORDER BY r.id DESC LIMIT 101
            """;
        var rows=d.list(query,days-1,site,site,plan,plan,request,request,before,before,
          admin,pub,account,pub&&PublisherSites.manages(ws.owner(),uid),account,ws.role().equals("ADVERTISER"),account);
        long next=rows.size()>100?num(rows.get(99),"requestId"):0;
        if(next!=0)rows.remove(100);
        return obj("rows",rows,"next",next,"mode","events");
    }
}
