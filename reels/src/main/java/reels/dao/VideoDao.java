package reels.dao;

import reels.model.ShortVideo;

import java.sql.*;
import java.util.*;

public class VideoDao {

    public List<ShortVideo> list(Connection conn, String category, String keyword) throws SQLException {
        StringBuilder sql = new StringBuilder("SELECT * FROM short_videos WHERE 1=1");
        List<Object> params = new ArrayList<>();
        if (category != null && !category.isBlank() && !"all".equalsIgnoreCase(category)) {
            sql.append(" AND category = ?");
            params.add(category.trim().toLowerCase());
        }
        if (keyword != null && !keyword.isBlank()) {
            String like = "%" + keyword.trim() + "%";
            sql.append(" AND (title LIKE ? OR description LIKE ? OR tags LIKE ? OR creator_name LIKE ?)");
            params.add(like);
            params.add(like);
            params.add(like);
            params.add(like);
        }
        sql.append(" ORDER BY id ASC");

        List<ShortVideo> out = new ArrayList<>();
        try (PreparedStatement ps = conn.prepareStatement(sql.toString())) {
            for (int i = 0; i < params.size(); i++) ps.setObject(i + 1, params.get(i));
            try (ResultSet rs = ps.executeQuery()) {
                while (rs.next()) out.add(ShortVideo.fromRow(rs));
            }
        }
        return out;
    }

    public void incrementView(Connection conn, long videoId) throws SQLException {
        try (PreparedStatement ps = conn.prepareStatement("UPDATE short_videos SET view_count = view_count + 1 WHERE id = ?")) {
            ps.setLong(1, videoId);
            ps.executeUpdate();
        }
    }

    public Map<Long, Integer> getProgressMap(Connection conn, long userId) throws SQLException {
        Map<Long, Integer> map = new HashMap<>();
        if (userId <= 0) return map;
        try (PreparedStatement ps = conn.prepareStatement("SELECT video_id, position_sec FROM video_progress WHERE user_id = ?")) {
            ps.setLong(1, userId);
            try (ResultSet rs = ps.executeQuery()) {
                while (rs.next()) map.put(rs.getLong(1), rs.getInt(2));
            }
        }
        return map;
    }

    public void saveProgress(Connection conn, long userId, long videoId, int positionSec) throws SQLException {
        String sql = """
            INSERT INTO video_progress (user_id, video_id, position_sec)
            VALUES (?, ?, ?)
            ON DUPLICATE KEY UPDATE position_sec = VALUES(position_sec)
            """;
        try (PreparedStatement ps = conn.prepareStatement(sql)) {
            ps.setLong(1, userId);
            ps.setLong(2, videoId);
            ps.setInt(3, Math.max(0, positionSec));
            ps.executeUpdate();
        }
    }

    public Map<Long, Integer> countCommentsAll(Connection conn) throws SQLException {
        Map<Long, Integer> counts = new HashMap<>();
        try (PreparedStatement ps = conn.prepareStatement("SELECT video_id, COUNT(*) FROM video_comments GROUP BY video_id");
             ResultSet rs = ps.executeQuery()) {
            while (rs.next()) counts.put(rs.getLong(1), rs.getInt(2));
        }
        return counts;
    }
}
