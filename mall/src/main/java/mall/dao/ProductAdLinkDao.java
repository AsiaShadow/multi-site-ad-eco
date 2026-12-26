package mall.dao;

import java.sql.*;
import java.util.*;

public class ProductAdLinkDao {

    public List<Map<String, Object>> listByMerchant(Connection conn, long merchantId) throws SQLException {
        String sql = """
            SELECT l.*, p.title AS product_title, p.category AS product_category,
                   p.cover_image AS product_cover, p.status AS product_status, p.price_cents AS product_price_cents
            FROM product_ad_links l
            JOIN products p ON p.id = l.product_id
            WHERE l.merchant_id = ?
            ORDER BY l.updated_at DESC, l.id DESC
            """;
        List<Map<String, Object>> out = new ArrayList<>();
        try (PreparedStatement ps = conn.prepareStatement(sql)) {
            ps.setLong(1, merchantId);
            try (ResultSet rs = ps.executeQuery()) {
                while (rs.next()) {
                    out.add(toMap(rs));
                }
            }
        }
        return out;
    }

    public Map<String, Object> findById(Connection conn, long id) throws SQLException {
        String sql = """
            SELECT l.*, p.title AS product_title, p.category AS product_category,
                   p.cover_image AS product_cover, p.status AS product_status, p.price_cents AS product_price_cents
            FROM product_ad_links l
            JOIN products p ON p.id = l.product_id
            WHERE l.id = ?
            """;
        try (PreparedStatement ps = conn.prepareStatement(sql)) {
            ps.setLong(1, id);
            try (ResultSet rs = ps.executeQuery()) {
                return rs.next() ? toMap(rs) : null;
            }
        }
    }

    public Map<String, Object> findLatestByProduct(Connection conn, long productId) throws SQLException {
        String sql = """
            SELECT l.*, p.title AS product_title, p.category AS product_category,
                   p.cover_image AS product_cover, p.status AS product_status, p.price_cents AS product_price_cents
            FROM product_ad_links l
            JOIN products p ON p.id = l.product_id
            WHERE l.product_id = ?
            ORDER BY l.updated_at DESC, l.id DESC
            LIMIT 1
            """;
        try (PreparedStatement ps = conn.prepareStatement(sql)) {
            ps.setLong(1, productId);
            try (ResultSet rs = ps.executeQuery()) {
                return rs.next() ? toMap(rs) : null;
            }
        }
    }

    public long upsertByRequestNo(Connection conn, Map<String, Object> d) throws SQLException {
        String sql = """
            INSERT INTO product_ad_links
            (product_id, merchant_id, request_no, platform_campaign_id, campaign_name,
             billing_mode, bid_cents, daily_budget_cents, total_budget_cents,
             banner_image, vertical_image, promo_copy, landing_url,
             review_status, delivery_status, reject_reason, start_date, end_date)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON DUPLICATE KEY UPDATE
              platform_campaign_id = COALESCE(VALUES(platform_campaign_id), platform_campaign_id),
              campaign_name = VALUES(campaign_name),
              billing_mode = VALUES(billing_mode),
              bid_cents = VALUES(bid_cents),
              daily_budget_cents = VALUES(daily_budget_cents),
              total_budget_cents = VALUES(total_budget_cents),
              banner_image = VALUES(banner_image),
              vertical_image = VALUES(vertical_image),
              promo_copy = VALUES(promo_copy),
              landing_url = VALUES(landing_url),
              review_status = VALUES(review_status),
              delivery_status = VALUES(delivery_status),
              reject_reason = VALUES(reject_reason),
              start_date = VALUES(start_date),
              end_date = VALUES(end_date)
            """;
        try (PreparedStatement ps = conn.prepareStatement(sql, Statement.RETURN_GENERATED_KEYS)) {
            ps.setLong(1, ((Number) d.get("productId")).longValue());
            ps.setLong(2, ((Number) d.get("merchantId")).longValue());
            ps.setString(3, (String) d.get("requestNo"));
            Object cid = d.get("platformCampaignId");
            if (cid == null || ((Number) cid).longValue() <= 0) {
                ps.setNull(4, Types.BIGINT);
            } else {
                ps.setLong(4, ((Number) cid).longValue());
            }
            ps.setString(5, (String) d.get("campaignName"));
            ps.setString(6, (String) d.get("billingMode"));
            ps.setLong(7, ((Number) d.get("bidCents")).longValue());
            ps.setLong(8, ((Number) d.get("dailyBudgetCents")).longValue());
            ps.setLong(9, ((Number) d.get("totalBudgetCents")).longValue());
            ps.setString(10, (String) d.get("bannerImage"));
            ps.setString(11, (String) d.get("verticalImage"));
            ps.setString(12, (String) d.get("promoCopy"));
            ps.setString(13, (String) d.get("landingUrl"));
            ps.setString(14, (String) d.get("reviewStatus"));
            ps.setString(15, (String) d.get("deliveryStatus"));
            ps.setString(16, (String) d.get("rejectReason"));
            ps.setString(17, (String) d.get("startDate"));
            ps.setString(18, (String) d.get("endDate"));
            ps.executeUpdate();
            try (ResultSet keys = ps.getGeneratedKeys()) {
                if (keys.next()) return keys.getLong(1);
            }
        }
        String findSql = "SELECT id FROM product_ad_links WHERE request_no = ?";
        try (PreparedStatement ps = conn.prepareStatement(findSql)) {
            ps.setString(1, (String) d.get("requestNo"));
            try (ResultSet rs = ps.executeQuery()) {
                return rs.next() ? rs.getLong(1) : -1;
            }
        }
    }

