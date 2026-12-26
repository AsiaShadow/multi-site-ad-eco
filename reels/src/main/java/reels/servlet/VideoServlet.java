package reels.servlet;

import jakarta.servlet.annotation.WebServlet;
import jakarta.servlet.http.HttpServlet;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import reels.dao.VideoDao;
import reels.dao.VideoInteractionDao;
import reels.model.ShortVideo;
import reels.util.Maps;

import java.io.IOException;
import java.sql.Connection;
import java.util.*;

@WebServlet(urlPatterns = {"/api/local/videos", "/api/local/videos/*"})
public class VideoServlet extends HttpServlet {
    private final VideoDao videoDao = new VideoDao();
    private final VideoInteractionDao interactionDao = new VideoInteractionDao();

    @Override
    protected void doGet(HttpServletRequest req, HttpServletResponse resp) throws IOException {
        long userId = eco.Auth.id(req);
        String pathInfo = req.getPathInfo();

        try (Connection conn = eco.Db.open()) {
            if (pathInfo == null || "/".equals(pathInfo)) {
                String category = req.getParameter("category");
                String q = req.getParameter("q");
                List<ShortVideo> list = videoDao.list(conn, category, q);
                Set<Long> likedIds = interactionDao.findLikedIds(conn, userId);
                Set<Long> bookmarkedIds = interactionDao.findBookmarkedIds(conn, userId);
                Map<Long, Integer> progress = videoDao.getProgressMap(conn, userId);
                Map<Long, Integer> commentCounts = videoDao.countCommentsAll(conn);

                List<Map<String, Object>> items = new ArrayList<>();
                for (ShortVideo v : list) {
                    Map<String, Object> m = v.toMap();
                    m.put("liked", likedIds.contains(v.id));
                    m.put("bookmarked", bookmarkedIds.contains(v.id));
                    m.put("lastPositionSec", progress.getOrDefault(v.id, 0));
                    m.put("commentCount", commentCounts.getOrDefault(v.id, 0));
                    items.add(m);
                }

                Map<String, Object> res = new LinkedHashMap<>();
                res.put("items", items);
                res.put("total", items.size());
                eco.Json.send(resp, res);
                return;
            }

            long id = Maps.parseId(pathInfo);
            String action = Maps.subPath(pathInfo);
            if (id > 0 && "comments".equals(action)) {
                Map<String, Object> res = new LinkedHashMap<>();
                res.put("items", interactionDao.listComments(conn, id));
                eco.Json.send(resp, res);
                return;
            }
            Maps.sendError(resp, 404, "资源不存在");
        } catch (Exception e) {
            Maps.sendError(resp, 500, "加载视频失败: " + e.getMessage());
        }
    }

    @Override
    protected void doPost(HttpServletRequest req, HttpServletResponse resp) throws IOException {
        long userId = eco.Auth.id(req);
        String pathInfo = req.getPathInfo();
        long id = Maps.parseId(pathInfo);
        String action = Maps.subPath(pathInfo);
        if (id <= 0) {
            Maps.sendError(resp, 400, "无效视频编号");
            return;
        }

        try (Connection conn = eco.Db.open()) {
            if ("view".equals(action)) {
                videoDao.incrementView(conn, id);
                eco.Json.send(resp, Map.of("ok", true));
                return;
            }
            if ("progress".equals(action)) {
                if (userId > 0) {
                    Map<String, Object> body = eco.Json.read(req);
                    videoDao.saveProgress(conn, userId, id, Maps.integer(body, "positionSec", 0));
                }
                eco.Json.send(resp, Map.of("saved", userId > 0));
                return;
            }
            if (userId <= 0) {
                Maps.sendError(resp, 401, "请先登录后再互动");
                return;
            }
            if ("like".equals(action)) {
                eco.Json.send(resp, interactionDao.toggleLike(conn, userId, id));
                return;
            }
            if ("bookmark".equals(action)) {
                eco.Json.send(resp, interactionDao.toggleBookmark(conn, userId, id));
                return;
            }
            if ("comments".equals(action)) {
                Map<String, Object> body = eco.Json.read(req);
                String content = Maps.str(body, "content", "");
                String authorName = Maps.str(body, "authorName", "视界观众#" + userId);
                if (content.isEmpty()) {
                    Maps.sendError(resp, 400, "评论不能为空");
                    return;
                }
                resp.setStatus(201);
                eco.Json.send(resp, interactionDao.addComment(conn, id, userId, authorName, content));
                return;
            }
            Maps.sendError(resp, 404, "未知操作");
        } catch (Exception e) {
            Maps.sendError(resp, 500, "操作失败: " + e.getMessage());
        }
    }
}
