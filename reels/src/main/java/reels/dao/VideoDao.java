package reels.dao;

import reels.model.ShortVideo;

import java.sql.*;
import java.util.*;

public class VideoDao {

    public List<ShortVideo> list(Connection conn, String category, String keyword) throws SQLException {
        StringBuilder sql = new StringBuilder("SELECT * FROM short_videos WHERE NOT EXISTS (SELECT 1 FROM submissions s WHERE s.video=short_videos.id AND s.status<>'PUBLIC')");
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

    public String publicCreator(Connection c,long id)throws SQLException{
        try(var s=c.prepareStatement("SELECT creator_handle FROM short_videos v LEFT JOIN submissions b ON b.video=v.id WHERE v.id=? AND (b.status IS NULL OR b.status='PUBLIC')")){
            s.setLong(1,id);try(var r=s.executeQuery()){return r.next()?r.getString(1):null;}
        }
    }

    public boolean toggle(Connection c,long uid,Object key,boolean subscribe)throws SQLException{
        String target=subscribe?"subscriptions":"hidden_videos",column=subscribe?"handle":"video";
        try(var s=c.prepareStatement("DELETE FROM "+target+" WHERE uid=? AND "+column+"=?")){
            s.setLong(1,uid);s.setObject(2,key);if(s.executeUpdate()>0)return false;
        }
        try(var s=c.prepareStatement("INSERT IGNORE INTO "+target+" VALUES(?,?)")){
            s.setLong(1,uid);s.setObject(2,key);s.executeUpdate();return true;
        }
    }

    public Map<Long,Integer> laterRanks(Connection c,long uid)throws SQLException{
        return orderedIds(c,uid,"SELECT video_id FROM watch_later WHERE user_id=? ORDER BY id DESC");
    }
    public Map<Long,Integer> savedRanks(Connection c,long uid)throws SQLException{
        return orderedIds(c,uid,"SELECT video_id FROM video_bookmarks WHERE user_id=? ORDER BY id DESC");
    }
    private Map<Long,Integer> orderedIds(Connection c,long uid,String sql)throws SQLException{
        Map<Long,Integer> ids=new HashMap<>();
        if(uid>0)try(var s=c.prepareStatement(sql)){
            s.setLong(1,uid);
            try(var r=s.executeQuery()){while(r.next())ids.put(r.getLong(1),ids.size());}
        }
        return ids;
    }
    public void setLater(Connection c,long uid,long id,boolean enabled)throws SQLException{
        try(var s=c.prepareStatement(enabled?
                "INSERT INTO watch_later(user_id,video_id) VALUES(?,?) ON DUPLICATE KEY UPDATE id=id":
                "DELETE FROM watch_later WHERE user_id=? AND video_id=?")){
            s.setLong(1,uid);s.setLong(2,id);s.executeUpdate();
        }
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

    public void saveProgress(Connection conn, long userId, long videoId, int positionSec, int watchedSec) throws SQLException {
        conn.setAutoCommit(false);
        try(var s=conn.prepareStatement("SELECT paused FROM local_preferences WHERE uid=? FOR UPDATE")){
            s.setLong(1,userId);try(var r=s.executeQuery()){if(r.next()&&r.getBoolean(1)){conn.rollback();return;}}
        }
        try(var s=conn.prepareStatement("SELECT duration_sec FROM short_videos WHERE id=?")){
            s.setLong(1,videoId);try(var r=s.executeQuery()){
                if(!r.next()){conn.rollback();return;}
                watchedSec=Math.clamp(watchedSec,0,r.getInt(1));
                positionSec=Math.clamp(positionSec,0,r.getInt(1));
            }
        }
        eco.Activity.record(conn,userId,videoId,positionSec);
        String sql = """
            INSERT INTO video_progress (user_id, video_id, position_sec, watched_sec)
            VALUES (?, ?, ?, ?)
            ON DUPLICATE KEY UPDATE position_sec = VALUES(position_sec), watched_sec = GREATEST(watched_sec,VALUES(watched_sec))
            """;
        try (PreparedStatement ps = conn.prepareStatement(sql)) {
            ps.setLong(1, userId);
            ps.setLong(2, videoId);
            ps.setInt(3, positionSec);
            ps.setInt(4, watchedSec);
            ps.executeUpdate();conn.commit();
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
