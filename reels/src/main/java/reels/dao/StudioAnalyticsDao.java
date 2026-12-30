package reels.dao;

import eco.Dao;

import java.sql.SQLException;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.util.*;

import static eco.Util.*;

/**
 * 创作者数据分析与审核治理统计 DAO（严格基于真实业务表聚合，无硬编码数据）。
 */
public final class StudioAnalyticsDao {
    private static final DateTimeFormatter ISO_DAY = DateTimeFormatter.ISO_LOCAL_DATE;

    private StudioAnalyticsDao() {}

    public static Map<String, Object> creatorAnalytics(Dao d, long uid, int days) throws SQLException {
        int rangeDays = Math.max(7, Math.min(30, days));
        LocalDate today = LocalDate.now();
        LocalDate startDate = today.minusDays(rangeDays - 1L);
        String startDayStr = startDate.format(ISO_DAY);

        // 1. 创作者各作品核心指标（播放量、有效观看时长、完播人数、互动数）
        var videoRows = d.list("""
            SELECT v.id, v.title, v.category, v.poster_url posterUrl, v.duration_sec durationSec,
                   v.creator_handle creatorHandle, v.view_count viewCount, v.like_count likeCount,
                   v.bookmark_count bookmarkCount, v.share_count shareCount, v.created_at createdAt,
                   s.status, s.version,
                   COALESCE(cmt.cnt, 0) commentCount,
                   COALESCE(wl.cnt, 0) watchLaterCount,
                   COALESCE(vp.tracked_viewers, 0) trackedViewers,
                   COALESCE(vp.effective_watch_sec, 0) effectiveWatchSec,
                   COALESCE(vp.completed_viewers, 0) completedViewers,
                   COALESCE(hist.visit_days, 0) historyVisits
            FROM short_videos v
            JOIN submissions s ON s.video = v.id
            LEFT JOIN (
                SELECT video_id, COUNT(*) cnt
                FROM video_comments
                GROUP BY video_id
            ) cmt ON cmt.video_id = v.id
            LEFT JOIN (
                SELECT video_id, COUNT(*) cnt
                FROM watch_later
                GROUP BY video_id
            ) wl ON wl.video_id = v.id
            LEFT JOIN (
                SELECT p.video_id,
                       COUNT(*) tracked_viewers,
                       SUM(LEAST(GREATEST(1, sv.duration_sec), GREATEST(0, p.watched_sec))) effective_watch_sec,
                       SUM(CASE
                             WHEN p.watched_sec >= GREATEST(1, CEIL(sv.duration_sec * 0.85)) THEN 1
                             ELSE 0
                           END) completed_viewers
                FROM video_progress p
                JOIN short_videos sv ON sv.id = p.video_id
                JOIN submissions sb ON sb.video = sv.id
                WHERE sb.creator = ? AND p.watched_sec > 0
                GROUP BY p.video_id
            ) vp ON vp.video_id = v.id
            LEFT JOIN (
                SELECT h.item, COUNT(*) visit_days
                FROM local_history h
                JOIN submissions sb ON sb.video = h.item
                WHERE sb.creator = ?
                GROUP BY h.item
            ) hist ON hist.item = v.id
            WHERE s.creator = ?
            ORDER BY v.view_count DESC, COALESCE(vp.effective_watch_sec, 0) DESC, v.id DESC
            """, uid, uid, uid);

        long totalViews = 0;
        long totalLikes = 0;
        long totalBookmarks = 0;
        long totalComments = 0;
        long totalWatchLater = 0;
        long totalEffectiveWatchSec = 0;
        long totalTrackedSessions = 0;
        long totalCompletedSessions = 0;
        double ratioWeightSum = 0.0;
        int publicWorks = 0;
        int pendingWorks = 0;

        List<Map<String, Object>> videos = new ArrayList<>(videoRows.size());
        for (var row : videoRows) {
            long views = asLong(row, "viewCount");
            long likes = asLong(row, "likeCount");
            long bookmarks = asLong(row, "bookmarkCount");
            long comments = asLong(row, "commentCount");
            long watchLater = asLong(row, "watchLaterCount");
            long dur = Math.max(1, asLong(row, "durationSec"));
            long tracked = asLong(row, "trackedViewers");
            long effSec = asLong(row, "effectiveWatchSec");
            long completed = asLong(row, "completedViewers");
            String status = str(row, "status");

            totalViews += views;
            totalLikes += likes;
            totalBookmarks += bookmarks;
            totalComments += comments;
            totalWatchLater += watchLater;
            totalEffectiveWatchSec += effSec;
            totalTrackedSessions += tracked;
            totalCompletedSessions += completed;
            if ("PUBLIC".equals(status)) publicWorks++;
            if ("PENDING".equals(status)) pendingWorks++;

            double avgWatchSec = tracked > 0 ? round1((double) effSec / tracked) : 0.0;
            double avgWatchRatio = tracked > 0 ? Math.min(100.0, round1((effSec * 100.0) / (tracked * (double) dur))) : 0.0;
            double completionRate = tracked > 0 ? Math.min(100.0, round1((completed * 100.0) / tracked)) : 0.0;
            if (tracked > 0) {
                ratioWeightSum += avgWatchRatio * tracked;
            }

            Map<String, Object> item = new LinkedHashMap<>();
            item.put("id", asLong(row, "id"));
            item.put("title", str(row, "title"));
            item.put("category", str(row, "category"));
            item.put("posterUrl", str(row, "posterUrl"));
            item.put("durationSec", dur);
            item.put("status", status);
            item.put("version", asLong(row, "version"));
            item.put("createdAt", str(row, "createdAt"));
            item.put("viewCount", views);
            item.put("likeCount", likes);
            item.put("bookmarkCount", bookmarks);
            item.put("commentCount", comments);
            item.put("watchLaterCount", watchLater);
            item.put("trackedViewers", tracked);
            item.put("effectiveWatchSec", effSec);
            item.put("completedViewers", completed);
            item.put("historyVisits", asLong(row, "historyVisits"));
            item.put("avgWatchSec", avgWatchSec);
            item.put("avgWatchRatio", avgWatchRatio);
            item.put("completionRate", completionRate);
            videos.add(item);
        }

        // 2. 创作者粉丝订阅数与独立观众数
        var subRow = d.one("""
            SELECT COUNT(DISTINCT sub.uid) cnt
            FROM subscriptions sub
            WHERE sub.handle = ?
               OR sub.handle IN (
                   SELECT DISTINCT v.creator_handle
                   FROM short_videos v
                   JOIN submissions s ON s.video = v.id
                   WHERE s.creator = ?
               )
            """, "@creator" + uid, uid);
        long subscriberCount = subRow != null ? asLong(subRow, "cnt") : 0;

        var audienceRow = d.one("""
            SELECT COUNT(DISTINCT p.user_id) cnt
            FROM video_progress p
            JOIN submissions s ON s.video = p.video_id
            WHERE s.creator = ? AND p.watched_sec > 0
            """, uid);
        long uniqueAudience = audienceRow != null ? asLong(audienceRow, "cnt") : 0;

        // 3. 最近 N 天真实互动与观看趋势（按日期分桶，无数据日期补 0）
        Map<String, Map<String, Object>> dailyMap = new LinkedHashMap<>();
        for (int i = 0; i < rangeDays; i++) {
            String dayKey = startDate.plusDays(i).format(ISO_DAY);
            Map<String, Object> bucket = new LinkedHashMap<>();
            bucket.put("date", dayKey);
            bucket.put("watchSessions", 0L);
            bucket.put("effectiveWatchSec", 0L);
            bucket.put("likes", 0L);
            bucket.put("comments", 0L);
            dailyMap.put(dayKey, bucket);
        }

        var historyDays = d.list("""
            SELECT DATE_FORMAT(h.visited, '%Y-%m-%d') d, COUNT(*) cnt
            FROM local_history h
            JOIN submissions s ON s.video = h.item
            WHERE s.creator = ? AND h.visited >= ?
            GROUP BY d
            """, uid, startDayStr);
        for (var r : historyDays) {
            var bucket = dailyMap.get(str(r, "d"));
            if (bucket != null) bucket.put("watchSessions", asLong(r, "cnt"));
        }

        var watchDays = d.list("""
            SELECT DATE_FORMAT(p.updated_at, '%Y-%m-%d') d,
                   COALESCE(SUM(LEAST(GREATEST(1, v.duration_sec), GREATEST(0, p.watched_sec))), 0) sec
            FROM video_progress p
            JOIN short_videos v ON v.id = p.video_id
            JOIN submissions s ON s.video = v.id
            WHERE s.creator = ? AND p.watched_sec > 0 AND DATE(p.updated_at) >= ?
            GROUP BY d
            """, uid, startDayStr);
        for (var r : watchDays) {
            var bucket = dailyMap.get(str(r, "d"));
            if (bucket != null) bucket.put("effectiveWatchSec", asLong(r, "sec"));
        }

        var likeDays = d.list("""
            SELECT DATE_FORMAT(l.created_at, '%Y-%m-%d') d, COUNT(*) cnt
            FROM video_likes l
            JOIN submissions s ON s.video = l.video_id
            WHERE s.creator = ? AND DATE(l.created_at) >= ?
            GROUP BY d
            """, uid, startDayStr);
        for (var r : likeDays) {
            var bucket = dailyMap.get(str(r, "d"));
            if (bucket != null) bucket.put("likes", asLong(r, "cnt"));
        }

        var commentDays = d.list("""
            SELECT DATE_FORMAT(c.created_at, '%Y-%m-%d') d, COUNT(*) cnt
            FROM video_comments c
            JOIN submissions s ON s.video = c.video_id
            WHERE s.creator = ? AND DATE(c.created_at) >= ?
            GROUP BY d
            """, uid, startDayStr);
        for (var r : commentDays) {
            var bucket = dailyMap.get(str(r, "d"));
            if (bucket != null) bucket.put("comments", asLong(r, "cnt"));
        }

        Map<String, Object> summary = new LinkedHashMap<>();
        summary.put("rangeDays", rangeDays);
        summary.put("totalWorks", videos.size());
        summary.put("publicWorks", publicWorks);
        summary.put("pendingWorks", pendingWorks);
        summary.put("totalViews", totalViews);
        summary.put("totalLikes", totalLikes);
        summary.put("totalBookmarks", totalBookmarks);
        summary.put("totalComments", totalComments);
        summary.put("totalWatchLater", totalWatchLater);
        summary.put("subscriberCount", subscriberCount);
        summary.put("uniqueAudience", uniqueAudience);
        summary.put("trackedSessions", totalTrackedSessions);
        summary.put("totalEffectiveWatchSec", totalEffectiveWatchSec);
        summary.put("avgWatchSec", totalTrackedSessions > 0 ? round1((double) totalEffectiveWatchSec / totalTrackedSessions) : 0.0);
        summary.put("avgWatchRatio", totalTrackedSessions > 0 ? Math.min(100.0, round1(ratioWeightSum / totalTrackedSessions)) : 0.0);
        summary.put("completionRate", totalTrackedSessions > 0 ? Math.min(100.0, round1((totalCompletedSessions * 100.0) / totalTrackedSessions)) : 0.0);

        Map<String, Object> res = new LinkedHashMap<>();
        res.put("summary", summary);
        res.put("daily", new ArrayList<>(dailyMap.values()));
        res.put("videos", videos);
        return res;
    }

