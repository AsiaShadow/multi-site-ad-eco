package mall.servlet;

import jakarta.servlet.annotation.WebServlet;
import jakarta.servlet.http.HttpServlet;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import mall.dao.ProductAdLinkDao;
import mall.dao.ProductDao;
import mall.model.Product;
import mall.util.Maps;

import java.io.IOException;
import java.sql.Connection;
import java.util.*;

@WebServlet(urlPatterns = {"/api/local/ad-links", "/api/local/ad-links/*"})
public class MerchantAdServlet extends HttpServlet {
    private final ProductAdLinkDao adLinkDao = new ProductAdLinkDao();
    private final ProductDao productDao = new ProductDao();

    @Override
    protected void doGet(HttpServletRequest req, HttpServletResponse resp) throws IOException {
        if (!"MERCHANT".equalsIgnoreCase(eco.Auth.role(req))) {
            Maps.sendError(resp, 403, "仅商家账号可访问推广计划管理");
            return;
        }
        long merchantId = eco.Auth.id(req);
        try (Connection conn = eco.Db.open()) {
            List<Map<String, Object>> items = adLinkDao.listByMerchant(conn, merchantId > 0 ? merchantId : 1);
            Map<String, Object> data = new LinkedHashMap<>();
            data.put("items", items);
            data.put("total", items.size());
            eco.Json.send(resp, Maps.ok(data));
        } catch (Exception e) {
            Maps.sendError(resp, 500, "查询推广关联失败: " + e.getMessage());
        }
    }

    @Override
    protected void doPost(HttpServletRequest req, HttpServletResponse resp) throws IOException {
        if (!"MERCHANT".equalsIgnoreCase(eco.Auth.role(req))) {
            Maps.sendError(resp, 403, "仅商家账号可创建或更新推广草稿");
            return;
        }
        long merchantId = eco.Auth.id(req);
        try (Connection conn = eco.Db.open()) {
            Map<String, Object> body = eco.Json.read(req);
            long productId = Maps.lng(body, "productId", -1);
            Product product = productDao.findById(conn, productId);
            if (product == null) {
                Maps.sendError(resp, 404, "所选商品不存在");
                return;
            }
            String requestNo = Maps.str(body, "requestNo", "REQ-MALL-P" + productId + "-" + System.currentTimeMillis());
            Map<String, Object> d = new LinkedHashMap<>();
            d.put("productId", productId);
            d.put("merchantId", merchantId > 0 ? merchantId : 1);
            d.put("requestNo", requestNo);
            long platformCid = Maps.lng(body, "platformCampaignId", 0);
            d.put("platformCampaignId", platformCid > 0 ? platformCid : null);
            d.put("campaignName", Maps.str(body, "campaignName", product.title + " 精准推广计划"));
            d.put("billingMode", Maps.str(body, "billingMode", "CPC").toUpperCase());
            d.put("bidCents", Maps.lng(body, "bidCents", 50));
            d.put("dailyBudgetCents", Maps.lng(body, "dailyBudgetCents", 5000));
            d.put("totalBudgetCents", Maps.lng(body, "totalBudgetCents", 20000));
            d.put("bannerImage", Maps.str(body, "bannerImage", product.coverImage));
            d.put("verticalImage", Maps.str(body, "verticalImage", product.coverImage));
            d.put("promoCopy", Maps.str(body, "promoCopy", product.subtitle));
            d.put("landingUrl", Maps.str(body, "landingUrl", "/mall/#/product/" + productId));
            d.put("reviewStatus", Maps.str(body, "reviewStatus", "DRAFT"));
            d.put("deliveryStatus", Maps.str(body, "deliveryStatus", "PAUSED"));
            d.put("rejectReason", Maps.str(body, "rejectReason", ""));
            d.put("startDate", Maps.str(body, "startDate", "2026-12-01"));
            d.put("endDate", Maps.str(body, "endDate", "2027-06-30"));

            long id = adLinkDao.upsertByRequestNo(conn, d);
            eco.Json.send(resp, Maps.ok(adLinkDao.findById(conn, id)));
        } catch (Exception e) {
            Maps.sendError(resp, 500, "保存推广计划失败: " + e.getMessage());
        }
    }

    @Override
    protected void doPut(HttpServletRequest req, HttpServletResponse resp) throws IOException {
        if (!"MERCHANT".equalsIgnoreCase(eco.Auth.role(req))) {
            Maps.sendError(resp, 403, "仅商家账号可更新推广快照");
            return;
        }
        long id = Maps.parseId(req.getPathInfo());
        if (id <= 0) {
            Maps.sendError(resp, 400, "缺少关联记录编号");
            return;
        }
        try (Connection conn = eco.Db.open()) {
            Map<String, Object> body = eco.Json.read(req);
            long cid = Maps.lng(body, "platformCampaignId", 0);
            String reviewStatus = body.containsKey("reviewStatus") ? Maps.str(body, "reviewStatus", null) : null;
            String deliveryStatus = body.containsKey("deliveryStatus") ? Maps.str(body, "deliveryStatus", null) : null;
            String rejectReason = body.containsKey("rejectReason") ? Maps.str(body, "rejectReason", "") : null;
            adLinkDao.updateSnapshot(conn, id, cid > 0 ? cid : null, reviewStatus, deliveryStatus, rejectReason);
            eco.Json.send(resp, Maps.ok(adLinkDao.findById(conn, id)));
        } catch (Exception e) {
            Maps.sendError(resp, 500, "更新推广状态失败: " + e.getMessage());
        }
    }
}
