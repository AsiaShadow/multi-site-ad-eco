package news.dao;

import news.model.Article;

import java.sql.*;
import java.util.ArrayList;
import java.util.List;

public class ArticleDao {

    public List<Article> list(Connection conn, String channel, String keyword) throws SQLException {
        StringBuilder sql = new StringBuilder("SELECT * FROM news_articles WHERE withdrawn=0 AND published_at<=NOW()");
        List<Object> params = new ArrayList<>();
        if (channel != null && !channel.isBlank() && !"all".equalsIgnoreCase(channel)) {
            sql.append(" AND channel = ?");
            params.add(channel.trim().toLowerCase());
        }
        if (keyword != null && !keyword.isBlank()) {
            String like = "%" + keyword.trim() + "%";
            sql.append(" AND (title LIKE ? OR summary LIKE ? OR tags LIKE ? OR author LIKE ?)");
            params.add(like);
            params.add(like);
            params.add(like);
            params.add(like);
        }
        sql.append(" ORDER BY published_at DESC, id ASC");

        List<Article> out = new ArrayList<>();
        try (PreparedStatement ps = conn.prepareStatement(sql.toString())) {
            for (int i = 0; i < params.size(); i++) {
                ps.setObject(i + 1, params.get(i));
            }
            try (ResultSet rs = ps.executeQuery()) {
                while (rs.next()) out.add(Article.fromRow(rs));
            }
        }
        return out;
    }

    public List<Article> featured(Connection conn, int limit) throws SQLException {
        String sql = "SELECT * FROM news_articles WHERE withdrawn=0 AND published_at<=NOW() AND is_featured = 1 ORDER BY published_at DESC, id ASC LIMIT ?";
        List<Article> out = new ArrayList<>();
        try (PreparedStatement ps = conn.prepareStatement(sql)) {
            ps.setInt(1, limit);
            try (ResultSet rs = ps.executeQuery()) {
                while (rs.next()) out.add(Article.fromRow(rs));
            }
        }
        return out;
    }

    public List<Article> hotRanking(Connection conn, int limit) throws SQLException {
        String sql = "SELECT * FROM news_articles WHERE withdrawn=0 AND published_at<=NOW() ORDER BY view_count DESC, id ASC LIMIT ?";
        List<Article> out = new ArrayList<>();
        try (PreparedStatement ps = conn.prepareStatement(sql)) {
            ps.setInt(1, limit);
            try (ResultSet rs = ps.executeQuery()) {
                while (rs.next()) out.add(Article.fromRow(rs));
            }
        }
        return out;
    }

    public List<Article> related(Connection conn, String channel, long excludeId, int limit) throws SQLException {
        String sql = "SELECT * FROM news_articles WHERE withdrawn=0 AND published_at<=NOW() AND channel = ? AND id <> ? ORDER BY view_count DESC LIMIT ?";
        List<Article> out = new ArrayList<>();
        try (PreparedStatement ps = conn.prepareStatement(sql)) {
            ps.setString(1, channel);
            ps.setLong(2, excludeId);
            ps.setInt(3, limit);
            try (ResultSet rs = ps.executeQuery()) {
                while (rs.next()) out.add(Article.fromRow(rs));
            }
        }
        return out;
    }

    public Article findById(Connection conn, long id) throws SQLException {
        String sql = "SELECT * FROM news_articles WHERE withdrawn=0 AND published_at<=NOW() AND id = ?";
        try (PreparedStatement ps = conn.prepareStatement(sql)) {
            ps.setLong(1, id);
            try (ResultSet rs = ps.executeQuery()) {
                return rs.next() ? Article.fromRow(rs) : null;
            }
        }
    }

    public void incrementView(Connection conn, long id) throws SQLException {
        String sql = "UPDATE news_articles SET view_count = view_count + 1 WHERE withdrawn=0 AND published_at<=NOW() AND id = ?";
        try (PreparedStatement ps = conn.prepareStatement(sql)) {
            ps.setLong(1, id);
            ps.executeUpdate();
        }
    }
}
