package eco;

import java.util.*;
import static eco.ApiError.*;
import static eco.Util.*;

/** Versioned HTTP resources share validation and service logic with legacy adapters. */
final class PartnerResources {
    static String route(String verb,String path,Map<String,Object> data){
        if(verb.equals("GET")&&path.equals("products"))return "catalog";
        if(verb.equals("GET")&&path.equals("campaigns"))return "list";
        if(verb.equals("PUT")&&path.matches("products/[1-9][0-9]{0,17}")){
            data.put("productId",Long.valueOf(path.substring(9)));
            return "products";
        }
        if(verb.equals("PUT")&&path.matches("category-mappings/[a-zA-Z0-9_.-]{1,64}")){
            data.put("externalCode",path.substring(path.indexOf('/')+1));
            return "category-mappings";
        }
        if(verb.equals("POST")&&Set.of("campaigns","ad-requests","ad-events","behaviors","privacy","erase","check","attributions").contains(path))return path;
        throw new ApiError(404,"接口或方法不存在");
    }
}
