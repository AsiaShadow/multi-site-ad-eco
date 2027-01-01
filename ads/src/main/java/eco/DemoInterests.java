package eco;

import java.util.*;
import static eco.Util.*;

/**
 * Deterministic teaching model, separate from serving. The showcase never issues a consent,
 * runs Delivery, calls a publisher or produces a real request, exposure or ledger entry.
 */
final class DemoInterests {
    record Product(int id,String category,String title,String image) {
        Product { image="/mall/images/prod-"+id+"-"+image+".jpg"; }
    }
    static final List<Product> catalog=List.of(
        new Product(1,"sports","疾风 Pro 4 碳板跑鞋","shoe"),
        new Product(2,"audio","声域 QuietMax 降噪耳机","headphone"),
        new Product(3,"camera","光影 Alpha-7R 全画幅相机","camera"),
        new Product(4,"outdoor","山脊 AirDome 2 露营帐篷","tent"),
        new Product(5,"sports","极跃 Titan-X 运动腕表","watch"),
        new Product(6,"audio","声域 AirBuds Pro 3 耳机","earbuds"),
        new Product(7,"camera","光影 Master 35mm 镜头","lens"),
        new Product(8,"outdoor","山脊 PeakPack 登山背包","backpack")
    );

    static double round(double value){return Math.round(value*100)/100.0;}
    private final Set<Long> bought=new TreeSet<>();
    private final Map<Long,Double> byProduct=new HashMap<>();
    private final List<Map<String,Object>> scores=new ArrayList<>();
    private final List<Map<String,Object>> history;
    private final int[] trend=new int[7];
    private double total;
    private long recent;

    // Input is ordered by event time and then event ID, oldest first.
    DemoInterests(List<Map<String,Object>> events){
        var seen=new HashSet<Long>();
        var counts=new HashMap<String,Integer>();
        var categories=new TreeMap<String,Double>();
        history=events;
        for(var event:events){
            long id=num(event,"productId");
            long age=Math.max(0,num(event,"minutes"));
            if(age<7*1440)trend[6-(int)(age/1440)]++;
            int weight=switch(str(event,"kind")){
                case "VIEW" -> seen.add(id)?2:5;
                case "FAVORITE" -> 8;
                case "CART" -> 12;
                case "PURCHASE" -> {if(age<30*1440)bought.add(id);yield 0;}
                default -> 0;
            };
            double points=weight*Math.pow(0.5,age/10080.0);
            event.put("weight",weight);
            event.put("points",round(points));
            String category=str(event,"category");
            categories.merge(category,points,Double::sum);
            byProduct.merge(id,points,Double::sum);
            counts.merge(category,1,Integer::sum);
            total+=points;
            recent=id;
        }
        for(var pair:categories.entrySet())scores.add(obj("category",pair.getKey(),"score",round(pair.getValue()),"activity",counts.get(pair.getKey())));
        scores.sort(Comparator.comparingDouble((Map<String,Object> x)->(double)x.get("score")).reversed());
    }
    void summarize(Map<String,Object> profile){
        profile.put("category",scores.isEmpty()?"":scores.getFirst().get("category"));
        profile.put("activity",history.size());
        profile.put("score",round(total));
        profile.put("recent",recent);
        profile.put("lastActivity",history.isEmpty()?null:history.getLast().get("created"));
    }
    void detail(Map<String,Object> profile,String route,String target){
        profile.put("scores",scores);
        profile.put("trend",trend);
        profile.put("events",history.reversed().stream().limit(50).toList());
        profile.put("excluded",bought);
        var match=preview(profile,route);
        match.put("route",route);
        match.put("target",target);
        profile.put("match",match);
    }
    private Map<String,Object> preview(Map<String,Object> profile,String route){
        // The context-only example has no access to purchase history or the interest scores.
        String status=str(profile,"state");
        String block=switch(status){
            case "REVOKED" -> "商城授权已撤回。";
            case "EXPIRED" -> "商城授权已过期。";
            case "NEW" -> "尚未同意商城推荐。";
            default -> "";
        };
        if(block.isEmpty()&&"RISK".equals(profile.get("scenario")))return obj("reason","NO_FILL","explanation","模拟异常流量已被拦截，跳过广告展示。");
        if(block.isEmpty()&&route.equals("BLOCKED"))block="独立站点无法取得有效凭据，浏览器已限制第三方 Cookie。";
        if(!block.isEmpty())return obj("reason","CONTEXT","productId",4,"explanation",block+"仅按户外主题选取广告。");

        // Reproduce the missing-product scenario without disabling a real campaign.
        boolean noExact="CATEGORY".equals(profile.get("scenario"));
        var best=catalog.stream().filter(p->!bought.contains((long)p.id())&&byProduct.getOrDefault((long)p.id(),0.0)>0)
                .max(Comparator.comparingDouble(p->byProduct.get((long)p.id())));
        if(best.isPresent()&&!noExact){
            var product=best.get();
            return obj("reason","LINKED_PRODUCT","productId",product.id(),"explanation","已取得授权凭据。该商品在可选商品中得分最高，得分 "+round(byProduct.get((long)product.id()))+"。");
        }
        for(var score:scores){
            if((double)score.get("score")<=0)continue;
            for(var p:catalog){
                if(!p.category().equals(score.get("category"))||bought.contains((long)p.id()))continue;
                if(noExact&&best.isPresent()&&best.get().id()==p.id())continue;
                return obj("reason","LINKED_CATEGORY","productId",p.id(),"explanation",noExact?
                    "模拟同款计划暂不可用，依照最高可用类目推荐另一件商品。":"排除已购商品后，推荐同类商品。");
            }
        }
        for(int id:List.of(4,8))if(!bought.contains((long)id))return obj("reason","CONTEXT","productId",id,"explanation","缺少可用的兴趣信号，按户外主题选择广告。");
        return obj("reason","NO_FILL","explanation","已购商品处于排除期，暂无合适的候选广告。");
    }
}
