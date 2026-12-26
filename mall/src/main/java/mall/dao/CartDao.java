package mall.dao;

import java.sql.*;
import java.util.*;

public class CartDao {

    public List<Map<String, Object>> listByUser(Connection conn, long userId) throws SQLException {
        String sql = """
            SELECT c.id AS cart_id, c.product_id, c.spec_label, c.quantity, c.created_at,
                   p.title, p.subtitle, p.category, p.price_cents, p.cover_image, p.status, p.stock
            FROM cart_items c
            JOIN products p ON p.id = c.product_id
            WHERE c.user_id = ?
            ORDER BY c.created_at DESC
            """;
        List<Map<String, Object>> items = new ArrayList<>();
        try (PreparedStatement ps = conn.prepareStatement(sql)) {
            ps.setLong(1, userId);
            try (ResultSet rs = ps.executeQuery()) {
                while (rs.next()) {
                    long priceCents = rs.getLong("price_cents");
                    int qty = rs.getInt("quantity");
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("id", rs.getLong("cart_id"));
                    m.put("productId", rs.getLong("product_id"));
                    m.put("specLabel", rs.getString("spec_label"));
                    m.put("quantity", qty);
                    m.put("title", rs.getString("title"));
                    m.put("subtitle", rs.getString("subtitle"));
                    m.put("category", rs.getString("category"));
                    m.put("priceCents", priceCents);
                    m.put("price", priceCents / 100.0);
                    m.put("subtotalCents", priceCents * qty);
                    m.put("coverImage", rs.getString("cover_image"));
                    m.put("status", rs.getString("status"));
                    m.put("stock", rs.getInt("stock"));
                    items.add(m);
                }
            }
        }
        return items;
    }

    public void addOrIncrement(Connection conn, long userId, long productId, String specLabel, int qty) throws SQLException {
        String sql = """
            INSERT INTO cart_items (user_id, product_id, spec_label, quantity)
            VALUES (?, ?, ?, ?)
            ON DUPLICATE KEY UPDATE quantity = quantity + VALUES(quantity)
            """;
        try (PreparedStatement ps = conn.prepareStatement(sql)) {
            ps.setLong(1, userId);
            ps.setLong(2, productId);
            ps.setString(3, specLabel != null ? specLabel : "");
            ps.setInt(4, Math.max(1, qty));
            ps.executeUpdate();
        }
    }

    public boolean updateQuantity(Connection conn, long userId, long cartId, int qty) throws SQLException {
        if (qty <= 0) {
            return deleteItem(conn, userId, cartId);
        }
        String sql = "UPDATE cart_items SET quantity = ? WHERE id = ? AND user_id = ?";
        try (PreparedStatement ps = conn.prepareStatement(sql)) {
            ps.setInt(1, qty);
            ps.setLong(2, cartId);
            ps.setLong(3, userId);
            return ps.executeUpdate() > 0;
        }
    }

    public boolean deleteItem(Connection conn, long userId, long cartId) throws SQLException {
        String sql = "DELETE FROM cart_items WHERE id = ? AND user_id = ?";
        try (PreparedStatement ps = conn.prepareStatement(sql)) {
            ps.setLong(1, cartId);
            ps.setLong(2, userId);
            return ps.executeUpdate() > 0;
        }
    }

    public void clear(Connection conn, long userId) throws SQLException {
        String sql = "DELETE FROM cart_items WHERE user_id = ?";
        try (PreparedStatement ps = conn.prepareStatement(sql)) {
            ps.setLong(1, userId);
            ps.executeUpdate();
        }
    }
}
