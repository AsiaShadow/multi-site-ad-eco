package eco;

import jakarta.servlet.annotation.WebServlet;
import jakarta.servlet.http.*;
import java.io.*;
import java.util.*;
import static eco.ApiError.*;
import static eco.Util.*;

/** A delegated site may start a prompt, but its API key cannot approve it. */
@WebServlet("/api/measurement-decision")
public final class MeasurementPrompt extends HttpServlet {
    protected void doPost(HttpServletRequest request,HttpServletResponse response)throws IOException{
        permit(Db.origin.equals(request.getHeader("Origin"))&&"same-origin".equals(request.getHeader("Sec-Fetch-Site")));
        var m=Json.read(request);
        check(m.keySet().equals(Set.of("challenge","action")),"无效请求");
        String action=field(m,"action",10),code=field(m,"challenge",64);
        check(code.matches("[a-f0-9]{64}"),"无效请求");
        var session=request.getSession(true);
        if(!"preview".equals(action))permit(digest(code).equals(session.getAttribute("measurePrompt")));
        try(var d=new Dao()){
            Object result=EffectConsent.decide(d,code,action);
            if("preview".equals(action))session.setAttribute("measurePrompt",digest(code));
            else session.removeAttribute("measurePrompt");
            Json.send(response,result);
        }catch(ApiError e){throw e;}catch(Exception ex){throw new IOException(ex);}
    }
}

