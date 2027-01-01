package news.dao;

import eco.ApiError;
import eco.Dao;
import news.util.Maps;

import java.sql.SQLException;
import java.util.*;
import java.util.regex.Pattern;

import static eco.ApiError.check;
import static eco.ApiError.permit;
import static eco.Util.*;

public final class EditorialDao {
    private static final Set<String> CHANNELS = Set.of("sports", "audio", "camera", "outdoor");
    private static final Pattern SAFE_COVER = Pattern.compile("^/news/images/[a-zA-Z0-9._-]+\\.(jpg|jpeg|png|webp)$");

    public static List<Map<String, Object>> coverPresets() {
        return List.of(
            obj("url", "/news/images/news-sports.jpg", "label", "运动赛道特写", "channel", "sports"),
            obj("url", "/news/images/prod-1-shoe.jpg", "label", "竞速碳板跑鞋", "channel", "sports"),
            obj("url", "/news/images/prod-5-watch.jpg", "label", "双频运动腕表", "channel", "sports"),
            obj("url", "/news/images/news-audio.jpg", "label", "声学听音空间", "channel", "audio"),
            obj("url", "/news/images/prod-2-headphone.jpg", "label", "旗舰头戴降噪", "channel", "audio"),
            obj("url", "/news/images/prod-6-earbuds.jpg", "label", "真无线动圈单元", "channel", "audio"),
            obj("url", "/news/images/news-camera.jpg", "label", "雨夜街头影像", "channel", "camera"),
            obj("url", "/news/images/prod-3-camera.jpg", "label", "全画幅微单机身", "channel", "camera"),
            obj("url", "/news/images/prod-7-lens.jpg", "label", "大光圈定焦镜头", "channel", "camera"),
            obj("url", "/news/images/news-outdoor.jpg", "label", "高海拔山野营地", "channel", "outdoor"),
            obj("url", "/news/images/prod-4-tent.jpg", "label", "轻量化徒步帐篷", "channel", "outdoor"),
            obj("url", "/news/images/prod-8-backpack.jpg", "label", "背负系统登山包", "channel", "outdoor")
        );
    }

    public static String normalizeChannel(String raw, String fallback) {
        String c = raw == null ? "" : raw.trim().toLowerCase(Locale.ROOT);
        if (c.isEmpty()) return fallback;
        check(CHANNELS.contains(c), "请选择有效的所属频道");
        return c;
    }

    public static String normalizeCover(String raw, String channel) {
        String v = raw == null ? "" : raw.trim();
        if (v.isEmpty()) {
            return "/news/images/news-" + channel + ".jpg";
        }
        check(!v.contains("..") && SAFE_COVER.matcher(v).matches(), "请选择站内允许的封面图片");
        return v;
    }

    public static String normalizeTags(String raw) {
        if (raw == null || raw.isBlank()) return "";
        String[] parts = raw.replace('，', ',').replace('、', ',').replace('#', ' ').split(",");
        LinkedHashSet<String> out = new LinkedHashSet<>();
        for (String p : parts) {
            String t = p.trim();
            if (!t.isEmpty()) {
                check(t.length() <= 24, "单个话题标签不能超过 24 个字符");
                out.add(t);
                if (out.size() >= 5) break;
            }
        }
        String joined = String.join(",", out);
        check(joined.length() <= 180, "标签总长度过长");
        return joined;
    }

    public static int estimateReadMinutes(String rawContent) {
        int len = rawContent == null ? 0 : rawContent.replaceAll("\\s+", "").length();
        return Math.max(1, Math.min(30, (int) Math.ceil(Math.max(1, len) / 320.0)));
    }

    public static String renderSafeHtml(String rawContent) {
        String normalized = (rawContent == null ? "" : rawContent).replace("\r\n", "\n").replace('\r', '\n').trim();
        if (normalized.isEmpty()) return "";
        String[] blocks = normalized.split("\\n\\s*\\n+");
        StringBuilder sb = new StringBuilder();
        for (String block : blocks) {
            String trimmed = block.trim();
            if (trimmed.isEmpty()) continue;
            if (trimmed.startsWith("### ")) {
                sb.append("<h3>").append(escapeHtml(trimmed.substring(4).trim())).append("</h3>");
            } else if (trimmed.startsWith("## ")) {
                sb.append("<h2>").append(escapeHtml(trimmed.substring(3).trim())).append("</h2>");
            } else if (trimmed.startsWith("> ")) {
                String quote = trimmed.replaceAll("(?m)^>\\s?", "");
                sb.append("<blockquote><p>").append(escapeHtml(quote).replace("\n", "<br/>")).append("</p></blockquote>");
            } else {
                sb.append("<p>").append(escapeHtml(trimmed).replace("\n", "<br/>")).append("</p>");
            }
        }
        return sb.toString();
    }

