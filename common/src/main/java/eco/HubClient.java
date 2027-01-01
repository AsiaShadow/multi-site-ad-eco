package eco;

import java.net.URI;
import java.net.http.*;
import java.time.Duration;
import java.util.Map;
import static eco.Util.*;

public final class HubClient {
    private static final HttpClient http=HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(2)).build();
    public static HttpResponse<byte[]> post(String route,Map<?,?> data)throws Exception{
        var request=HttpRequest.newBuilder(URI.create(Db.config.getProperty("ads.api",Db.origin+"/ads/api")+"/hub/"+route))
            .timeout(Duration.ofMillis(route.equals("ad-requests")?750:4500))
            .header("Content-Type","application/json").header("X-Site",Db.site).header("X-Key",Db.key)
            .POST(HttpRequest.BodyPublishers.ofByteArray(Json.M.writeValueAsBytes(data))).build();
        return http.send(request,HttpResponse.BodyHandlers.ofByteArray());
    }
    public static long verifyClick(long product,String from,String ref,String receipt)throws Exception{
        if(receipt.isEmpty())return 0;
        if(product<1||!ref.matches("[1-9][0-9]{0,17}[.][0-9a-f]{64}")||!from.matches("[a-z][a-z0-9_]{1,11}"))return 0;
        var result=post("attributions",obj("productId",product,"sourceSite",from,"clickRef",ref,"measurementReceipt",receipt));
        if(result.statusCode()!=200)return 0;
        var m=Json.parse(result.body());
        return Boolean.TRUE.equals(m.get("valid"))?num(m,"requestId"):0;
    }
    static void close(){http.close();}
}
