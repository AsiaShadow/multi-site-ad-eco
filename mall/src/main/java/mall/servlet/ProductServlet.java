package mall.servlet;

import jakarta.servlet.annotation.WebServlet;
import jakarta.servlet.http.HttpServlet;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import mall.dao.FavoriteDao;
import mall.dao.ProductAdLinkDao;
import mall.dao.ProductDao;
import mall.model.Product;
import mall.util.Maps;

import java.io.IOException;
import java.sql.Connection;
import java.util.*;

@WebServlet(urlPatterns = {"/api/local/products", "/api/local/products/*"})
public class ProductServlet extends HttpServlet {
    private final ProductDao productDao = new ProductDao();
    private final FavoriteDao favoriteDao = new FavoriteDao();
    private final ProductAdLinkDao adLinkDao = new ProductAdLinkDao();

    @Override
    protected void doGet(HttpServletRequest req, HttpServletResponse resp) throws IOException {
        long userId = eco.Auth.id(req);
        boolean isMerchant = "MERCHANT".equalsIgnoreCase(eco.Auth.role(req));
        String pathInfo = req.getPathInfo();

        try (Connection conn = eco.Db.open()) {
            if (pathInfo == null || "/".equals(pathInfo)) {
                String category = req.getParameter("category");
                String q = req.getParameter("q");
                String sort = req.getParameter("sort");
                Long minPriceCents = parseCentsParam(req.getParameter("minPrice"));
                Long maxPriceCents = parseCentsParam(req.getParameter("maxPrice"));
                boolean includeOffShelf = isMerchant && "true".equalsIgnoreCase(req.getParameter("includeOffShelf"));
                boolean inStockOnly = "true".equalsIgnoreCase(req.getParameter("inStock"));

                List<Product> products = productDao.search(conn, category, q, minPriceCents, maxPriceCents, sort, includeOffShelf, inStockOnly);
                Set<Long> favIds = favoriteDao.findProductIdsByUser(conn, userId);

                List<Map<String, Object>> items = new ArrayList<>();
                for (Product p : products) {
                    Map<String, Object> m = p.toMap();
                    m.put("favorited", favIds.contains(p.id));
                    if (includeOffShelf) {
                        m.put("adLink", adLinkDao.findLatestByProduct(conn, p.id));
                    }
                    items.add(m);
                }

                Map<String, Object> data = new LinkedHashMap<>();
                data.put("items", items);
                data.put("total", items.size());
                eco.Json.send(resp, Maps.ok(data));
                return;
            }

            if ("/compare".equals(pathInfo)) {
                String rawIds = req.getParameter("ids");
                List<Long> ids = parseCompareIds(rawIds);
                if (ids.isEmpty()) {
                    Maps.sendError(resp, 400, "请选择要对比的商品");
                    return;
                }
                List<Product> compared = productDao.findByIds(conn, ids);
                Set<Long> favIds = favoriteDao.findProductIdsByUser(conn, userId);
                List<Map<String, Object>> items = new ArrayList<>();
                for (Product p : compared) {
                    Map<String, Object> m = p.toMap();
                    m.put("favorited", favIds.contains(p.id));
                    items.add(m);
                }
                Map<String, Object> data = new LinkedHashMap<>();
                data.put("items", items);
                data.put("total", items.size());
                eco.Json.send(resp, Maps.ok(data));
                return;
            }

            long id = Maps.parseId(pathInfo);
            if (id <= 0) {
                Maps.sendError(resp, 400, "无效的商品编号");
                return;
            }
            Product p = productDao.findById(conn, id);
            if (p == null) {
                Maps.sendError(resp, 404, "商品不存在");
                return;
            }

            Map<String, Object> detail = p.toMap();
            Set<Long> favIds = favoriteDao.findProductIdsByUser(conn, userId);
            detail.put("favorited", favIds.contains(p.id));
            List<Map<String, Object>> similar = new ArrayList<>();
            for (Product sp : productDao.findSimilar(conn, p.category, p.id, 4)) {
                Map<String, Object> sm = sp.toMap();
                sm.put("favorited", favIds.contains(sp.id));
                similar.add(sm);
            }
            detail.put("similarProducts", similar);
            if (isMerchant) {
                detail.put("adLink", adLinkDao.findLatestByProduct(conn, p.id));
            }
            eco.Json.send(resp, Maps.ok(detail));
        } catch (Exception e) {
            Maps.sendError(resp, 500, "读取商品失败: " + e.getMessage());
        }
    }

