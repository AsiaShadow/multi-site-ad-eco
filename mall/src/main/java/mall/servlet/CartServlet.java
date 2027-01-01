package mall.servlet;

import jakarta.servlet.annotation.WebServlet;
import jakarta.servlet.http.HttpServlet;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import mall.dao.CartDao;
import mall.dao.ProductDao;
import mall.model.Product;
import mall.util.Maps;

import java.io.IOException;
import java.sql.Connection;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

@WebServlet(urlPatterns = {"/api/local/cart", "/api/local/cart/*"})
public class CartServlet extends HttpServlet {
    private final CartDao cartDao = new CartDao();
    private final ProductDao productDao = new ProductDao();

    @Override
    protected void doGet(HttpServletRequest req, HttpServletResponse resp) throws IOException {
        long userId = eco.Auth.id(req);
        if (userId <= 0) {
            Map<String, Object> empty = new LinkedHashMap<>();
            empty.put("items", List.of());
            empty.put("totalCount", 0);
            empty.put("totalCents", 0L);
            eco.Json.send(resp, Maps.ok(empty));
            return;
        }
        try (Connection conn = eco.Db.open()) {
            eco.Json.send(resp, Maps.ok(buildCartSummary(conn, userId)));
        } catch (Exception e) {
            Maps.sendError(resp, 500, "读取购物袋失败: " + e.getMessage());
        }
    }

    @Override
    protected void doPost(HttpServletRequest req, HttpServletResponse resp) throws IOException {
        long userId = eco.Auth.id(req);
        if (userId <= 0) {
            Maps.sendError(resp, 401, "请先登录后再加入购物袋");
            return;
        }
        try (Connection conn = eco.Db.open()) {
            Map<String, Object> body = eco.Json.read(req);
            if("/simulate".equals(req.getPathInfo())){
                conn.setAutoCommit(false);
                try{
                    var checkout=cartDao.simulateCheckout(conn,userId,body.get("items"));
                    mall.dao.OrderDao.record(conn,userId,checkout,Boolean.TRUE.equals(body.get("measure")));
                    var summary=buildCartSummary(conn,userId);
                    conn.commit();
                    eco.Json.send(resp,Maps.ok(summary));
                }catch(IllegalArgumentException ex){
                    conn.rollback();
                    Maps.sendError(resp,409,ex.getMessage());
                }
                return;
            }
            long productId = Maps.lng(body, "productId", -1);
            String specLabel = Maps.str(body, "specLabel", "默认规格");
            int qty = Maps.integer(body, "quantity", 1);
            if (productId <= 0) {
                Maps.sendError(resp, 400, "缺少商品编号");
                return;
            }
            Product p = productDao.findById(conn, productId);
            if (p == null) {
                Maps.sendError(resp, 404, "商品不存在");
                return;
            }
            if (!"ON_SALE".equals(p.status)) {
                Maps.sendError(resp, 400, "该商品已下架，暂不可加入购物袋");
                return;
            }
            if (p.stock <= 0) {
                Maps.sendError(resp, 400, "该商品暂时缺货");
                return;
            }
            conn.setTransactionIsolation(Connection.TRANSACTION_READ_COMMITTED);
            conn.setAutoCommit(false);
            cartDao.addOrIncrement(conn, userId, productId, specLabel, Math.max(1,qty));
            cartDao.validateStock(conn,userId,productId);
            conn.commit();
            eco.Json.send(resp, Maps.ok(buildCartSummary(conn, userId)));
        } catch (IllegalArgumentException e) {
            Maps.sendError(resp,400,e.getMessage());
        } catch (Exception e) {
            Maps.sendError(resp, 500, "加入购物袋失败: " + e.getMessage());
        }
    }

    @Override
    protected void doPut(HttpServletRequest req, HttpServletResponse resp) throws IOException {
        long userId = eco.Auth.id(req);
        if (userId <= 0) {
            Maps.sendError(resp, 401, "请先登录");
            return;
        }
        long cartId = Maps.parseId(req.getPathInfo());
        if (cartId <= 0) {
            Maps.sendError(resp, 400, "缺少条目编号");
            return;
        }
        try (Connection conn = eco.Db.open()) {
            Map<String, Object> body = eco.Json.read(req);
            int qty = Maps.integer(body, "quantity", 1);
            conn.setTransactionIsolation(Connection.TRANSACTION_READ_COMMITTED);
            conn.setAutoCommit(false);
            cartDao.updateQuantity(conn, userId, cartId, qty);
            conn.commit();
            eco.Json.send(resp, Maps.ok(buildCartSummary(conn, userId)));
        } catch (IllegalArgumentException e) {
            Maps.sendError(resp,400,e.getMessage());
        } catch (Exception e) {
            Maps.sendError(resp, 500, "更新购物袋失败: " + e.getMessage());
        }
    }

    @Override
    protected void doDelete(HttpServletRequest req, HttpServletResponse resp) throws IOException {
        long userId = eco.Auth.id(req);
        if (userId <= 0) {
            Maps.sendError(resp, 401, "请先登录");
            return;
        }
        String pathInfo = req.getPathInfo();
        try (Connection conn = eco.Db.open()) {
            if ("/clear".equals(pathInfo)) {
                cartDao.clear(conn, userId);
            } else {
                long cartId = Maps.parseId(pathInfo);
                if (cartId > 0) cartDao.deleteItem(conn, userId, cartId);
            }
            eco.Json.send(resp, Maps.ok(buildCartSummary(conn, userId)));
        } catch (Exception e) {
            Maps.sendError(resp, 500, "删除失败: " + e.getMessage());
        }
    }

    private Map<String, Object> buildCartSummary(Connection conn, long userId) throws Exception {
        List<Map<String, Object>> items = cartDao.listByUser(conn, userId);
        int totalCount = 0;
        long totalCents = 0;
        for (Map<String, Object> it : items) {
            totalCount += ((Number) it.get("quantity")).intValue();
            totalCents += ((Number) it.get("subtotalCents")).longValue();
        }
        Map<String, Object> summary = new LinkedHashMap<>();
        summary.put("items", items);
        summary.put("receipts",mall.dao.OrderDao.recent(conn,userId));
        summary.put("totalCount", totalCount);
        summary.put("totalCents", totalCents);
        summary.put("totalPrice", totalCents / 100.0);
        return summary;
    }
}
