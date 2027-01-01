package eco;

import java.net.URI;
import java.sql.SQLException;
import java.util.*;
import static eco.ApiError.*;
import static eco.Util.*;

/** Public destinations only. Authentication, callbacks and backend credentials stay deployment-bound. */
final class SiteAddressDao {
    private static final List<String> SITES=List.of("ads","mall","news","reels");
    private final Map<String,Object> row;
    final Map<String,String> origins=new LinkedHashMap<>(), defaults=new LinkedHashMap<>();

    SiteAddressDao(Dao d)throws SQLException {
        this(d.one("SELECT * FROM site_addresses WHERE id=1"));
    }
    // Ad requests already carry the two URL columns in the slot query.
    SiteAddressDao(Map<String,Object> row){
        this.row=row;
        for(String site:SITES){
            String installed=Db.config.getProperty("origin."+site,Db.origin);
            defaults.put(site,installed);
            origins.put(site,Objects.toString(row.get(site),installed));
        }
    }
    String mallOrigin(){
        return Objects.toString(row.get("mall"),Db.config.getProperty("origin.mall",""));
    }
    String assetsBase(){
        // Only the independent Ads bundle ships a mirror under /ads/mall/images.
        if(Db.config.containsKey("assets.base"))return origins.get("ads")+"/ads";
        return mallOrigin();
    }
    Object view(){
        return obj("revision",row.get("revision"),"changedAt",row.get("changed_at"),
            "origins",origins,"defaults",defaults);
    }

    private static String canonical(String value,String site){
        String error=site+" 地址无效，请检查协议、IP 或域名及端口";
        URI uri;
        try{uri=URI.create(value);}
        catch(IllegalArgumentException e){throw new ApiError(400,error);}
        String host=Objects.toString(uri.getHost(),"").toLowerCase(Locale.ROOT);
        String scheme=Objects.toString(uri.getScheme(),"").toLowerCase(Locale.ROOT);
        int port=uri.getPort();
        check(!host.isBlank()&&host.length()<=253&&host.matches("[a-z0-9.-]+")&&!host.endsWith(".")
            &&uri.getRawUserInfo()==null&&uri.getRawQuery()==null&&uri.getRawFragment()==null
            &&"".equals(uri.getRawPath())&&!value.endsWith(":")&&(port==-1||port>0&&port<=65535),error);
        // Reject ambiguous numeric hosts that browsers interpret as octal, hex or shortened IPv4.
        if(host.matches("[0-9.]+")){
            String[] parts=host.split("\\.");
            check(parts.length==4,error);
            for(String part:parts)check(part.matches("0|[1-9][0-9]{0,2}")&&Integer.parseInt(part)<=255,error);
        }else check(host.contains(".")||host.equals("localhost"),error);
        boolean secure=scheme.equals("https");
        check(secure||scheme.equals("http")&&Set.of("localhost","127.0.0.1").contains(host),
            "分站地址请使用 HTTPS，HTTP 仅供本机演示");
        return scheme+"://"+host+(port==-1||port==(secure?443:80)?"":":"+port);
    }
    static Object save(Dao d,long uid,Map<String,Object> body)throws SQLException {
        check(str(body,"revision").matches("[0-9]{1,18}"),"请先重新加载地址");
        var current=new SiteAddressDao(d);
        var overrides=new LinkedHashMap<String,String>();
        for(String site:SITES){
            var address=canonical(field(body,site,280),site);
            overrides.put(site,address.equals(current.defaults.get(site))?null:address);
        }
        if(d.update("""
                UPDATE site_addresses SET ads=?,mall=?,news=?,reels=?,revision=revision+1,
                changed_at=NOW(3),changed_by=? WHERE id=1 AND revision=?
                """,overrides.get("ads"),overrides.get("mall"),overrides.get("news"),overrides.get("reels"),
                uid,num(body,"revision"))!=1)
            throw new ApiError(409,"其他管理员已更新地址，请重新加载后再修改");
        return new SiteAddressDao(d).view();
    }
}
