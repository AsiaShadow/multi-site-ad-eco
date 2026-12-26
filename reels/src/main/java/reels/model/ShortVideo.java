package reels.model;

import reels.util.Maps;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.LinkedHashMap;
import java.util.Map;

public class ShortVideo {
    public long id;
    public String category;
    public String title;
    public String description;
    public String creatorName;
    public String creatorHandle;
    public String creatorAvatar;
    public String videoUrl;
    public String posterUrl;
    public int durationSec;
    public String tags;
    public String musicTitle;
    public int viewCount;
    public int likeCount;
    public int bookmarkCount;
    public int shareCount;
    public String createdAt;

    public static ShortVideo fromRow(ResultSet rs) throws SQLException {
        ShortVideo v = new ShortVideo();
        v.id = rs.getLong("id");
        v.category = rs.getString("category");
        v.title = rs.getString("title");
        v.description = rs.getString("description");
        v.creatorName = rs.getString("creator_name");
        v.creatorHandle = rs.getString("creator_handle");
        v.creatorAvatar = rs.getString("creator_avatar");
        v.videoUrl = rs.getString("video_url");
        v.posterUrl = rs.getString("poster_url");
        v.durationSec = rs.getInt("duration_sec");
        v.tags = rs.getString("tags");
        v.musicTitle = rs.getString("music_title");
        v.viewCount = rs.getInt("view_count");
        v.likeCount = rs.getInt("like_count");
        v.bookmarkCount = rs.getInt("bookmark_count");
        v.shareCount = rs.getInt("share_count");
        v.createdAt = rs.getString("created_at");
        return v;
    }

    public Map<String, Object> toMap() {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("id", id);
        m.put("category", category);
        m.put("title", title);
        m.put("description", description);
        m.put("creatorName", creatorName);
        m.put("creatorHandle", creatorHandle);
        m.put("creatorAvatar", creatorAvatar);
        m.put("videoUrl", videoUrl);
        m.put("posterUrl", posterUrl);
        m.put("durationSec", durationSec);
        m.put("tags", tags);
        m.put("tagList", Maps.splitTags(tags));
        m.put("musicTitle", musicTitle);
        m.put("viewCount", viewCount);
        m.put("likeCount", likeCount);
        m.put("bookmarkCount", bookmarkCount);
        m.put("shareCount", shareCount);
        m.put("createdAt", createdAt);
        return m;
    }
}
