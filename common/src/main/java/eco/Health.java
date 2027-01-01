package eco;
import jakarta.servlet.annotation.WebServlet;
import jakarta.servlet.http.*;
import java.io.*;
import static eco.Util.*;

@WebServlet("/health")
public class Health extends HttpServlet{
    protected void doGet(HttpServletRequest req,HttpServletResponse res)throws IOException{
        try(var d=new Dao()){
            d.one("SELECT 1");
            var result=obj("site",Db.site,"version","4.0","database","ok");
            if(!"ads".equals(Db.site)){
                try{result.put("platform",HubClient.post("health",obj()).statusCode()==200?"ok":"denied");}
                catch(Exception ignored){result.put("platform","offline");}
            }
            Json.send(res,result);
        }catch(Exception e){res.sendError(503);}
    }
}
