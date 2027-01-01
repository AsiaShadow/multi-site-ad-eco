package eco;

import java.util.*;
import static eco.ApiError.*;
import static eco.Util.*;

/** Administrator endpoint. All mutations run in the console transaction and touch demo tables only. */
final class InterestCenter {
    private static final int PAGE=10;
    private static final Set<String> ADD=Set.of("VIEW","FAVORITE","CART","PURCHASE");
    private static final String VISIBLE="""
        p.state='ACTIVE' AND p.hidden<>1 AND (p.hidden=0 OR e.seed_age IS NULL)
          AND (e.seed_age IS NOT NULL OR e.created>NOW(3)-INTERVAL 30 DAY)
        """;
    static Object run(Dao d,Map<String,Object> m)throws Exception{
        String mode=field(m,"mode",8),action=field(m,"action",16);
        int page=(int)Math.min(1000000,Math.max(1,m.containsKey("page")?num(m,"page"):1));
        String category=str(m,"category"),word=str(m,"keyword");
        check(category.isEmpty()||Delivery.categories.contains(category),"未知类目");
        check(word.length()<=60,"关键词不能超过 60 个字符");
        if(mode.equals("live")){
            permit(action.equals("list"));
            return LiveInterests.read(d,m,page,PAGE);
        }
        check(mode.equals("demo"),"请选择数据来源");
        String route=str(m,"route"),target=str(m,"target");
        check(Set.of("","SAME_SITE","COOKIE","BLOCKED").contains(route),"未知浏览器环境");
        check(Set.of("","news","reels").contains(target),"未知发布商");
        if(!action.equals("list"))change(d,m,action);
        var summary=d.one("""
            SELECT COUNT(*) profiles,COALESCE(SUM(state='ACTIVE'),0) active
              FROM demo_profiles WHERE hidden<>1
            """);
        summary.putAll(d.one("""
            SELECT COUNT(*) events,COUNT(DISTINCT e.profile_id,e.category) categories
              FROM demo_profile_events e JOIN demo_profiles p ON p.id=e.profile_id WHERE
            """+VISIBLE));
        summary.putAll(d.one("""
            SELECT COUNT(*) matches,COALESCE(SUM(m.clicked),0) clicks
              FROM demo_profile_matches m JOIN demo_profiles p ON p.id=m.profile_id
              WHERE p.hidden=0 AND p.state='ACTIVE'
            """));

        String state=str(m,"state"),scenario=str(m,"scenario");
        StringBuilder where=new StringBuilder(" FROM demo_profiles p WHERE p.hidden<>1");
        var args=new ArrayList<Object>();
        if(!word.isEmpty()){
            String id=word.toUpperCase(Locale.ROOT).replaceFirst("^(D-|#)","").replaceFirst("^0+(?!$)","");
            where.append(" AND (LOCATE(?,p.label)>0 OR CAST(p.id AS CHAR)=? OR p.site=?)");
            args.addAll(List.of(word,id,word));
        }
        if(!state.isEmpty()){where.append(" AND p.state=?");args.add(state);}
        if(!scenario.isEmpty()){where.append(" AND p.scenario=?");args.add(scenario);}
        if(!category.isEmpty()){
            where.append(" AND EXISTS(SELECT 1 FROM demo_profile_events e WHERE e.profile_id=p.id AND e.category=? AND "+VISIBLE+")");
            args.add(category);
        }
        int total=(int)num(d.one("SELECT COUNT(*) n"+where,args.toArray()),"n");
        int pages=Math.max(1,(total+PAGE-1)/PAGE);
        page=Math.min(page,pages);
        String select="SELECT p.id,p.label,p.site,p.state,p.scenario,p.revision,p.updated ";
        args.add(PAGE);args.add((page-1)*PAGE);
        var rows=d.list(select+where+" ORDER BY p.updated DESC,p.id LIMIT ? OFFSET ?",args.toArray());
        var out=obj("mode","demo","summary",summary,"total",total,"pages",pages,"page",page,"rows",rows,"products",DemoInterests.catalog);
        var selected=new LinkedHashMap<Long,Map<String,Object>>();
        for(var row:rows)selected.put(num(row,"id"),row);
        long id=str(m,"id").isEmpty()||action.endsWith("_ALL")?0:num(m,"id");
        if(id>0&&!selected.containsKey(id)){
            var extra=d.one(select+" FROM demo_profiles p WHERE p.id=? AND p.hidden<>1",id);
            if(extra!=null)selected.put(id,extra);
        }
        if(selected.isEmpty())return out;
        if(!selected.containsKey(id))id=selected.keySet().iterator().next();
        // Fetch activity only for the visible page. Preset times follow the demo clock.
        var records=new HashMap<Long,List<Map<String,Object>>>();
        String placeholders=String.join(",",Collections.nCopies(selected.size(),"?"));
        for(var event:d.list("""
            SELECT e.profile_id profileId,e.product_id productId,e.category,e.kind,
                   COALESCE(e.seed_age,TIMESTAMPDIFF(MINUTE,e.created,NOW(3))) minutes,
                   IF(e.seed_age IS NULL,e.created,DATE_SUB(NOW(3),INTERVAL e.seed_age MINUTE)) created
            FROM demo_profile_events e JOIN demo_profiles p ON p.id=e.profile_id
            WHERE e.profile_id IN (
            """+placeholders+") AND "+VISIBLE+" ORDER BY created,e.id",selected.keySet().toArray())){
            records.computeIfAbsent(num(event,"profileId"),k->new ArrayList<>()).add(event);
        }
        for(var entry:selected.entrySet()){
            var profile=entry.getValue();
            var model=new DemoInterests(records.getOrDefault(entry.getKey(),List.of()));
            model.summarize(profile);
            if(entry.getKey()!=id)continue;
            var detail=new LinkedHashMap<>(profile);
            model.detail(detail,route.isEmpty()?"SAME_SITE":route,target.isEmpty()?str(profile,"site"):target);
            detail.put("samples",d.list("""
                SELECT m.site,m.reason,COUNT(*) matches,COALESCE(SUM(m.clicked),0) clicks
                  FROM demo_profile_matches m JOIN demo_profiles p ON p.id=m.profile_id
                 WHERE m.profile_id=? AND p.hidden=0 AND p.state='ACTIVE'
                 GROUP BY m.site,m.reason ORDER BY matches DESC
                """,id));
            out.put("detail",detail);
        }
        return out;
    }

