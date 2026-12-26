package mall.servlet;

import jakarta.servlet.annotation.WebServlet;
import jakarta.servlet.http.HttpServlet;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import mall.dao.FavoriteDao;
import mall.util.Maps;

import java.io.IOException;
import java.sql.Connection;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

@WebServlet(urlPatterns = {"/api/local/favorites", "/api/local/favorites/*"})
public class FavoriteServlet extends HttpServlet {
    private final FavoriteDao favoriteDao = new FavoriteDao();

    @Override
    protected void doGet(HttpServletRequest req, HttpServletResponse resp) throws IOException {
        long userId = eco.Auth.id(req);
        if (userId <= 0) {
            Maps.sendError(resp, 401, "请先登录查看收藏");
            return;
        }
        try (Connection conn = eco.Db.open()) {
            List<Map<String, Object>> items = favoriteDao.listByUser(conn, userId);
            Map<String, Object> data = new LinkedHashMap<>();
            data.put("items", items);
            data.put("total", items.size());
            eco.Json.send(resp, Maps.ok(data));
        } catch (Exception e) {
            Maps.sendError(resp, 500, "获取收藏失败: " + e.getMessage());
        }
    }

    @Override
    protected void doPost(HttpServletRequest req, HttpServletResponse resp) throws IOException {
        long userId = eco.Auth.id(req);
        if (userId <= 0) {
            Maps.sendError(resp, 401, "请先登录后再收藏商品");
            return;
        }
        long productId = Maps.parseId(req.getPathInfo());
        if (productId <= 0) {
            Map<String, Object> body = eco.Json.read(req);
            productId = Maps.lng(body, "productId", -1);
        }
        if (productId <= 0) {
            Maps.sendError(resp, 400, "缺少商品编号");
            return;
        }
        try (Connection conn = eco.Db.open()) {
            boolean favorited = favoriteDao.toggle(conn, userId, productId);
            Map<String, Object> data = new LinkedHashMap<>();
            data.put("productId", productId);
            data.put("favorited", favorited);
            eco.Json.send(resp, Maps.ok(data));
        } catch (Exception e) {
            Maps.sendError(resp, 500, "收藏操作失败: " + e.getMessage());
        }
    }

    @Override
    protected void doDelete(HttpServletRequest req, HttpServletResponse resp) throws IOException {
        long userId = eco.Auth.id(req);
        if (userId <= 0) {
            Maps.sendError(resp, 401, "请先登录");
            return;
        }
        long productId = Maps.parseId(req.getPathInfo());
        if (productId <= 0) {
            Maps.sendError(resp, 400, "缺少商品编号");
            return;
        }
        try (Connection conn = eco.Db.open()) {
            favoriteDao.remove(conn, userId, productId);
            Map<String, Object> data = new LinkedHashMap<>();
            data.put("productId", productId);
            data.put("favorited", false);
            eco.Json.send(resp, Maps.ok(data));
        } catch (Exception e) {
            Maps.sendError(resp, 500, "取消收藏失败: " + e.getMessage());
        }
    }
}