    private static String escapeHtml(String s) {
        StringBuilder out = new StringBuilder(s.length() + 16);
        for (int i = 0; i < s.length(); i++) {
            char ch = s.charAt(i);
            switch (ch) {
                case '&' -> out.append("&amp;");
                case '<' -> out.append("&lt;");
                case '>' -> out.append("&gt;");
                case '"' -> out.append("&quot;");
                case '\'' -> out.append("&#39;");
                default -> out.append(ch);
            }
        }
        return out.toString();
    }

    public static String lookupUsername(Dao d, long uid) throws SQLException {
        var row = d.one("SELECT username FROM users WHERE id = ?", uid);
        if (row != null) {
            String name = str(row, "username");
            if (!name.isEmpty()) return name;
        }
        return "潮汐作者#" + uid;
    }

    public static Map<String, Object> toView(Map<String, Object> row) {
        if (row == null) return null;
        String tags = str(row, "tags");
        String content = row.get("content") == null ? "" : String.valueOf(row.get("content"));
        Object articleIdObj = row.get("article_id");
        Long articleId = articleIdObj instanceof Number n ? n.longValue() : null;
        Object reviewerIdObj = row.get("reviewer_id");
        long reviewerId = reviewerIdObj instanceof Number n ? n.longValue() : 0L;
        int version = row.get("version") instanceof Number n ? n.intValue() : 1;
        int readMinutes = row.get("read_minutes") instanceof Number n ? n.intValue() : 3;

        Map<String, Object> m = new LinkedHashMap<>();
        m.put("id", ((Number) row.get("id")).longValue());
        m.put("authorId", ((Number) row.get("author_id")).longValue());
        m.put("authorName", str(row, "author_name"));
        m.put("sourceName", str(row, "source_name"));
        m.put("channel", str(row, "channel"));
        m.put("title", str(row, "title"));
        m.put("summary", str(row, "summary"));
        m.put("content", content);
        m.put("renderedHtml", renderSafeHtml(content));
        m.put("coverImage", str(row, "cover_image"));
        m.put("tags", tags);
        m.put("tagList", Maps.splitTags(tags));
        m.put("readMinutes", readMinutes);
        m.put("status", str(row, "status"));
        m.put("version", version);
        m.put("reviewNote", str(row, "review_note"));
        m.put("reviewerId", reviewerId);
        m.put("reviewerName", str(row, "reviewer_name"));
        m.put("articleId", articleId);
        m.put("submittedAt", row.get("submitted_at"));
        m.put("reviewedAt", row.get("reviewed_at"));
        m.put("createdAt", row.get("created_at"));
        m.put("updatedAt", row.get("updated_at"));
        return m;
    }

    public static List<Map<String, Object>> listMine(Dao d, long uid) throws SQLException {
        var rows = d.list(
            "SELECT * FROM news_submissions WHERE author_id = ? ORDER BY updated_at DESC, id DESC",
            uid
        );
        List<Map<String, Object>> out = new ArrayList<>(rows.size());
        for (var r : rows) out.add(toView(r));
        return out;
    }

    public static List<Map<String, Object>> listForReview(Dao d, String statusFilter) throws SQLException {
        StringBuilder sql = new StringBuilder(
            "SELECT * FROM news_submissions WHERE status <> 'DRAFT'"
        );
        List<Object> params = new ArrayList<>();
        if (statusFilter != null && !statusFilter.isBlank() && !"ALL".equalsIgnoreCase(statusFilter)) {
            String st = statusFilter.trim().toUpperCase(Locale.ROOT);
            check(Set.of("PENDING", "REJECTED", "PUBLISHED", "WITHDRAWN").contains(st), "无效的审核状态筛选");
            sql.append(" AND status = ?");
            params.add(st);
        }
        sql.append(" ORDER BY CASE status WHEN 'PENDING' THEN 0 WHEN 'REJECTED' THEN 1 WHEN 'PUBLISHED' THEN 2 ELSE 3 END, updated_at DESC, id DESC");
        var rows = d.list(sql.toString(), params.toArray());
        List<Map<String, Object>> out = new ArrayList<>(rows.size());
        for (var r : rows) out.add(toView(r));
        return out;
    }

