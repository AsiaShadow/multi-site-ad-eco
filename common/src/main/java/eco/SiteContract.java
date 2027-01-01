package eco;

import java.util.*;
import java.util.regex.Pattern;
import static eco.Util.*;
import static eco.ApiError.*;

/** Shared wire contract. The OpenAPI description and both validators use these same definitions. */
public final class SiteContract {
    private SiteContract(){}
    private static final Map<String,Map<String,Object>> props=new LinkedHashMap<>();
    private static final Map<String,Map<String,Object>> actions=new LinkedHashMap<>();
    private static final Pattern CONTACT=Pattern.compile("(?i).*(?:@|%40|(?:^|[^0-9])1[3-9][0-9]{9}(?:$|[^0-9])).*");
    private static final String ACTIONS="status start connect clear revoke revokeAll grant challenge";
    private static final String ID="^[A-Za-z0-9_.:-]+$";
    private static final Map<String,Object> SKU=string(96,"^[A-Za-z0-9_][A-Za-z0-9_.:-]{0,95}$");
    private static final Map<String,Object> CODE=string(64,"^[A-Za-z0-9_.-]*$");
    private static Map<String,Object> string(int n,String pattern){
        var s=obj("type","string","maxLength",n);
        if(pattern!=null)s.put("pattern",pattern);
        return s;
    }
    private static void fields(String keys,Map<String,Object> schema){
        for(String k:keys.split(" "))props.put(k,schema);
    }
    private static void op(String name,String title,String required,String optional){
        var p=new LinkedHashMap<String,Object>();
        p.put("environment",props.get("environment"));
        for(String key:(required+" "+optional).trim().split(" "))if(!key.isBlank())p.put(key,Objects.requireNonNull(props.get(key),key));
        var s=obj("title",title,"type","object","additionalProperties",false,"properties",p,
                "required",("environment "+required).trim().split(" "));
        if(Set.of("products","campaigns","behaviors","signal-proof").contains(name))
            s.put("oneOf",List.of(obj("required",List.of("sku")),obj("required",List.of("productId"))));
        if(name.equals("behaviors"))s.put("anyOf",List.of(
            obj("required",List.of("subject"),"not",obj("anyOf",List.of(obj("required",List.of("visitor")),obj("required",List.of("ticket"))))),
            obj("required",List.of("visitor","ticket"),"not",obj("required",List.of("subject")))));
        if(name.equals("ad-requests"))s.put("anyOf",List.of(
            obj("not",obj("anyOf",List.of(obj("required",List.of("visitor")),obj("required",List.of("ticket"))))),
            obj("required",List.of("visitor","ticket"),"not",obj("required",List.of("subject")))));
        if(p.containsKey("action")){
            var options=switch(name){
                case "identity" -> List.of("status","start","connect","clear","revoke","revokeAll");
                case "consents" -> List.of("status","grant","challenge","revoke");
                case "measurement" -> List.of("start","status","revoke");
                default -> throw new IllegalArgumentException(name);
            };
            p.put("action",obj("type","string","enum",options));
        }
        actions.put(name,s);
    }
    static {
        fields("environment",obj("type","string","enum",List.of("sandbox","live")));
        fields("slot",string(32,"^[A-Za-z0-9_-]+$"));
        fields("action",obj("type","string","enum",ACTIONS.split(" ")));
        fields("productId id previousId revision cents occurred through catalogRevision",obj("type","integer","minimum",1));
        fields("item",obj("type","integer","minimum",0));
        fields("category externalCode interest",CODE);
        fields("context",obj("type","object","properties",obj("category",CODE),"required",new String[]{"category"},"additionalProperties",false));
        fields("eventToken subject ref eventRef operationId measurementReceipt order scope ticket",string(64,"^[a-f0-9]{64}$"));
        fields("receipt",string(64,"^[a-f0-9]{32,64}$"));
        fields("token",string(64,ID));
        fields("eventId visitor requestId",string(100,ID));
        fields("source target sourceSite media",string(12,"^[a-z][a-z0-9_]{1,11}$"));
        fields("sku",SKU);
        fields("title",string(90,null));fields("landing",string(500,"^https?://[^\\s]+$"));
        fields("startDate endDate",string(10,"^(?:[0-9]{4}-[0-9]{2}-[0-9]{2})?$"));
        fields("image reelsImage",string(1500000,null));
        fields("price budget daily",obj("type",List.of("number","string"),"pattern","^[0-9]{1,8}(?:[.][0-9]{1,2})?$","minimum",0));
        fields("mode",obj("type","string","enum",List.of("CPC","VCPM")));
        fields("policy",obj("type","string","enum",List.of("AUTO","BROAD","RETARGET")));
        fields("consent available",obj("type","boolean"));
        fields("targets",obj("type","array","maxItems",100,"items",props.get("source")));
        fields("items",obj("type","array","minItems",1,"maxItems",300,"items",obj("oneOf",List.of(props.get("item"),SKU))));
        fields("clickRef",string(90,"^[1-9][0-9]{0,17}[.][a-f0-9]{64}$"));
        fields("code",string(12,"^[A-Za-z0-9]{12}$"));
        op("check","站点或广告位联调","","slot");
        op("products","建立或更新商品版本","title landing revision category available","productId sku");
        op("category-mappings","映射标准分类","externalCode category revision","");
        op("catalog","查询本站目录","","");
        op("campaigns","新建投放计划","requestId title image mode price budget daily","sku productId landing category startDate endDate reelsImage media policy previousId");
        op("list","查询本站计划","","");
        op("offline","商品下架","productId","catalogRevision");
        op("identity","账号授权","action subject","slot target source id ticket operationId through");
        op("consents","访客授权","visitor action","slot scope targets");
        op("erase","删除历史兴趣","subject items","through operationId");
        fields("type",obj("type","string","enum",List.of("VIEW","FAVORITE","ADD_CART")));
        op("behaviors","商城行为","type eventId occurred","productId sku subject visitor ticket category receipt catalogRevision");
        op("signal-proof","核对商城操作回执","eventRef receipt type occurred","sku productId");
        op("ad-requests","请求广告","slot requestId","context visitor subject ticket");
        fields("type",obj("type","string","enum",List.of("DISPLAY","VIEWABLE","CLICK")));
        op("ad-events","记录广告事件","slot type eventId eventToken","");
        op("measurement","独立效果授权","action sku clickRef sourceSite","");
        op("arrivals","提交到站","sku clickRef sourceSite consent","measurementReceipt");
        op("orders","提交订单声明","sku clickRef sourceSite consent order cents","measurementReceipt");
    }
    private static void bad(String rule,String field){
        throw new ApiError(400,"["+rule+"] "+field+" 不符合接入规范，请对照字段说明");
    }
    @SuppressWarnings("unchecked")
    private static void validate(String field,Object v,Map<String,Object> s){
        if(v==null)bad("D02",field);
        if(s.get("oneOf") instanceof List<?> a){
            validate(field,v,(Map<String,Object>)a.get(v instanceof String?1:0));return;
        }
        String ty=String.valueOf(s.get("type"));
        if(ty.equals("object")){
            if(!(v instanceof Map<?,?>))bad("D02",field);
            var map=(Map<?,?>)v;
            if(map.size()!=1||!map.containsKey("category"))bad("D01",field+".*");
            validate(field+".category",map.get("category"),CODE);return;
        }
        if(ty.equals("array")){
            if(!(v instanceof List<?>))bad("D02",field);
            var items=(List<?>)v;
            if(items.size()<(int)s.getOrDefault("minItems",0)||items.size()>(int)s.get("maxItems"))bad("D03",field);
            for(var item:items)validate(field+"[]",item,(Map<String,Object>)s.get("items"));
            return;
        }
        if(ty.equals("integer")){
            if(!(v instanceof Integer||v instanceof Long)||((Number)v).longValue()<(int)s.get("minimum"))bad("D02",field);return;
        }
        if(ty.equals("boolean")){if(!(v instanceof Boolean))bad("D02",field);return;}
        if(v instanceof Number n&&s.get("type") instanceof List<?>){
            if(!Double.isFinite(n.doubleValue())||n.doubleValue()<0)bad("D03",field);
            return;
        }
        if(!(v instanceof String))bad("D02",field);
        String t=(String)v;
        if(t.length()>(int)s.getOrDefault("maxLength",1500000))bad("D03",field);
        if(s.get("pattern") instanceof String p&&!t.matches(p))bad("D03",field);
        if(s.get("enum") instanceof List<?> items&&!items.contains(t))bad("D03",field);
        if(s.get("enum") instanceof String[] arr&&!Arrays.asList(arr).contains(t))bad("D03",field);
        if(Set.of("eventId","visitor","requestId","sku","category","context.category","externalCode","items[]","slot").contains(field)
                &&CONTACT.matcher(t).matches())bad("D04",field);
    }
    public static void checkWire(String path,Map<String,Object> data,boolean modern){
        String name=path.equals("privacy")?"identity":path;
        var spec=actions.get(name);
        if(spec==null){
            if(!modern&&Set.of("health","attributions","checkouts").contains(path)){
                Set<String> allowed=switch(path){
                    case "checkouts" -> Set.of("productId","requestId","order","cents","measurementReceipt");
                    case "attributions" -> Set.of("productId","sourceSite","clickRef","measurementReceipt");
                    default -> Set.of();
                };
                for(var e:data.entrySet()){
                    if(!allowed.contains(e.getKey()))bad("D01","$.*");
                    validate(e.getKey(),e.getValue(),props.get(e.getKey().equals("requestId")?"id":e.getKey()));
                }
                return;
            }
            throw new ApiError(404,"未登记的站点动作");
        }
        var allowed=(Map<?,?>)spec.get("properties");
        for(var e:data.entrySet()){
            String k=e.getKey();Object v=e.getValue();
            if(!modern){
                if(path.equals("ad-events")&&k.equals("requestId")){validate(k,v,props.get("id"));continue;}
                if(name.equals("ad-requests")&&k.equals("context")&&v instanceof String){validate("category",v,CODE);continue;}
                if(path.equals("privacy")){
                    if(Set.of("ref","code").contains(k)){validate(k,v,props.get(k));continue;}
                    if(k.equals("action")&&Set.of("claim","issue","confirm","measure","unmeasure").contains(str(data,k)))continue;
                }
                if(path.equals("ad-requests")&&k.equals("interest")||path.equals("ad-events")&&k.equals("token")||path.equals("erase")&&k.equals("item")){
                    validate(k,v,props.get(k));continue;
                }
            }
            if(!allowed.containsKey(k))bad("D01","$.*");
            @SuppressWarnings("unchecked") var property=(Map<String,Object>)allowed.get(k);
            validate(k,v,property);
        }
        for(String k:(String[])spec.get("required")){
            if(!modern&&(k.equals("environment")||path.equals("privacy")&&k.equals("subject")||
               path.equals("ad-requests")&&k.equals("requestId")||path.equals("ad-events")&&Set.of("eventToken","slot","eventId").contains(k)||
               path.equals("erase")&&k.equals("items")&&data.containsKey("item")))continue;
            if(!data.containsKey(k))bad("D05",k);
        }
        if(spec.containsKey("oneOf")&&data.containsKey("sku")==data.containsKey("productId"))bad("D06","sku/productId");
        if(name.equals("behaviors")||name.equals("ad-requests")){
            boolean guest=data.containsKey("visitor")||data.containsKey("ticket");
            if(guest&&(data.containsKey("subject")||!data.containsKey("visitor")||!data.containsKey("ticket")))bad("D06","visitor/ticket");
            if(!guest&&name.equals("behaviors")&&!data.containsKey("subject"))bad("D05","subject");
        }
    }
    // Wire examples only. No real subjects, event receipts or keys are exported.
    private static Map<String,Object> sample(String name){
        String subject="a".repeat(64),sku="AUDIO-101",click="1."+"b".repeat(64),receipt="c".repeat(64);
        var fields=switch(name){
            case "check" -> obj("environment","sandbox");
            case "products" -> obj("title","无线耳机","landing","https://shop.example.org/items/101",
                "revision",1,"category","audio","available",true,"sku",sku);
            case "category-mappings" -> obj("externalCode","headphones","category","audio","revision",1);
            case "catalog","list" -> obj();
            case "campaigns" -> obj("requestId","plan-01","sku",sku,"title","无线耳机","mode","CPC",
                "image","https://shop.example.org/images/101.jpg","price","0.50","budget","50","daily","5");
            case "offline" -> obj("productId",101,"catalogRevision",2);
            case "identity" -> obj("action","status","subject",subject);
            case "consents" -> obj("action","status","visitor","visitor-01");
            case "erase" -> obj("subject",subject,"items",List.of(sku));
            case "behaviors" -> obj("subject",subject,"type","VIEW","occurred",1798000000000L,
                "eventId","view-01","sku",sku,"receipt",receipt,"category","audio");
            case "signal-proof" -> obj("type","VIEW","occurred",1798000000000L,"sku",sku,
                "receipt",receipt,"eventRef","d".repeat(64));
            case "ad-requests" -> obj("slot","EXAMPLE_FEED","requestId","request-01","context",obj("category","audio"));
            case "ad-events" -> obj("slot","EXAMPLE_FEED","eventId","display-01","eventToken",receipt,"type","DISPLAY");
            case "measurement" -> obj("action","start","sku",sku,"sourceSite","example","clickRef",click);
            case "arrivals","orders" -> obj("consent",true,"sku",sku,"sourceSite","example","clickRef",click,"measurementReceipt",receipt);
            default -> throw new IllegalArgumentException(name);
        };
        if(name.equals("orders")){fields.put("order","e".repeat(64));fields.put("cents",5000);}
        fields.putIfAbsent("environment","live");
        checkWire(name,fields,true);
        return fields;
    }
    public static Map<String,Object> openapi(){
        var paths=obj();
        for(var entry:actions.entrySet()){
            var spec=entry.getValue();
            var responses=obj("200",obj("description","已处理，请检查响应状态及待核标记"),
                "400",obj("description","字段或业务校验未通过"),"403",obj("description","站点、环境或能力未获准"),
                "409",obj("description","编号或版本冲突"));
            if(entry.getKey().equals("ad-requests"))responses.put("204",obj("description","无合适广告"));
            paths.put("/"+entry.getKey(),obj("post",obj("summary",spec.get("title"),
                "operationId",entry.getKey(),"requestBody",obj("required",true,"content",obj("application/json",obj("schema",spec,"example",sample(entry.getKey())))),
                "responses",responses)));
        }
        return obj("openapi","3.1.0","info",obj("title","聚量智投 · 站点接入","version","4.0.0",
            "description","下列请求示例仅用于字段校验。替换示例时间、回执、商品和站点后再联调。错误规则 D01 多余字段、D02 类型、D03 取值、D04 联系信息、D05 缺字段、D06 组合冲突。请保留 X-Trace-Id。"),
            "servers",List.of(obj("url","/ads/api/v3")),"paths",paths,
            "components",obj("securitySchemes",obj("site",obj("type","apiKey","name","X-Site","in","header"),
                "credential",obj("type","apiKey","name","X-Key","in","header"))),
            "security",List.of(obj("site",List.of(),"credential",List.of())));
    }
}
