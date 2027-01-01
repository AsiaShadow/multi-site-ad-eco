package news.servlet;

import eco.*;
import news.dao.EditorialDao;
import java.io.IOException;
import java.sql.SQLException;
import java.util.*;
import jakarta.servlet.annotation.WebServlet;
import jakarta.servlet.http.*;
import static eco.Util.*;
import static eco.ApiError.*;

@WebServlet({"/api/local/topics","/api/local/editor"})
public final class TopicServlet extends HttpServlet {
    @Override protected void service(HttpServletRequest req,HttpServletResponse resp)throws IOException{
        boolean get=req.getMethod().equals("GET");
        if(!get&&!"POST".equals(req.getMethod())) throw new ApiError(405,"请求方式无效");
        long uid=Auth.id(req);
        if(uid<=0)throw new ApiError(401,"请先登录");
        try(var d=new Dao()){
            if(req.getServletPath().endsWith("/editor")){
                permit("EDITOR".equals(Auth.role(req)));
                if(!get){
                    var body=Json.read(req);
                    check(body.get("withdrawn") instanceof Boolean,"请选择操作");
                    boolean remove=Boolean.TRUE.equals(body.get("withdrawn"));
                    long articleId=num(body,"id");
                    d.begin();
                    EditorialDao.syncLegacyWithdraw(d,articleId,remove,uid,Auth.role(req));
                    if(d.update("UPDATE news_articles SET withdrawn=? WHERE id=? AND withdrawn=? AND published_at<=NOW()",remove,articleId,!remove)!=1)
                        throw new ApiError(409,"文章状态已变化，请刷新");
                    d.commit();
                }
                Json.send(resp,obj("items",d.list("SELECT id,title,channel,withdrawn FROM news_articles WHERE published_at<=NOW() ORDER BY published_at DESC,id")));
                return;
            }
            if(!get){
                var body=Json.read(req);
                String topic=field(body,"topic",80);
                check(body.get("enabled") instanceof Boolean,"请选择关注状态");
                if(Boolean.TRUE.equals(body.get("enabled"))){
                    check(d.one("SELECT 1 FROM news_articles WHERE withdrawn=0 AND published_at<=NOW() AND (channel=? OR FIND_IN_SET(?,tags)>0) LIMIT 1",topic,topic)!=null,"没有可关注的公开主题");
                    d.update("INSERT IGNORE INTO topic_follows(uid,topic) VALUES(?,?)",uid,topic);
                }else d.update("DELETE FROM topic_follows WHERE uid=? AND topic=?",uid,topic);
            }
            Json.send(resp,obj("topics",d.list("SELECT topic FROM topic_follows WHERE uid=? ORDER BY created DESC,topic",uid).stream().map(row->row.get("topic")).toList()));
        }catch(SQLException e){throw new IOException(e);}
    }
}
