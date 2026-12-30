package mall.dao;

import mall.model.Product;

import java.sql.*;
import java.util.ArrayList;
import java.util.List;

public class ProductDao {

    public List<Product> search(Connection conn, String category, String keyword,
                                Long minPriceCents, Long maxPriceCents,
                                String sort, boolean includeOffShelf) throws SQLException {
        return search(conn, category, keyword, minPriceCents, maxPriceCents, sort, includeOffShelf, false);
    }

    public List<Product> search(Connection conn, String category, String keyword,
                                Long minPriceCents, Long maxPriceCents,
                                String sort, boolean includeOffShelf, boolean inStockOnly) throws SQLException {
        StringBuilder sql = new StringBuilder("SELECT * FROM products WHERE 1=1");
        List<Object> params = new ArrayList<>();

        if (!includeOffShelf) {
            sql.append(" AND status = 'ON_SALE'");
        }
        if (inStockOnly) {
            sql.append(" AND stock > 0");
        }
        if (category != null && !category.isBlank() && !"all".equalsIgnoreCase(category)) {
            sql.append(" AND category = ?");
            params.add(category.trim().toLowerCase());
        }
        if (keyword != null && !keyword.isBlank()) {
            String like = "%" + keyword.trim() + "%";
            sql.append(" AND (title LIKE ? OR subtitle LIKE ? OR tags LIKE ? OR description LIKE ?)");
            params.add(like);
            params.add(like);
            params.add(like);
            params.add(like);
        }
        if (minPriceCents != null && minPriceCents > 0) {
            sql.append(" AND price_cents >= ?");
            params.add(minPriceCents);
        }
        if (maxPriceCents != null && maxPriceCents > 0) {
            sql.append(" AND price_cents <= ?");
            params.add(maxPriceCents);
        }

        if ("price_asc".equals(sort)) {
            sql.append(" ORDER BY price_cents ASC, id ASC");
        } else if ("price_desc".equals(sort)) {
            sql.append(" ORDER BY price_cents DESC, id ASC");
        } else if ("newest".equals(sort)) {
            sql.append(" ORDER BY created_at DESC, id DESC");
        } else if ("popular".equals(sort)) {
            sql.append(" ORDER BY sales_count DESC, id ASC");
        } else if ("rating".equals(sort)) {
            sql.append(" ORDER BY rating DESC, sales_count DESC, id ASC");
        } else {
            sql.append(" ORDER BY id ASC");
        }

        List<Product> list = new ArrayList<>();
        try (PreparedStatement ps = conn.prepareStatement(sql.toString())) {
            for (int i = 0; i < params.size(); i++) {
                ps.setObject(i + 1, params.get(i));
            }
            try (ResultSet rs = ps.executeQuery()) {
                while (rs.next()) {
                    list.add(Product.fromRow(rs));
                }
            }
        }
        return list;
    }

    public Product findById(Connection conn, long id) throws SQLException {
        String sql = "SELECT * FROM products WHERE id = ?";
        try (PreparedStatement ps = conn.prepareStatement(sql)) {
            ps.setLong(1, id);
            try (ResultSet rs = ps.executeQuery()) {
                return rs.next() ? Product.fromRow(rs) : null;
            }
        }
    }

    public List<Product> findByIds(Connection conn, List<Long> ids) throws SQLException {
        List<Product> result = new ArrayList<>();
        if (ids == null || ids.isEmpty()) return result;
        StringBuilder placeholders = new StringBuilder();
        for (int i = 0; i < ids.size(); i++) {
            if (i > 0) placeholders.append(',');
            placeholders.append('?');
        }
        String sql = "SELECT * FROM products WHERE id IN (" + placeholders + ")";
        java.util.Map<Long, Product> byId = new java.util.HashMap<>();
        try (PreparedStatement ps = conn.prepareStatement(sql)) {
            for (int i = 0; i < ids.size(); i++) {
                ps.setLong(i + 1, ids.get(i));
            }
            try (ResultSet rs = ps.executeQuery()) {
                while (rs.next()) {
                    Product p = Product.fromRow(rs);
                    byId.put(p.id, p);
                }
            }
        }
        for (Long id : ids) {
            Product p = byId.get(id);
            if (p != null) result.add(p);
        }
        return result;
    }