    @Override
    protected void doPost(HttpServletRequest req, HttpServletResponse resp) throws IOException {
        if (!"MERCHANT".equalsIgnoreCase(eco.Auth.role(req))) {
            Maps.sendError(resp, 403, "仅商家账号可管理商品");
            return;
        }
        long merchantId = eco.Auth.id(req);
        String pathInfo = req.getPathInfo();

        try (Connection conn = eco.Db.open()) {
            Map<String, Object> body = eco.Json.read(req);

            if (pathInfo != null && !"/".equals(pathInfo)) {
                long id = Maps.parseId(pathInfo);
                String sub = Maps.subPath(pathInfo);
                if (id > 0 && "status".equals(sub)) {
                    String status = Maps.str(body, "status", "ON_SALE");
                    String reason = Maps.str(body, "offShelfReason", "");
                    if (!"ON_SALE".equals(status) && !"OFF_SHELF".equals(status)) {
                        Maps.sendError(resp, 400, "状态必须为 ON_SALE 或 OFF_SHELF");
                        return;
                    }
                    boolean updated = productDao.updateStatus(conn, id, status, reason);
                    if (!updated) {
                        Maps.sendError(resp, 404, "商品不存在");
                        return;
                    }
                    if ("OFF_SHELF".equals(status)) {
                        adLinkDao.pauseByProduct(conn, id);
                    }
                    Product refreshed = productDao.findById(conn, id);
                    eco.Json.send(resp, Maps.ok(refreshed.toMap()));
                    return;
                }
            }

            Product p = buildProductFromBody(body, merchantId, null);
            if (p.title.isEmpty()) {
                Maps.sendError(resp, 400, "商品标题不能为空");
                return;
            }
            long newId = productDao.create(conn, p);
            Product created = productDao.findById(conn, newId);
            resp.setStatus(201);
            eco.Json.send(resp, Maps.ok(created.toMap()));
        } catch (Exception e) {
            Maps.sendError(resp, 500, "保存商品失败: " + e.getMessage());
        }
    }

    @Override
    protected void doPut(HttpServletRequest req, HttpServletResponse resp) throws IOException {
        if (!"MERCHANT".equalsIgnoreCase(eco.Auth.role(req))) {
            Maps.sendError(resp, 403, "仅商家账号可编辑商品");
            return;
        }
        long id = Maps.parseId(req.getPathInfo());
        if (id <= 0) {
            Maps.sendError(resp, 400, "缺少商品编号");
            return;
        }

        try (Connection conn = eco.Db.open()) {
            Product existing = productDao.findById(conn, id);
            if (existing == null) {
                Maps.sendError(resp, 404, "商品不存在");
                return;
            }
            Map<String, Object> body = eco.Json.read(req);
            Product updated = buildProductFromBody(body, existing.merchantId, existing);
            updated.id = id;
            productDao.update(conn, updated);
            if ("OFF_SHELF".equals(updated.status)) {
                adLinkDao.pauseByProduct(conn, id);
            }
            eco.Json.send(resp, Maps.ok(productDao.findById(conn, id).toMap()));
        } catch (Exception e) {
            Maps.sendError(resp, 500, "更新商品失败: " + e.getMessage());
        }
    }

    private Product buildProductFromBody(Map<String, Object> body, long merchantId, Product base) {
        Product p = new Product();
        p.merchantId = merchantId > 0 ? merchantId : 1;
        p.title = Maps.str(body, "title", base != null ? base.title : "");
        p.subtitle = Maps.str(body, "subtitle", base != null ? base.subtitle : "");
        String cat = Maps.str(body, "category", base != null ? base.category : "sports").toLowerCase();
        if (!Set.of("sports", "audio", "camera", "outdoor").contains(cat)) cat = "sports";
        p.category = cat;
        p.tags = Maps.str(body, "tags", base != null ? base.tags : "");
        long priceCents = Maps.lng(body, "priceCents", -1);
        if (priceCents < 0) {
            double priceYuan = Maps.dbl(body, "price", base != null ? base.priceCents / 100.0 : 99.0);
            priceCents = Math.round(priceYuan * 100.0);
        }
        p.priceCents = Math.max(100, priceCents);
        long origCents = Maps.lng(body, "originalPriceCents", -1);
        if (origCents < 0) {
            double origYuan = Maps.dbl(body, "originalPrice", base != null ? base.originalPriceCents / 100.0 : p.priceCents / 100.0);
            origCents = Math.round(origYuan * 100.0);
        }
        p.originalPriceCents = Math.max(p.priceCents, origCents);
        p.stock = Maps.integer(body, "stock", base != null ? base.stock : 100);
        p.status = Maps.str(body, "status", base != null ? base.status : "ON_SALE");
        p.offShelfReason = Maps.str(body, "offShelfReason", base != null ? base.offShelfReason : "");
        p.coverImage = Maps.str(body, "coverImage", base != null ? base.coverImage : "/mall/images/prod-1-shoe.jpg");
        p.galleryJson = Maps.str(body, "galleryJson", base != null ? base.galleryJson : "[\"" + p.coverImage + "\"]");
        p.specsJson = Maps.str(body, "specsJson", base != null ? base.specsJson : "[{\"name\":\"版本\",\"values\":[\"标准版\"]}]");
        p.description = Maps.str(body, "description", base != null ? base.description : "");
        return p;
    }

    private List<Long> parseCompareIds(String raw) {
        List<Long> ids = new ArrayList<>();
        if (raw == null || raw.isBlank()) return ids;
        Set<Long> seen = new LinkedHashSet<>();
        for (String part : raw.split(",")) {
            if (seen.size() >= 4) break;
            try {
                long id = Long.parseLong(part.trim());
                if (id > 0) seen.add(id);
            } catch (NumberFormatException ignored) {
            }
        }
        ids.addAll(seen);
        return ids;
    }

    private Long parseCentsParam(String yuanStr) {
        if (yuanStr == null || yuanStr.isBlank()) return null;
        try {
            return Math.round(Double.parseDouble(yuanStr.trim()) * 100.0);
        } catch (NumberFormatException e) {
            return null;
        }
    }
}