    public static Map<String, Object> reviewCounts(Dao d) throws SQLException {
        var rows = d.list("SELECT status, COUNT(*) AS cnt FROM news_submissions WHERE status <> 'DRAFT' GROUP BY status");
        int pending = 0, rejected = 0, published = 0, withdrawn = 0;
        for (var r : rows) {
            String st = str(r, "status");
            int cnt = r.get("cnt") instanceof Number n ? n.intValue() : 0;
            switch (st) {
                case "PENDING" -> pending = cnt;
                case "REJECTED" -> rejected = cnt;
                case "PUBLISHED" -> published = cnt;
                case "WITHDRAWN" -> withdrawn = cnt;
                default -> {}
            }
        }
        return obj("pending", pending, "rejected", rejected, "published", published, "withdrawn", withdrawn);
    }

    public static List<Map<String, Object>> listLogs(Dao d, long submissionId) throws SQLException {
        return d.list(
            "SELECT id, submission_id AS submissionId, article_id AS articleId, actor_id AS actorId, actor_role AS actorRole, action, version, note, created_at AS createdAt " +
            "FROM news_editorial_logs WHERE submission_id = ? ORDER BY id DESC LIMIT 30",
            submissionId
        );
    }

    public static Map<String, Object> findForViewer(Dao d, long id, long uid, String role) throws SQLException {
        var row = d.one("SELECT * FROM news_submissions WHERE id = ?", id);
        if (row == null) throw new ApiError(404, "稿件不存在");
        long authorId = ((Number) row.get("author_id")).longValue();
        String status = str(row, "status");
        boolean isOwner = authorId == uid;
        boolean isEditor = "EDITOR".equals(role);
        if (!isOwner && !(isEditor && !"DRAFT".equals(status))) {
            throw new ApiError(404, "稿件不存在或无权查看");
        }
        Map<String, Object> out = toView(row);
        out.put("logs", listLogs(d, id));
        return out;
    }

    private static long parseOptionalId(Map<String, Object> body, String key) {
        Object v = body.get(key);
        if (v == null) return 0L;
        String s = String.valueOf(v).trim();
        if (s.isEmpty()) return 0L;
        try {
            long n = Long.parseLong(s);
            check(n >= 0, "编号格式有误");
            return n;
        } catch (NumberFormatException e) {
            throw new ApiError(400, "编号格式有误");
        }
    }

    private static int parseOptionalVersion(Map<String, Object> body) {
        Object v = body.get("version");
        if (v == null) return 0;
        String s = String.valueOf(v).trim();
        if (s.isEmpty()) return 0;
        try {
            int n = Integer.parseInt(s);
            check(n > 0, "版本号无效");
            return n;
        } catch (NumberFormatException e) {
            throw new ApiError(400, "版本号无效");
        }
    }

    private static String normalizeRawContent(Map<String, Object> body) {
        Object v = body.get("content");
        return v == null ? "" : String.valueOf(v).replace("\r\n", "\n").trim();
    }

