package mall.dao;

import java.sql.*;
import java.util.*;

public class ClickVisitDao {

    public boolean record(Connection conn, long productId, long userId, String sourceSite, long requestId) throws SQLException {
        String sql = "INSERT INTO ad_click_visits (product_id, user_id, source_site, click_ref, verified_request) SELECT ?, ?, ?, ?, ? FROM products WHERE id=?";
        try (PreparedStatement ps = conn.prepareStatement(sql)) {
            ps.setLong(1, productId);
            ps.setLong(2, userId);
            ps.setString(3, sourceSite != null ? sourceSite : "");
            ps.setString(4, Long.toString(requestId));
            ps.setLong(5, requestId);
            ps.setLong(6, productId);
            return ps.executeUpdate()==1;
        } catch (SQLIntegrityConstraintViolationException conflict) {
            if(conflict.getErrorCode()==1062)return false;
            throw conflict;
        }
    }

    public List<Map<String, Object>> recent(Connection conn, int limit) throws SQLException {
        String sql = """
            SELECT v.id, v.product_id, v.source_site, v.click_ref, v.created_at,
                   p.title AS product_title, p.category AS product_category
            FROM ad_click_visits v
            LEFT JOIN products p ON p.id = v.product_id
            WHERE v.verified_request IS NOT NULL
            ORDER BY v.id DESC
            LIMIT ?
            """;
        List<Map<String, Object>> out = new ArrayList<>();
        try (PreparedStatement ps = conn.prepareStatement(sql)) {
            ps.setInt(1, limit);
            try (ResultSet rs = ps.executeQuery()) {
                while (rs.next()) {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("id", rs.getLong("id"));
                    m.put("productId", rs.getLong("product_id"));
                    m.put("sourceSite", rs.getString("source_site"));
                    m.put("clickRef", rs.getString("click_ref"));
                    m.put("productTitle", rs.getString("product_title"));
                    m.put("productCategory", rs.getString("product_category"));
                    m.put("createdAt", rs.getString("created_at"));
                    out.add(m);
                }
            }
        }
        return out;
    }
}
