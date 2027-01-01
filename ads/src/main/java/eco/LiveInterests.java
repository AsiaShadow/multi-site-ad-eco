package eco;

import java.util.*;
import static eco.Util.*;

/** Read-only, grouped by source, publisher, mechanism and category. No visitor identifiers are selected. */
final class LiveInterests {
    private static final String SIGNALS="""
        WITH signals AS (
          SELECT 'ACCOUNT' channel,g.source_site sourceSite,g.target site,b.category,b.weight,
                 b.created,LEAST(g.expires,b.created+INTERVAL 14 DAY) validUntil,0 views
            FROM behaviors b JOIN pair_grants g ON b.uid=g.id
           WHERE g.phase='ACTIVE' AND g.expires>NOW(3) AND b.created>NOW(3)-INTERVAL 14 DAY
          UNION ALL
          SELECT 'BROWSER',e.site,s.target,e.category,e.weight,e.created,
                 LEAST(a.expires,e.created+INTERVAL 14 DAY),0
            FROM source_events e JOIN ad_consents a ON e.consent=a.id JOIN consent_scope s ON s.consent=a.id
           WHERE a.closed=0 AND a.expires>NOW(3) AND e.created>NOW(3)-INTERVAL 14 DAY
          UNION ALL
          SELECT 'CHOICE','mall',site,category,1,created,expires,0
            FROM web_choices WHERE key_hash IS NOT NULL AND expires>NOW(3)
          UNION ALL
          SELECT 'AUTO','mall',site,category,1,updated_at,expires,views
            FROM web_auto WHERE product_id IS NOT NULL AND category IS NOT NULL AND expires>NOW(3)
        )
        SELECT channel,sourceSite,site,category,COUNT(*) activity,SUM(views) views,
               MAX(created) lastActivity,MIN(validUntil) validUntil,
               ROUND(SUM(weight*POW(0.5,GREATEST(0,TIMESTAMPDIFF(SECOND,created,NOW(3)))/86400)),2) score,
               SUM(TIMESTAMPDIFF(DAY,created,NOW(3))=0) day0,
               SUM(TIMESTAMPDIFF(DAY,created,NOW(3))=1) day1,
               SUM(TIMESTAMPDIFF(DAY,created,NOW(3))=2) day2,
               SUM(TIMESTAMPDIFF(DAY,created,NOW(3))=3) day3,
               SUM(TIMESTAMPDIFF(DAY,created,NOW(3))=4) day4,
               SUM(TIMESTAMPDIFF(DAY,created,NOW(3))=5) day5,
               SUM(TIMESTAMPDIFF(DAY,created,NOW(3))=6) day6
          FROM signals GROUP BY channel,sourceSite,site,category
         ORDER BY lastActivity DESC,channel,sourceSite,site,category
        """;
    static Object read(Dao d,Map<String,Object> m,int page,int size)throws Exception{
        String word=str(m,"keyword").toLowerCase(Locale.ROOT);
        var rows=new ArrayList<Map<String,Object>>();
        long activities=0,auto=0;
        Map<String,Object> detail=null;
        var names=new HashMap<String,String>();
        for(var site:d.list("SELECT site,name FROM members"))names.put(str(site,"site"),str(site,"name"));
        var groups=d.list(SIGNALS);
        for(var row:groups){
            String channel=str(row,"channel"),source=str(row,"sourceSite"),target=str(row,"site");
            String category=str(row,"category");
            String id=String.join(":",channel,source,target,category);
            String label=names.getOrDefault(source,source)+" → "+names.getOrDefault(target,target);
            long n=num(row,"activity");
            activities+=n;
            if(channel.equals("AUTO"))auto+=n;
            if(!str(m,"channel").isEmpty()&&!channel.equals(str(m,"channel")))continue;
            if(!str(m,"category").isEmpty()&&!category.equals(str(m,"category")))continue;
            if(!word.isEmpty()&&!(id+" "+label).toLowerCase(Locale.ROOT).contains(word))continue;
            long[] trend=new long[7];
            for(int i=0;i<7;i++)trend[6-i]=((Number)row.remove("day"+i)).longValue();
            row.put("id",id);
            row.put("label",label);
            row.put("trend",trend);
            row.put("state","ACTIVE");
            if(id.equals(str(m,"id")))detail=row;
            rows.add(row);
        }
        int total=rows.size(),pages=Math.max(1,(total+size-1)/size);
        page=Math.min(page,pages);
        var slice=rows.subList((page-1)*size,Math.min(total,page*size));
        if(detail==null&&!slice.isEmpty())detail=slice.getFirst();
        var summary=obj("profiles",groups.size(),"events",activities,"active",auto);
        return obj("mode","live","summary",summary,"rows",slice,"total",total,"pages",pages,"page",page,"detail",detail);
    }
}