    public static Map<String, Object> saveOrSubmit(
        Dao d,
        long uid,
        String role,
        Map<String, Object> body,
        boolean submitForReview
    ) throws SQLException {
        long id = parseOptionalId(body, "id");
        int expectedVersion = parseOptionalVersion(body);
        String channel = normalizeChannel(str(body, "channel"), "sports");
        String title = str(body, "title");
        String summary = str(body, "summary");
        String content = normalizeRawContent(body);
        String coverImage = normalizeCover(str(body, "coverImage"), channel);
        String tags = normalizeTags(str(body, "tags"));
        String sourceName = str(body, "sourceName");
        if (sourceName.isEmpty()) sourceName = "读者来稿";
        check(sourceName.length() <= 40, "专栏署名不能超过 40 个字符");

        check(title.length() <= 160, "标题不能超过 160 个字符");
        check(summary.length() <= 320, "导语摘要不能超过 320 个字符");
        check(content.length() <= 12000, "正文不能超过 12000 个字符");

        if (submitForReview) {
            check(title.length() >= 4, "送审标题至少需要 4 个字符");
            check(summary.length() >= 10, "送审导语摘要至少需要 10 个字符");
            check(content.length() >= 30, "送审正文至少需要 30 个字符");
        } else {
            check(!title.isEmpty() || !content.isEmpty() || !summary.isEmpty(), "请先填写标题或正文再保存草稿");
        }

        int readMinutes = estimateReadMinutes(content);
        String authorName = lookupUsername(d, uid);

        d.begin();
        if (id == 0L) {
            String status = submitForReview ? "PENDING" : "DRAFT";
            long newId = d.insert(
                "INSERT INTO news_submissions (author_id, author_name, source_name, channel, title, summary, content, cover_image, tags, read_minutes, status, version, submitted_at) " +
                "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, " + (submitForReview ? "NOW()" : "NULL") + ")",
                uid, authorName, sourceName, channel, title, summary, content, coverImage, tags, readMinutes, status
            );
            if (submitForReview) {
                d.insert(
                    "INSERT INTO news_editorial_logs (submission_id, article_id, actor_id, actor_role, action, version, note) VALUES (?, NULL, ?, ?, 'SUBMIT', 1, '首次提交审核')",
                    newId, uid, role
                );
            }
            var saved = d.one("SELECT * FROM news_submissions WHERE id = ?", newId);
            d.commit();
            return toView(saved);
        }

        var existing = d.one("SELECT * FROM news_submissions WHERE id = ? FOR UPDATE", id);
        if (existing == null || ((Number) existing.get("author_id")).longValue() != uid) {
            throw new ApiError(404, "稿件不存在或无权操作");
        }
        String currentStatus = str(existing, "status");
        int currentVersion = ((Number) existing.get("version")).intValue();

        if (!"DRAFT".equals(currentStatus) && !"REJECTED".equals(currentStatus)) {
            throw new ApiError(409, "当前状态下不可修改稿件，请刷新查看最新进度");
        }
        if (expectedVersion > 0 && expectedVersion != currentVersion) {
            throw new ApiError(409, "稿件版本已更新，请刷新后重试");
        }

        int nextVersion = currentVersion + 1;
        String nextStatus = submitForReview ? "PENDING" : currentStatus;
        String nextReviewNote = submitForReview ? "" : str(existing, "review_note");

        int changed = d.update(
            "UPDATE news_submissions SET channel=?, title=?, summary=?, content=?, cover_image=?, tags=?, source_name=?, read_minutes=?, status=?, version=?, review_note=?, " +
            "submitted_at = " + (submitForReview ? "NOW()" : "submitted_at") + " " +
            "WHERE id = ? AND author_id = ? AND version = ?",
            channel, title, summary, content, coverImage, tags, sourceName, readMinutes,
            nextStatus, nextVersion, nextReviewNote, id, uid, currentVersion
        );
        if (changed != 1) {
            throw new ApiError(409, "稿件并发更新冲突，请刷新后重试");
        }

        if (submitForReview) {
            String action = "REJECTED".equals(currentStatus) ? "RESUBMIT" : "SUBMIT";
            String logNote = "REJECTED".equals(currentStatus) ? "按退回意见修改后重新送审" : "提交编辑部审核";
            d.insert(
                "INSERT INTO news_editorial_logs (submission_id, article_id, actor_id, actor_role, action, version, note) VALUES (?, NULL, ?, ?, ?, ?, ?)",
                id, uid, role, action, nextVersion, logNote
            );
        }

        var updated = d.one("SELECT * FROM news_submissions WHERE id = ?", id);
        d.commit();
        return toView(updated);
    }

    public static void deleteDraft(Dao d, long uid, Map<String, Object> body) throws SQLException {
        long id = parseOptionalId(body, "id");
        check(id > 0, "请指定要删除的稿件");
        d.begin();
        var existing = d.one("SELECT id, author_id, status FROM news_submissions WHERE id = ? FOR UPDATE", id);
        if (existing == null || ((Number) existing.get("author_id")).longValue() != uid) {
            throw new ApiError(404, "稿件不存在或无权删除");
        }
        String status = str(existing, "status");
        if (!"DRAFT".equals(status) && !"REJECTED".equals(status)) {
            throw new ApiError(409, "仅草稿或已退回稿件支持删除");
        }
        d.update("DELETE FROM news_editorial_logs WHERE submission_id = ?", id);
        d.update("DELETE FROM news_submissions WHERE id = ? AND author_id = ?", id, uid);
        d.commit();
    }

