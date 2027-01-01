package eco;

import java.net.URI;
import java.util.*;
import static eco.Util.*;
import static eco.ApiError.*;

/** A merchant owns a wallet and offers, never the marketplace host or a partner key. */
final class MerchantDao {
    static Object register(Dao d,Map<String,Object> m)throws Exception{
        String username=field(m,"username",40),pass=field(m,"password",128);
        String name=field(m,"name",60),contact=field(m,"contact",100),kind=field(m,"kind",16);
        check(username.matches("[\\p{L}0-9_]{3,40}")&&pass.length()>=8,"账号至少 3 个字符，密码至少 8 位");
        check(Set.of("PERSONAL","COMPANY").contains(kind),"请选择个人或企业");
        String site="s"+token().substring(0,11),salt=token();
        String hash=password(pass,salt);
        d.begin();
        long uid=d.insert("INSERT INTO users(username,role,salt,pass) VALUES(?,'ADVERTISER',?,?)",username,salt,hash);
        d.update("INSERT INTO members(site,name,kind,owner_id,balance) VALUES(?,?,'ADVERTISER',?,100000000)",site,name,uid);
        d.update("INSERT INTO merchants(site,kind,contact) VALUES(?,?,?)",site,kind,contact);
        d.commit();
        return obj("ok",true,"site",site);
    }
    static Map<String,Object> parse(String url){
        URI u=URI.create(url);
        check("https".equalsIgnoreCase(u.getScheme())&&u.getHost()!=null&&u.getPort()==-1
            &&u.getRawUserInfo()==null&&u.getRawFragment()==null,"请输入完整的 HTTPS 商品详情地址");
        String host=u.getHost().toLowerCase(Locale.ROOT),path=u.getRawPath();
        String type="PRODUCT",id="",market="",query=Objects.toString(u.getRawQuery(),"");
        for(String part:query.isEmpty()?List.<String>of():Arrays.asList(query.split("&",-1))){
            if(part.matches("id=[1-9][0-9]{0,24}")&&id.isEmpty())id=part.substring(3);
            else check(part.matches("(spm|utm_[a-z]+|ref|tag|th|psc|skuId)=[a-zA-Z0-9_.~-]{1,150}"),"请删除无关参数，保留原始商品链接");
        }
        if(host.equals("item.taobao.com")||host.equals("detail.tmall.com")){
            check(path.equals("/item.htm")&&!id.isEmpty(),"请保留唯一的商品 id");
            market=host.equals("item.taobao.com")?"淘宝":"天猫";
            path+="?id="+id;
        }else if(host.equals("item.jd.com")&&path.matches("/[1-9][0-9]{0,24}\\.html")&&id.isEmpty()){
            market="京东";id=path.substring(1,path.length()-5);
        }else if(Set.of("www.amazon.com","www.amazon.co.jp","www.amazon.co.uk","www.amazon.de").contains(host)
            &&path.matches("/dp/[A-Za-z0-9]{10}/?")&&id.isEmpty()){
            market="Amazon";id=path.substring(4,14).toUpperCase(Locale.ROOT);path="/dp/"+id;
         }else if(query.isEmpty()&&host.matches("shop[1-9][0-9]{2,19}[.]taobao[.]com")&&(path.isEmpty()||path.equals("/"))){
            market="淘宝";type="STORE";id="S-"+host.substring(4,host.indexOf('.'));path="/";
        }else if(query.isEmpty()&&host.equals("mall.jd.com")&&path.matches("/index-[1-9][0-9]{2,19}[.]html")){
            market="京东";type="STORE";id="S-"+path.substring(7,path.length()-5);
        }else if(query.isEmpty()&&host.equals("pro.jd.com")&&path.matches("/mall/active/[a-zA-Z0-9_-]{4,64}/index[.]html")){
            market="京东";type="EVENT";id="E-"+digest(path).substring(0,32);
        }else throw new ApiError(400,"请使用支持的商品、店铺或活动原始链接，暂不支持短链");
        return obj("destinationType",type,"landing","https://"+host+path,"marketplace",market,"externalId",id);
    }
    static boolean merchant(Dao d,String site)throws Exception{
        return d.one("SELECT 1 FROM merchants WHERE site=?",site)!=null;
    }
    static String resolve(Dao d,String site,Map<String,Object> m)throws Exception{
        var parsed=parse(field(m,"landing",500));
        String store=field(m,"store",60),url=str(parsed,"landing");
        check(Boolean.TRUE.equals(m.get("declaration")),"请确认有权推广商品和使用素材");
        for(String key:List.of("image","reelsImage")){
            String image=str(m,key);
            if(image.isEmpty()&&key.equals("reelsImage"))continue;
            check(image.startsWith("data:image/")&&image.length()<=1500000,"请上传本地素材");
            var bytes=Base64.getDecoder().decode(image.substring(image.indexOf(',')+1));
            check(bytes.length>12&&switch(image.substring(0,image.indexOf(',')+1)){
                case "data:image/jpeg;base64," -> bytes[0]==-1&&bytes[1]==-40;
                case "data:image/png;base64," -> bytes[0]==-119&&bytes[1]==80&&bytes[2]==78&&bytes[3]==71;
                case "data:image/webp;base64," -> bytes[0]==82&&bytes[8]==87&&bytes[9]==69&&bytes[10]==66&&bytes[11]==80;
                default -> false;
            },"请上传有效的 JPG、PNG 或 WebP 图片");
        }
        if(m.containsKey("storeId")){
            permit(d.one("SELECT id FROM shop_profiles WHERE id=? AND advertiser=? AND name=? AND enabled=1 FOR UPDATE",num(m,"storeId"),site,store)!=null);
        }else{
            d.update("INSERT IGNORE INTO shop_profiles(advertiser,name) VALUES(?,?)",site,store);
            check(d.one("SELECT id FROM shop_profiles WHERE advertiser=? AND name=? AND enabled=1 FOR UPDATE",site,store)!=null,"店铺已停用");
        }
        d.update("INSERT IGNORE INTO offers(advertiser,store,marketplace,externalId,landing) VALUES(?,?,?,?,?)",
            site,store,parsed.get("marketplace"),parsed.get("externalId"),url);
        var row=d.one("SELECT id FROM offers WHERE advertiser=? AND store=? AND marketplace=? AND externalId=? AND landing=?",
            site,store,parsed.get("marketplace"),parsed.get("externalId"),url);
        m.put("productId",row.get("id"));return url;
    }
}
