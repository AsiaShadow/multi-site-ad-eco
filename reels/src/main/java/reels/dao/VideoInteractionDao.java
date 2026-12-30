package reels.dao;

import reels.model.ShortVideo;

import java.sql.*;
import java.util.*;

public class VideoInteractionDao {

    public Set<Long> findLikedIds(Connection conn, long userId) throws SQLException {
        Set<Long> set = new HashSet<>();
        if (userId <= 0) return set;
        try (PreparedStatement ps = conn.prepareStatement("SELECT video_id FROM video_likes WHERE user_id = ?")) {
            ps.setLong(1, userId);
            try (ResultSet rs = ps.executeQuery()) {
                while (rs.next()) set.add(rs.getLong(1));
            }
        }
        return set;
    }

    public Set<Long> findBookmarkedIds(Connection conn, long userId) throws SQLException {
        Set<Long> set = new HashSet<>();
        if (userId <= 0) return set;
        try (PreparedStatement ps = conn.prepareStatement("SELECT video_id FROM video_bookmarks WHERE user_id = ?")) {
            ps.setLong(1, userId);
            try (ResultSet rs = ps.executeQuery()) {
                while (rs.next()) set.add(rs.getLong(1));
            }
        }
        return set;
    }

    public Map<String, Object> toggleLike(Connection conn, long userId, long videoId) throws SQLException {
        boolean exists = findLikedIds(conn, userId).contains(videoId);
        if (exists) {
            try (PreparedStatement ps = conn.prepareStatement("DELETE FROM video_likes WHERE user_id = ? AND video_id = ?")) {
                ps.setLong(1, userId);
                ps.setLong(2, videoId);
                ps.executeUpdate();
            }
            try (PreparedStatement ps = conn.prepareStatement("UPDATE short_videos SET like_count = GREATEST(0, like_count - 1) WHERE id = ?")) {
                ps.setLong(1, videoId);
                ps.executeUpdate();
            }
        } else {
            try (PreparedStatement ps = conn.prepareStatement("INSERT IGNORE INTO video_likes (user_id, video_id) VALUES (?, ?)")) {
                ps.setLong(1, userId);
                ps.setLong(2, videoId);
                ps.executeUpdate();
            }
            try (PreparedStatement ps = conn.prepareStatement("UPDATE short_videos SET like_count = like_count + 1 WHERE id = ?")) {
                ps.setLong(1, videoId);
                ps.executeUpdate();
            }
        }
        int count = 0;
        try (PreparedStatement ps = conn.prepareStatement("SELECT like_count FROM short_videos WHERE id = ?")) {
            ps.setLong(1, videoId);
            try (ResultSet rs = ps.executeQuery()) {
                if (rs.next()) count = rs.getInt(1);
            }
        }
        Map<String, Object> res = new LinkedHashMap<>();
        res.put("liked", !exists);
        res.put("likeCount", count);
        return res;
    }

    public Map<String, Object> toggleBookmark(Connection conn, long userId, long videoId) throws SQLException {
        boolean exists = findBookmarkedIds(conn, userId).contains(videoId);
        if (exists) {
            try (PreparedStatement ps = conn.prepareStatement("DELETE FROM video_bookmarks WHERE user_id = ? AND video_id = ?")) {
                ps.setLong(1, userId);
                ps.setLong(2, videoId);
                ps.executeUpdate();
            }
            try (PreparedStatement ps = conn.prepareStatement("UPDATE short_videos SET bookmark_count = GREATEST(0, bookmark_count - 1) WHERE id = ?")) {
                ps.setLong(1, videoId);
                ps.executeUpdate();
            }
        } else {
            try (PreparedStatement ps = conn.prepareStatement("INSERT IGNORE INTO video_bookmarks (user_id, video_id) VALUES (?, ?)")) {
                ps.setLong(1, userId);
                ps.setLong(2, videoId);
                ps.executeUpdate();
            }
            try (PreparedStatement ps = conn.prepareStatement("UPDATE short_videos SET bookmark_count = bookmark_count + 1 WHERE id = ?")) {
                ps.setLong(1, videoId);
                ps.executeUpdate();
            }
        }
        int count = 0;
        try (PreparedStatement ps = conn.prepareStatement("SELECT bookmark_count FROM short_videos WHERE id = ?")) {
            ps.setLong(1, videoId);
            try (ResultSet rs = ps.executeQuery()) {
                if (rs.next()) count = rs.getInt(1);
            }
        }
        Map<String, Object> res = new LinkedHashMap<>();
        res.put("bookmarked", !exists);
        res.put("bookmarkCount", count);
        return res;
    }

    public List<Map<String, Object>> listComments(Connection conn, long videoId) throws SQLException {
        String sql = "SELECT id, video_id, user_id, author_name, content, created_at FROM video_comments WHERE video_id = ? ORDER BY id DESC LIMIT 50";
        List<Map<String, Object>> out = new ArrayList<>();
        try (PreparedStatement ps = conn.prepareStatement(sql)) {
            ps.setLong(1, videoId);
            try (ResultSet rs = ps.executeQuery()) {
                while (rs.next()) {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("id", rs.getLong("id"));
                    m.put("videoId", rs.getLong("video_id"));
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

    public Map<String, Object> addComment(Connection conn, long videoId, long userId, String authorName, String content) throws SQLException {
        String sql = "INSERT INTO video_comments (video_id, user_id, author_name, content) VALUES (?, ?, ?, ?)";
        long id = -1;
        try (PreparedStatement ps = conn.prepareStatement(sql, Statement.RETURN_GENERATED_KEYS)) {
            ps.setLong(1, videoId);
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
        m.put("videoId", videoId);
        m.put("userId", userId);
        m.put("authorName", authorName);
        m.put("content", content);
        m.put("createdAt", "刚刚");
        return m;
    }

    public List<Map<String, Object>> listBookmarkedVideos(Connection conn, long userId) throws SQLException {
        String sql = """
            SELECT v.*
            FROM video_bookmarks b
            JOIN short_videos v ON v.id = b.video_id
            WHERE b.user_id = ? AND NOT EXISTS (SELECT 1 FROM submissions s WHERE s.video=v.id AND s.status<>'PUBLIC')
            ORDER BY b.created_at DESC
            """;
        List<Map<String, Object>> out = new ArrayList<>();
        try (PreparedStatement ps = conn.prepareStatement(sql)) {
            ps.setLong(1, userId);
            try (ResultSet rs = ps.executeQuery()) {
                while (rs.next()) out.add(ShortVideo.fromRow(rs).toMap());
            }
        }
        return out;
    }
}