    public static Map<String, Object> decide(Dao d, long editorId, String role, Map<String, Object> body) throws SQLException {
        permit("EDITOR".equals(role));
        long id = parseOptionalId(body, "id");
        int expectedVersion = parseOptionalVersion(body);
        String action = str(body, "action").toLowerCase(Locale.ROOT);
        String reason = str(body, "reason");
        check(id > 0, "无效稿件编号");
        check(expectedVersion > 0, "缺少稿件版本号");
        check(Set.of("approve", "reject", "withdraw", "restore").contains(action), "无效的审核操作");
        check(reason.length() <= 260, "处理理由不能超过 260 个字符");

        String editorName = lookupUsername(d, editorId);

        d.begin();
        var row = d.one("SELECT * FROM news_submissions WHERE id = ? FOR UPDATE", id);
        if (row == null) throw new ApiError(404, "稿件不存在");

        long authorId = ((Number) row.get("author_id")).longValue();
        String currentStatus = str(row, "status");
        int currentVersion = ((Number) row.get("version")).intValue();
        Object articleIdObj = row.get("article_id");
        Long articleId = articleIdObj instanceof Number n ? n.longValue() : null;

        // 严禁自审：提交作者本人不可审批或退回自己提交的稿件
        if (("approve".equals(action) || "reject".equals(action)) && authorId == editorId) {
            throw new ApiError(403, "严禁审核本人提交的稿件");
        }

        if (currentVersion != expectedVersion) {
            throw new ApiError(409, "稿件已被其他操作更新，请刷新后重试");
        }

        int nextVersion = currentVersion + 1;

        if ("approve".equals(action)) {
            if (!"PENDING".equals(currentStatus)) {
                throw new ApiError(409, "仅待审核稿件可执行审批发布");
            }
            String safeHtml = renderSafeHtml(row.get("content") == null ? "" : String.valueOf(row.get("content")));
            check(!safeHtml.isEmpty(), "稿件正文为空，无法发布");

            long publishedArticleId;
            if (articleId == null || articleId <= 0) {
                publishedArticleId = d.insert(
                    "INSERT INTO news_articles (channel, title, summary, content, cover_image, author, source_name, tags, read_minutes, view_count, like_count, is_featured, published_at, withdrawn) " +
                    "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 0, NOW(), 0)",
                    str(row, "channel"),
                    str(row, "title"),
                    str(row, "summary"),
                    safeHtml,
                    str(row, "cover_image"),
                    str(row, "author_name"),
                    str(row, "source_name"),
                    str(row, "tags"),
                    ((Number) row.get("read_minutes")).intValue()
                );
            } else {
                publishedArticleId = articleId;
                d.update(
                    "UPDATE news_articles SET channel=?, title=?, summary=?, content=?, cover_image=?, tags=?, read_minutes=?, withdrawn=0, published_at=NOW() WHERE id=?",
                    str(row, "channel"),
                    str(row, "title"),
                    str(row, "summary"),
                    safeHtml,
                    str(row, "cover_image"),
                    str(row, "tags"),
                    ((Number) row.get("read_minutes")).intValue(),
                    publishedArticleId
                );
            }

            int updated = d.update(
                "UPDATE news_submissions SET status='PUBLISHED', version=?, review_note=?, reviewer_id=?, reviewer_name=?, article_id=?, reviewed_at=NOW() " +
                "WHERE id=? AND version=? AND status='PENDING' AND author_id<>?",
                nextVersion, reason, editorId, editorName, publishedArticleId, id, currentVersion, editorId
            );
            if (updated != 1) {
                throw new ApiError(409, "稿件状态已变化，请刷新后重试");
            }
            d.insert(
                "INSERT INTO news_editorial_logs (submission_id, article_id, actor_id, actor_role, action, version, note) VALUES (?, ?, ?, ?, 'APPROVE', ?, ?)",
                id, publishedArticleId, editorId, role, nextVersion, reason.isEmpty() ? "审核通过并公开发布" : reason
            );
            articleId = publishedArticleId;
        } else if ("reject".equals(action)) {
            if (!"PENDING".equals(currentStatus)) {
                throw new ApiError(409, "仅待审核稿件可执行退回修改");
            }
            check(reason.length() >= 2, "退回稿件请填写具体修改理由");
            int updated = d.update(
                "UPDATE news_submissions SET status='REJECTED', version=?, review_note=?, reviewer_id=?, reviewer_name=?, reviewed_at=NOW() " +
                "WHERE id=? AND version=? AND status='PENDING' AND author_id<>?",
                nextVersion, reason, editorId, editorName, id, currentVersion, editorId
            );
            if (updated != 1) {
                throw new ApiError(409, "稿件状态已变化，请刷新后重试");
            }
            d.insert(
                "INSERT INTO news_editorial_logs (submission_id, article_id, actor_id, actor_role, action, version, note) VALUES (?, ?, ?, ?, 'REJECT', ?, ?)",
                id, articleId, editorId, role, nextVersion, reason
            );
        } else if ("withdraw".equals(action)) {
            if (!"PUBLISHED".equals(currentStatus) || articleId == null || articleId <= 0) {
                throw new ApiError(409, "仅已发布稿件可执行撤稿");
            }
            d.update("UPDATE news_articles SET withdrawn=1 WHERE id=?", articleId);
            int updated = d.update(
                "UPDATE news_submissions SET status='WITHDRAWN', version=?, review_note=?, reviewer_id=?, reviewer_name=?, reviewed_at=NOW() " +
                "WHERE id=? AND version=? AND status='PUBLISHED'",
                nextVersion, reason.isEmpty() ? "编辑部已撤回该稿件" : reason, editorId, editorName, id, currentVersion
            );
            if (updated != 1) {
                throw new ApiError(409, "稿件状态已变化，请刷新后重试");
            }
            d.insert(
                "INSERT INTO news_editorial_logs (submission_id, article_id, actor_id, actor_role, action, version, note) VALUES (?, ?, ?, ?, 'WITHDRAW', ?, ?)",
                id, articleId, editorId, role, nextVersion, reason.isEmpty() ? "编辑部撤回稿件" : reason
            );
        } else {
            // restore
            if (!"WITHDRAWN".equals(currentStatus) || articleId == null || articleId <= 0) {
                throw new ApiError(409, "仅已撤回稿件可执行恢复发布");
            }
            d.update("UPDATE news_articles SET withdrawn=0 WHERE id=?", articleId);
            int updated = d.update(
                "UPDATE news_submissions SET status='PUBLISHED', version=?, review_note=?, reviewer_id=?, reviewer_name=?, reviewed_at=NOW() " +
                "WHERE id=? AND version=? AND status='WITHDRAWN'",
                nextVersion, reason.isEmpty() ? "编辑部已恢复发布" : reason, editorId, editorName, id, currentVersion
            );
            if (updated != 1) {
                throw new ApiError(409, "稿件状态已变化，请刷新后重试");
            }
            d.insert(
                "INSERT INTO news_editorial_logs (submission_id, article_id, actor_id, actor_role, action, version, note) VALUES (?, ?, ?, ?, 'RESTORE', ?, ?)",
                id, articleId, editorId, role, nextVersion, reason.isEmpty() ? "恢复公开发布" : reason
            );
        }

        var latest = d.one("SELECT * FROM news_submissions WHERE id = ?", id);
        d.commit();
        Map<String, Object> result = toView(latest);
        result.put("logs", listLogs(d, id));
        return obj("item", result, "articleId", articleId);
    }