    public static Map<String, Object> reviewSummary(Dao d) throws SQLException {
        var subRow = d.one("""
            SELECT
                COALESCE(SUM(status = 'PENDING'), 0) pendingCount,
                COALESCE(SUM(status = 'PUBLIC'), 0) publicCount,
                COALESCE(SUM(status = 'REJECTED'), 0) rejectedCount,
                COALESCE(SUM(status = 'OFFLINE'), 0) offlineCount
            FROM submissions
            """);
        var repRow = d.one("SELECT COUNT(*) cnt FROM video_reports WHERE status = 'OPEN'");
        var appRow = d.one("SELECT COUNT(*) cnt FROM studio_appeals WHERE status = 'OPEN'");
        var logRow = d.one("""
            SELECT
                COALESCE(SUM(DATE(created) = CURDATE() AND status IN ('PUBLIC','REJECTED','OFFLINE')), 0) reviewedToday,
                COALESCE(SUM(created >= NOW() - INTERVAL 7 DAY AND status IN ('PUBLIC','REJECTED','OFFLINE')), 0) reviewed7d
            FROM moderation_log
            """);

        Map<String, Object> res = new LinkedHashMap<>();
        res.put("pendingCount", subRow != null ? asLong(subRow, "pendingCount") : 0);
        res.put("publicCount", subRow != null ? asLong(subRow, "publicCount") : 0);
        res.put("rejectedCount", subRow != null ? asLong(subRow, "rejectedCount") : 0);
        res.put("offlineCount", subRow != null ? asLong(subRow, "offlineCount") : 0);
        res.put("openReports", repRow != null ? asLong(repRow, "cnt") : 0);
        res.put("openAppeals", appRow != null ? asLong(appRow, "cnt") : 0);
        res.put("reviewedToday", logRow != null ? asLong(logRow, "reviewedToday") : 0);
        res.put("reviewed7d", logRow != null ? asLong(logRow, "reviewed7d") : 0);
        return res;
    }

    private static long asLong(Map<String, Object> m, String k) {
        if (m == null) return 0L;
        Object v = m.get(k);
        if (v == null) return 0L;
        if (v instanceof Number n) return n.longValue();
        String s = v.toString().trim();
        if (s.isEmpty()) return 0L;
        try {
            return Long.parseLong(s);
        } catch (NumberFormatException ex) {
            try {
                return Math.round(Double.parseDouble(s));
            } catch (NumberFormatException ignored) {
                return 0L;
            }
        }
    }

    private static double round1(double v) {
        return Math.round(v * 10.0) / 10.0;
    }
}
