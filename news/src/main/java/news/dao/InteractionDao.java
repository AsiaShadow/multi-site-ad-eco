package news.dao;

import news.model.Article;

import java.sql.*;
import java.util.*;

public class InteractionDao {

    public boolean isLiked(Connection conn, long userId, long articleId) throws SQLException {
        if (userId <= 0) return false;
        try (PreparedStatement ps = conn.prepareStatement("SELECT 1 FROM news_likes WHERE user_id = ? AND article_id = ?")) {
            ps.setLong(1, userId);
            ps.setLong(2, articleId);
            try (ResultSet rs = ps.executeQuery()) {
                return rs.next();
            }
        }
    }

    public boolean isBookmarked(Connection conn, long userId, long articleId) throws SQLException {
        if (userId <= 0) return false;
        try (PreparedStatement ps = conn.prepareStatement("SELECT 1 FROM news_bookmarks WHERE user_id = ? AND article_id = ?")) {
            ps.setLong(1, userId);
            ps.setLong(2, articleId);
            try (ResultSet rs = ps.executeQuery()) {
                return rs.next();
            }
        }
    }

    public Map<String, Object> toggleLike(Connection conn, long userId, long articleId) throws SQLException {
        boolean already = isLiked(conn, userId, articleId);
        if (already) {
            try (PreparedStatement ps = conn.prepareStatement("DELETE FROM news_likes WHERE user_id = ? AND article_id = ?")) {
                ps.setLong(1, userId);
                ps.setLong(2, articleId);
                ps.executeUpdate();
            }
            try (PreparedStatement ps = conn.prepareStatement("UPDATE news_articles SET like_count = GREATEST(0, like_count - 1) WHERE id = ?")) {
                ps.setLong(1, articleId);
                ps.executeUpdate();
            }
        } else {
            try (PreparedStatement ps = conn.prepareStatement("INSERT IGNORE INTO news_likes (user_id, article_id) VALUES (?, ?)")) {
                ps.setLong(1, userId);
                ps.setLong(2, articleId);
                ps.executeUpdate();
            }
            try (PreparedStatement ps = conn.prepareStatement("UPDATE news_articles SET like_count = like_count + 1 WHERE id = ?")) {
                ps.setLong(1, articleId);
                ps.executeUpdate();
            }
        }
        int likeCount = 0;
        try (PreparedStatement ps = conn.prepareStatement("SELECT like_count FROM news_articles WHERE id = ?")) {
            ps.setLong(1, articleId);
            try (ResultSet rs = ps.executeQuery()) {
                if (rs.next()) likeCount = rs.getInt(1);
            }
        }
        Map<String, Object> res = new LinkedHashMap<>();
        res.put("liked", !already);
        res.put("likeCount", likeCount);
        return res;
    }

    public boolean toggleBookmark(Connection conn, long userId, long articleId) throws SQLException {
        if (isBookmarked(conn, userId, articleId)) {
            try (PreparedStatement ps = conn.prepareStatement("DELETE FROM news_bookmarks WHERE user_id = ? AND article_id = ?")) {
                ps.setLong(1, userId);
                ps.setLong(2, articleId);
                ps.executeUpdate();
            }
            return false;
        }
        try (PreparedStatement ps = conn.prepareStatement("INSERT IGNORE INTO news_bookmarks (user_id, article_id) VALUES (?, ?)")) {
            ps.setLong(1, userId);
            ps.setLong(2, articleId);
            ps.executeUpdate();
        }
        return true;
    }

    public List<Map<String, Object>> listBookmarks(Connection conn, long userId) throws SQLException {
        String sql = """
            SELECT a.*, b.created_at AS bookmarked_at
            FROM news_bookmarks b
            JOIN news_articles a ON a.id = b.article_id
            WHERE b.user_id = ? AND a.withdrawn=0 AND a.published_at<=NOW()
            ORDER BY b.created_at DESC
            """;
        List<Map<String, Object>> out = new ArrayList<>();
        try (PreparedStatement ps = conn.prepareStatement(sql)) {
            ps.setLong(1, userId);
            try (ResultSet rs = ps.executeQuery()) {
                while (rs.next()) {
                    Map<String, Object> m = Article.fromRow(rs).toMap(false);
                    m.put("bookmarked", true);
                    m.put("bookmarkedAt", rs.getString("bookmarked_at"));
                    out.add(m);
                }
            }
        }
        return out;
    }

    public List<Map<String, Object>> listComments(Connection conn, long articleId) throws SQLException {
        String sql = "SELECT id, article_id, user_id, author_name, content, created_at FROM news_comments WHERE article_id = ? ORDER BY id DESC LIMIT 50";
        List<Map<String, Object>> out = new ArrayList<>();
        try (PreparedStatement ps = conn.prepareStatement(sql)) {
            ps.setLong(1, articleId);
            try (ResultSet rs = ps.executeQuery()) {
                while (rs.next()) {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("id", rs.getLong("id"));
                    m.put("articleId", rs.getLong("article_id"));
                    m.put("userId", rs.getLong("user_id"));
                    m.put("authorName", rs.getString("author_name"));
                    m.put("content", rs.getString("content"));
                    m.put("createdAt", rs.getString("created_at"));
                    out.add(m);
                }
            }
        }
        return out;
    }

    public Map<String, Object> addComment(Connection conn, long articleId, long userId, String authorName, String content) throws SQLException {
        String sql = "INSERT INTO news_comments (article_id, user_id, author_name, content) VALUES (?, ?, ?, ?)";
        long id = -1;
        try (PreparedStatement ps = conn.prepareStatement(sql, Statement.RETURN_GENERATED_KEYS)) {
            ps.setLong(1, articleId);
            ps.setLong(2, userId);
            ps.setString(3, authorName);
            ps.setString(4, content);
            ps.executeUpdate();
            try (ResultSet keys = ps.getGeneratedKeys()) {
                if (keys.next()) id = keys.getLong(1);
            }
        }
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("id", id);
        m.put("articleId", articleId);
        m.put("userId", userId);
        m.put("authorName", authorName);
        m.put("content", content);
        m.put("createdAt", "刚刚");
        return m;
    }
}
