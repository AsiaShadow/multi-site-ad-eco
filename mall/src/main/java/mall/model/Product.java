package mall.model;

import mall.util.Maps;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.LinkedHashMap;
import java.util.Map;

public class Product {
    public long id;
    public long merchantId;
    public String title;
    public String subtitle;
    public String category;
    public String tags;
    public long priceCents;
    public long originalPriceCents;
    public int stock;
    public int salesCount;
    public double rating;
    public String status;
    public String offShelfReason;
    public String coverImage;
    public String galleryJson;
    public String specsJson;
    public String description;
    public String createdAt;
    public String updatedAt;

    public static Product fromRow(ResultSet rs) throws SQLException {
        Product p = new Product();
        p.id = rs.getLong("id");
        p.merchantId = rs.getLong("merchant_id");
        p.title = rs.getString("title");
        p.subtitle = rs.getString("subtitle");
        p.category = rs.getString("category");
        p.tags = rs.getString("tags");
        p.priceCents = rs.getLong("price_cents");
        p.originalPriceCents = rs.getLong("original_price_cents");
        p.stock = rs.getInt("stock");
        p.salesCount = rs.getInt("sales_count");
        p.rating = rs.getDouble("rating");
        p.status = rs.getString("status");
        p.offShelfReason = rs.getString("off_shelf_reason");
        p.coverImage = rs.getString("cover_image");
        p.galleryJson = rs.getString("gallery_json");
        p.specsJson = rs.getString("specs_json");
        p.description = rs.getString("description");
        p.createdAt = rs.getString("created_at");
        p.updatedAt = rs.getString("updated_at");
        return p;
    }

    public Map<String, Object> toMap() {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("id", id);
        m.put("merchantId", merchantId);
        m.put("title", title);
        m.put("subtitle", subtitle);
        m.put("category", category);
        m.put("tags", tags);
        m.put("tagList", Maps.splitTags(tags));
        m.put("priceCents", priceCents);
        m.put("price", priceCents / 100.0);
        m.put("originalPriceCents", originalPriceCents);
        m.put("originalPrice", originalPriceCents / 100.0);
        m.put("stock", stock);
        m.put("salesCount", salesCount);
        m.put("rating", rating);
        m.put("status", status);
        m.put("offShelfReason", offShelfReason);
        m.put("coverImage", coverImage);
        m.put("galleryJson", galleryJson);
        m.put("specsJson", specsJson);
        m.put("description", description);
        m.put("landingUrl", "/mall/#/product/" + id);
        m.put("createdAt", createdAt);
        m.put("updatedAt", updatedAt);
        return m;
    }
}