    public List<Product> findSimilar(Connection conn, String category, long excludeId, int limit) throws SQLException {
        String sql = "SELECT * FROM products WHERE category = ? AND id <> ? AND status = 'ON_SALE' ORDER BY (stock>0) DESC, ABS(price_cents-(SELECT price_cents FROM products WHERE id=?)), sales_count DESC, id ASC LIMIT ?";
        List<Product> list = new ArrayList<>();
        try (PreparedStatement ps = conn.prepareStatement(sql)) {
            ps.setString(1, category);
            ps.setLong(2, excludeId);
            ps.setLong(3, excludeId);
            ps.setInt(4, limit);
            try (ResultSet rs = ps.executeQuery()) {
                while (rs.next()) {
                    list.add(Product.fromRow(rs));
                }
            }
        }
        return list;
    }

    public long create(Connection conn, Product p) throws SQLException {
        String sql = """
            INSERT INTO products
            (merchant_id, title, subtitle, category, tags, price_cents, original_price_cents,
             stock, sales_count, rating, status, off_shelf_reason, cover_image, gallery_json, specs_json, description)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 4.9, ?, ?, ?, ?, ?, ?)
            """;
        try (PreparedStatement ps = conn.prepareStatement(sql, Statement.RETURN_GENERATED_KEYS)) {
            ps.setLong(1, p.merchantId);
            ps.setString(2, p.title);
            ps.setString(3, p.subtitle);
            ps.setString(4, p.category);
            ps.setString(5, p.tags);
            ps.setLong(6, p.priceCents);
            ps.setLong(7, p.originalPriceCents > 0 ? p.originalPriceCents : p.priceCents);
            ps.setInt(8, p.stock);
            ps.setString(9, p.status != null ? p.status : "ON_SALE");
            ps.setString(10, p.offShelfReason != null ? p.offShelfReason : "");
            ps.setString(11, p.coverImage);
            ps.setString(12, p.galleryJson);
            ps.setString(13, p.specsJson);
            ps.setString(14, p.description);
            ps.executeUpdate();
            try (ResultSet keys = ps.getGeneratedKeys()) {
                return keys.next() ? keys.getLong(1) : -1;
            }
        }
    }

    public boolean update(Connection conn, Product p) throws SQLException {
        String sql = """
            UPDATE products SET
              title = ?, subtitle = ?, category = ?, tags = ?, price_cents = ?,
              original_price_cents = ?, stock = ?, status = ?, off_shelf_reason = ?,
              cover_image = ?, gallery_json = ?, specs_json = ?, description = ?
            WHERE id = ?
            """;
        try (PreparedStatement ps = conn.prepareStatement(sql)) {
            ps.setString(1, p.title);
            ps.setString(2, p.subtitle);
            ps.setString(3, p.category);
            ps.setString(4, p.tags);
            ps.setLong(5, p.priceCents);
            ps.setLong(6, p.originalPriceCents);
            ps.setInt(7, p.stock);
            ps.setString(8, p.status);
            ps.setString(9, p.offShelfReason);
            ps.setString(10, p.coverImage);
            ps.setString(11, p.galleryJson);
            ps.setString(12, p.specsJson);
            ps.setString(13, p.description);
            ps.setLong(14, p.id);
            return ps.executeUpdate() > 0;
        }
    }

    public boolean updateStatus(Connection conn, long id, String status, String reason) throws SQLException {
        String sql = "UPDATE products SET status = ?, off_shelf_reason = ? WHERE id = ?";
        try (PreparedStatement ps = conn.prepareStatement(sql)) {
            ps.setString(1, status);
            ps.setString(2, reason != null ? reason : "");
            ps.setLong(3, id);
            return ps.executeUpdate() > 0;
        }
    }
}
