package news.model;

import news.util.Maps;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.LinkedHashMap;
import java.util.Map;

public class Article {
    public long id;
    public String channel;
    public String title;
    public String summary;
    public String content;
    public String coverImage;
    public String author;
    public String sourceName;
    public String tags;
    public int readMinutes;
    public int viewCount;
    public int likeCount;
    public boolean featured;
    public String publishedAt;

    public static Article fromRow(ResultSet rs) throws SQLException {
        Article a = new Article();
        a.id = rs.getLong("id");
        a.channel = rs.getString("channel");
        a.title = rs.getString("title");
        a.summary = rs.getString("summary");
        a.content = rs.getString("content");
        a.coverImage = rs.getString("cover_image");
        a.author = rs.getString("author");
        a.sourceName = rs.getString("source_name");
        a.tags = rs.getString("tags");
        a.readMinutes = rs.getInt("read_minutes");
        a.viewCount = rs.getInt("view_count");
        a.likeCount = rs.getInt("like_count");
        a.featured = rs.getInt("is_featured") == 1;
        a.publishedAt = rs.getString("published_at");
        return a;
    }

    public Map<String, Object> toMap(boolean includeContent) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("id", id);
        m.put("channel", channel);
        m.put("title", title);
        m.put("summary", summary);
        if (includeContent) {
            m.put("content", content);
        }
        m.put("coverImage", coverImage);
        m.put("author", author);
        m.put("sourceName", sourceName);
        m.put("tags", tags);
        m.put("tagList", Maps.splitTags(tags));
        m.put("readMinutes", readMinutes);
        m.put("viewCount", viewCount);
        m.put("likeCount", likeCount);
        m.put("featured", featured);
        m.put("publishedAt", publishedAt);
        return m;
    }
}