    // hidden=0 exposes presets, 1 hides all, 2 starts a new session without preset signals.
    private static void change(Dao d,Map<String,Object> m,String action)throws Exception{
        if(action.equals("RESET_ALL")||action.equals("CLEAR_ALL")){
            check(Boolean.TRUE.equals(m.get("confirm")),"请确认操作范围");
            d.update("UPDATE demo_profiles SET hidden=?,state=seed_state,updated=NULL,revision=revision+1",action.equals("CLEAR_ALL")?1:0);
            d.update("DELETE FROM demo_profile_events WHERE seed_age IS NULL");
            return;
        }
        check(ADD.contains(action)||Set.of("GRANT","REVOKE","CLEAR","RESET").contains(action),"不支持该演示操作");
        long id=num(m,"id");
        var row=d.one("SELECT state,revision FROM demo_profiles WHERE id=? AND hidden<>1 FOR UPDATE",id);
        check(row!=null,"没有该演示档案，请刷新");
        if(num(row,"revision")!=num(m,"revision"))throw new ApiError(409,"该档案已被修改，请刷新后重试");
        boolean active="ACTIVE".equals(row.get("state"));
        if(ADD.contains(action)){
            check(active,"请先模拟商城授权");
            long product=num(m,"productId");
            check(product>0&&product<=DemoInterests.catalog.size(),"请选择示例商品");
            String category=DemoInterests.catalog.get((int)product-1).category();
            d.update("DELETE FROM demo_profile_events WHERE profile_id=? AND seed_age IS NULL AND created<=NOW(3)-INTERVAL 30 DAY",id);
            check(num(d.one("SELECT COUNT(*) n FROM demo_profile_events WHERE profile_id=? AND seed_age IS NULL",id),"n")<300,"该档案演示步骤过多，请重置后再试");
            d.update("INSERT INTO demo_profile_events(profile_id,product_id,category,kind,created) VALUES(?,?,?,?,NOW(3))",id,product,category,action);
        }else{
            if(action.equals("GRANT"))check(!active,"该档案已授权");
            if(action.equals("REVOKE"))check(active,"没有可撤回的授权");
            d.update("DELETE FROM demo_profile_events WHERE profile_id=? AND seed_age IS NULL",id);
            if(action.equals("RESET"))d.update("UPDATE demo_profiles SET hidden=0,state=seed_state WHERE id=?",id);
            else d.update("UPDATE demo_profiles SET hidden=2,state=? WHERE id=?",switch(action){
                case "GRANT" -> "ACTIVE";case "REVOKE" -> "REVOKED";default -> "NEW";
            },id);
        }
        d.update("UPDATE demo_profiles SET revision=revision+1,updated=IF(?='RESET',NULL,NOW(3)) WHERE id=?",action,id);
    }
}