    public boolean updateSnapshot(Connection conn, long id, Long platformCampaignId,
                                  String reviewStatus, String deliveryStatus, String rejectReason) throws SQLException {
        String sql = """
            UPDATE product_ad_links
            SET platform_campaign_id = COALESCE(?, platform_campaign_id),
                review_status = COALESCE(?, review_status),
                delivery_status = COALESCE(?, delivery_status),
                reject_reason = COALESCE(?, reject_reason)
            WHERE id = ?
            """;
        try (PreparedStatement ps = conn.prepareStatement(sql)) {
            if (platformCampaignId != null && platformCampaignId > 0) ps.setLong(1, platformCampaignId);
            else ps.setNull(1, Types.BIGINT);
            ps.setString(2, reviewStatus);
            ps.setString(3, deliveryStatus);
            ps.setString(4, rejectReason);
            ps.setLong(5, id);
            return ps.executeUpdate() > 0;
        }
    }

    public void pauseByProduct(Connection conn, long productId) throws SQLException {
        String sql = "UPDATE product_ad_links SET delivery_status = 'PAUSED' WHERE product_id = ?";
        try (PreparedStatement ps = conn.prepareStatement(sql)) {
            ps.setLong(1, productId);
            ps.executeUpdate();
        }
    }

    private Map<String, Object> toMap(ResultSet rs) throws SQLException {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("id", rs.getLong("id"));
        m.put("productId", rs.getLong("product_id"));
        m.put("merchantId", rs.getLong("merchant_id"));
        m.put("requestNo", rs.getString("request_no"));
        long cid = rs.getLong("platform_campaign_id");
        m.put("platformCampaignId", rs.wasNull() ? null : cid);
        m.put("campaignName", rs.getString("campaign_name"));
        m.put("billingMode", rs.getString("billing_mode"));
        m.put("bidCents", rs.getLong("bid_cents"));
        m.put("dailyBudgetCents", rs.getLong("daily_budget_cents"));
        m.put("totalBudgetCents", rs.getLong("total_budget_cents"));
        m.put("bannerImage", rs.getString("banner_image"));
        m.put("verticalImage", rs.getString("vertical_image"));
        m.put("promoCopy", rs.getString("promo_copy"));
        m.put("landingUrl", rs.getString("landing_url"));
        m.put("reviewStatus", rs.getString("review_status"));
        m.put("deliveryStatus", rs.getString("delivery_status"));
        m.put("rejectReason", rs.getString("reject_reason"));
        m.put("startDate", rs.getString("start_date"));
        m.put("endDate", rs.getString("end_date"));
        m.put("productTitle", rs.getString("product_title"));
        m.put("productCategory", rs.getString("product_category"));
        m.put("productCover", rs.getString("product_cover"));
        m.put("productStatus", rs.getString("product_status"));
        m.put("productPriceCents", rs.getLong("product_price_cents"));
        m.put("updatedAt", rs.getString("updated_at"));
        return m;
    }
}
