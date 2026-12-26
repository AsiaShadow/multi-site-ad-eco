package news.servlet;

import jakarta.servlet.annotation.WebServlet;
import jakarta.servlet.http.HttpServlet;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import news.dao.InteractionDao;
import news.util.Maps;

import java.io.IOException;
import java.sql.Connection;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

@WebServlet(urlPatterns = {"/api/local/bookmarks"})
public class BookmarkServlet extends HttpServlet {
    private final InteractionDao interactionDao = new InteractionDao();

    @Override
    protected void doGet(HttpServletRequest req, HttpServletResponse resp) throws IOException {
        long userId = eco.Auth.id(req);
        if (userId <= 0) {
            Maps.sendError(resp, 401, "请先登录查看收藏文章");
            return;
        }
        try (Connection conn = eco.Db.open()) {
            List<Map<String, Object>> items = interactionDao.listBookmarks(conn, userId);
            Map<String, Object> res = new LinkedHashMap<>();
            res.put("items", items);
            res.put("total", items.size());
            eco.Json.send(resp, res);
        } catch (Exception e) {
            Maps.sendError(resp, 500, "获取收藏失败: " + e.getMessage());
        }
    }
}
