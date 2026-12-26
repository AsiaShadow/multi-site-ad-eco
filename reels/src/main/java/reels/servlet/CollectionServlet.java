package reels.servlet;

import jakarta.servlet.annotation.WebServlet;
import jakarta.servlet.http.HttpServlet;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import reels.dao.VideoInteractionDao;
import reels.util.Maps;

import java.io.IOException;
import java.sql.Connection;
import java.util.LinkedHashMap;
import java.util.Map;

@WebServlet(urlPatterns = {"/api/local/collections"})
public class CollectionServlet extends HttpServlet {
    private final VideoInteractionDao interactionDao = new VideoInteractionDao();

    @Override
    protected void doGet(HttpServletRequest req, HttpServletResponse resp) throws IOException {
        long userId = eco.Auth.id(req);
        if (userId <= 0) {
            Maps.sendError(resp, 401, "请先登录查看收藏视频");
            return;
        }
        try (Connection conn = eco.Db.open()) {
            Map<String, Object> res = new LinkedHashMap<>();
            res.put("items", interactionDao.listBookmarkedVideos(conn, userId));
            eco.Json.send(resp, res);
        } catch (Exception e) {
            Maps.sendError(resp, 500, "读取收藏失败: " + e.getMessage());
        }
    }
}
