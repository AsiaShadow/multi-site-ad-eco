package mall.dao;

import mall.model.Product;

import java.sql.*;
import java.util.*;

public class FavoriteDao {

    public boolean isFavorited(Connection conn, long userId, long productId) throws SQLException {
        if (userId <= 0) return false;
        String sql = "SELECT 1 FROM favorites WHERE user_id = ? AND product_id = ?";
        try (PreparedStatement ps = conn.prepareStatement(sql)) {
            ps.setLong(1, userId);
            ps.setLong(2, productId);
            try (ResultSet rs = ps.executeQuery()) {
                return rs.next();
            }
        }
    }

    public Set<Long> findProductIdsByUser(Connection conn, long userId) throws SQLException {
        Set<Long> ids = new HashSet<>();
        if (userId <= 0) return ids;
        String sql = "SELECT product_id FROM favorites WHERE user_id = ?";
        try (PreparedStatement ps = conn.prepareStatement(sql)) {
            ps.setLong(1, userId);
            try (ResultSet rs = ps.executeQuery()) {
                while (rs.next()) {
                    ids.add(rs.getLong(1));
                }
            }
        }
        return ids;
    }

    public List<Map<String, Object>> listByUser(Connection conn, long userId) throws SQLException {
        String sql = """
            SELECT p.*, f.created_at AS favorited_at
            FROM favorites f
            JOIN products p ON p.id = f.product_id
            WHERE f.user_id = ?
            ORDER BY f.created_at DESC
            """;
        List<Map<String, Object>> out = new ArrayList<>();
        try (PreparedStatement ps = conn.prepareStatement(sql)) {
            ps.setLong(1, userId);
            try (ResultSet rs = ps.executeQuery()) {
                while (rs.next()) {
                    Map<String, Object> m = Product.fromRow(rs).toMap();
                    m.put("favorited", true);
                    m.put("favoritedAt", rs.getString("favorited_at"));
                    out.add(m);
                }
            }
        }
        return out;
    }

    public boolean toggle(Connection conn, long userId, long productId) throws SQLException {
        if (isFavorited(conn, userId, productId)) {
            remove(conn, userId, productId);
            return false;
        }
        add(conn, userId, productId);
        return true;
    }

    public void add(Connection conn, long userId, long productId) throws SQLException {
        String sql = "INSERT IGNORE INTO favorites (user_id, product_id) VALUES (?, ?)";
        try (PreparedStatement ps = conn.prepareStatement(sql)) {
            ps.setLong(1, userId);
            ps.setLong(2, productId);
            ps.executeUpdate();
        }
    }

    public void remove(Connection conn, long userId, long productId) throws SQLException {
        String sql = "DELETE FROM favorites WHERE user_id = ? AND product_id = ?";
        try (PreparedStatement ps = conn.prepareStatement(sql)) {
            ps.setLong(1, userId);
            ps.setLong(2, productId);
            ps.executeUpdate();
        }
    }
}