    public static void syncLegacyWithdraw(Dao d, long articleId, boolean withdrawn, long editorId, String role) throws SQLException {
            var row = d.one("SELECT id, author_id, status, version FROM news_submissions WHERE article_id = ? FOR UPDATE", articleId);
            if(row!=null && ((Number)row.get("author_id")).longValue()==editorId)
                throw new ApiError(403,"不能处理本人稿件");
            if (row == null) return;
            long subId = ((Number) row.get("id")).longValue();
            int nextVersion = ((Number) row.get("version")).intValue() + 1;
            String nextStatus = withdrawn ? "WITHDRAWN" : "PUBLISHED";
            String note = withdrawn ? "通过稿件管理撤回" : "通过稿件管理恢复发布";
            d.update(
                "UPDATE news_submissions SET status=?, version=?, review_note=?, reviewer_id=?, reviewer_name=?, reviewed_at=NOW() WHERE id=?",
                nextStatus, nextVersion, note, editorId, lookupUsername(d,editorId), subId
            );
            d.insert(
                "INSERT INTO news_editorial_logs (submission_id, article_id, actor_id, actor_role, action, version, note) VALUES (?, ?, ?, ?, ?, ?, ?)",
                subId, articleId, editorId, role, withdrawn ? "WITHDRAW" : "RESTORE", nextVersion, note
            );
    }
}
