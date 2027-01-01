package mall.servlet;
import jakarta.servlet.*;
import jakarta.servlet.annotation.WebFilter;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;

@WebFilter("/recommend.html")
public class ChoicePageFilter implements Filter {
    public void doFilter(ServletRequest req,ServletResponse res,FilterChain chain)throws IOException,ServletException{
        var r=(HttpServletResponse)res;
        r.setHeader("Content-Security-Policy","frame-ancestors 'none'");
        r.setHeader("X-Frame-Options","DENY");
        r.setHeader("Cache-Control","no-store");
        chain.doFilter(req,res);
    }
}
