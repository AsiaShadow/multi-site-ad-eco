package news.servlet;

import jakarta.servlet.annotation.WebServlet;
import jakarta.servlet.http.HttpServlet;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import news.dao.ArticleDao;
import news.dao.InteractionDao;
import news.model.Article;
import news.util.Maps;

import java.io.IOException;
import java.sql.Connection;
import java.util.*;

@WebServlet(urlPatterns = {"/api/local/articles", "/api/local/articles/*"})
public class ArticleServlet extends HttpServlet {
    private final ArticleDao articleDao = new ArticleDao();
    private final InteractionDao interactionDao = new InteractionDao();

    @Override
    protected void doGet(HttpServletRequest req, HttpServletResponse resp) throws IOException {
        String pathInfo = req.getPathInfo();
        long userId = eco.Auth.id(req);

        try (Connection conn = eco.Db.open()) {
            if (pathInfo == null || "/".equals(pathInfo)) {
                String channel = req.getParameter("channel");
                String q = req.getParameter("q");

                List<Map<String, Object>> items = new ArrayList<>();
                for (Article a : articleDao.list(conn, channel, q)) {
                    items.add(a.toMap(false));
                }
                List<Map<String, Object>> featured = new ArrayList<>();
                for (Article a : articleDao.featured(conn, 4)) {
                    featured.add(a.toMap(false));
                }
                List<Map<String, Object>> hot = new ArrayList<>();
                for (Article a : articleDao.hotRanking(conn, 8)) {
                    hot.add(a.toMap(false));
                }

                Map<String, Object> res = new LinkedHashMap<>();
                res.put("items", items);
                res.put("featured", featured);
                res.put("hot", hot);
                res.put("total", items.size());
                eco.Json.send(resp, res);
                return;
            }

            long id = Maps.parseId(pathInfo);
            if (id <= 0) {
                Maps.sendError(resp, 400, "无效文章编号");
                return;
            }
            Article a = articleDao.findById(conn, id);
            if (a == null) {
                Maps.sendError(resp, 404, "文章不存在");
                return;
            }
            articleDao.incrementView(conn, id);
            a.viewCount += 1;

            Map<String, Object> res = a.toMap(true);
            res.put("liked", interactionDao.isLiked(conn, userId, id));
            res.put("bookmarked", interactionDao.isBookmarked(conn, userId, id));
            res.put("comments", interactionDao.listComments(conn, id));
            List<Map<String, Object>> related = new ArrayList<>();
            for (Article r : articleDao.related(conn, a.channel, id, 4)) {
                related.add(r.toMap(false));
            }
            res.put("related", related);
            eco.Json.send(resp, res);
        } catch (Exception e) {
            Maps.sendError(resp, 500, "加载文章失败: " + e.getMessage());
        }
    }

    @Override
    protected void doPost(HttpServletRequest req, HttpServletResponse resp) throws IOException {
        long userId = eco.Auth.id(req);
        if (userId <= 0) {
            Maps.sendError(resp, 401, "请先登录后再进行互动");
            return;
        }
        String pathInfo = req.getPathInfo();
        long id = Maps.parseId(pathInfo);
        String action = Maps.subPath(pathInfo);
        if (id <= 0) {
            Maps.sendError(resp, 400, "无效文章编号");
            return;
        }

        try (Connection conn = eco.Db.open()) {
            if(articleDao.findById(conn,id)==null){ Maps.sendError(resp,404,"报道已撤回或不存在");return; }
            if ("like".equals(action)) {
                eco.Json.send(resp, interactionDao.toggleLike(conn, userId, id));
                return;
            }
            if ("bookmark".equals(action)) {
                boolean bookmarked = interactionDao.toggleBookmark(conn, userId, id);
                eco.Json.send(resp, Map.of("bookmarked", bookmarked));
                return;
            }
            if ("comments".equals(action)) {
                Map<String, Object> body = eco.Json.read(req);
                String content = Maps.str(body, "content", "");
                String authorName = Maps.str(body, "authorName", "潮汐读者#" + userId);
                if (content.isEmpty()) {
                    Maps.sendError(resp, 400, "评论内容不能为空");
                    return;
                }
                resp.setStatus(201);
                eco.Json.send(resp, interactionDao.addComment(conn, id, userId, authorName, content));
                return;
            }
            Maps.sendError(resp, 404, "未知操作");
        } catch (Exception e) {
            Maps.sendError(resp, 500, "互动操作失败: " + e.getMessage());
        }
    }
}
