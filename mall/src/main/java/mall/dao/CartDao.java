package mall.dao;

import java.sql.*;
import java.util.*;

public class CartDao {

    // Price and availability always come from this product, never from the posted total.
    public record Variant(String label,long price,int stock){}
    private Variant variant(String json,String label,long price,int stock)throws SQLException{
        try{
            var group=eco.Json.M.readTree(json==null?"[]":json).path(0);
            if(!group.path("options").isArray())return new Variant(label,price,stock);
            for(int i=0;i<group.path("values").size();i++){
                String canonical=group.path("name").asText()+":"+group.path("values").get(i).asText();
                if(!canonical.equals(label)&&!(i==0&&Set.of("标准款","默认规格","标准规格").contains(label)))continue;
                var option=group.path("options").path(i);
                return new Variant(canonical,price+100L*option.path("extra").asInt(),Math.min(stock,option.path("stock").asInt()));
            }
            return new Variant(label,price,0);
        }catch(java.io.IOException ex){throw new SQLException("商品规格数据无效",ex);}
    }
    public void validateStock(Connection c,long uid,long productId)throws SQLException{
        for(var row:listByUser(c,uid))if(((Number)row.get("productId")).longValue()==productId&&((Number)row.get("quantity")).intValue()>((Number)row.get("stock")).intValue())
            throw new IllegalArgumentException("已选规格数量超过库存，请先调整购物袋");
    }
    public List<Map<String, Object>> listByUser(Connection conn, long userId) throws SQLException {
        String sql = """
            SELECT c.id AS cart_id, c.product_id, c.spec_label, c.quantity, c.created_at,
                   p.title, p.subtitle, p.category, p.price_cents, p.specs_json, p.cover_image, p.status, p.stock
            FROM cart_items c
            JOIN products p ON p.id = c.product_id
            WHERE c.user_id = ?
            ORDER BY c.created_at DESC
            """;
        List<Map<String, Object>> items = new ArrayList<>();
        try (PreparedStatement ps = conn.prepareStatement(sql)) {
            ps.setLong(1, userId);
            try (ResultSet rs = ps.executeQuery()) {
                while (rs.next()) {
                    var selected=variant(rs.getString("specs_json"),rs.getString("spec_label"),rs.getLong("price_cents"),rs.getInt("stock"));
                    long priceCents = selected.price();
                    int qty = rs.getInt("quantity");
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("id", rs.getLong("cart_id"));
                    m.put("productId", rs.getLong("product_id"));
                    m.put("specLabel", rs.getString("spec_label"));
                    m.put("quantity", qty);
                    m.put("title", rs.getString("title"));
                    m.put("subtitle", rs.getString("subtitle"));
                    m.put("category", rs.getString("category"));
                    m.put("priceCents", priceCents);
                    m.put("price", priceCents / 100.0);
                    m.put("subtotalCents", priceCents * qty);
                    m.put("coverImage", rs.getString("cover_image"));
                    m.put("status", rs.getString("status"));
                    m.put("stock", selected.stock());
                    items.add(m);
                }
            }
        }
        return items;
    }

    /** Confirm the exact reviewed lines. The caller owns the transaction. No payment is taken. */
    public record Line(long product,String title,String spec,int quantity,long price){}
    public record Checkout(Map<Long,Long> totals,List<Line> lines){}
    public Checkout simulateCheckout(Connection conn,long uid,Object items)throws SQLException{
        if(!(items instanceof List<?> rows)||rows.isEmpty()||rows.size()>200)
            throw new IllegalArgumentException("请选择 1 至 200 条购物袋商品");
        var lines=new ArrayList<Line>();
        var totals=new TreeMap<Long,Long>();
        var expected=new TreeMap<Long,Map<?,?>>();
        for(Object raw:rows){
            if(!(raw instanceof Map<?,?> row)||!(row.get("id") instanceof Number key)||
               expected.put(key.longValue(),row)!=null)throw new IllegalArgumentException("购物袋选择无效");
        }
        try(var p=conn.prepareStatement("""
                SELECT c.spec_label,c.quantity,p.specs_json,p.price_cents,p.stock,p.status,p.id,p.title
                FROM cart_items c JOIN products p ON c.product_id=p.id
                WHERE c.user_id=? AND c.id=? FOR UPDATE
                """)){
            for(var entry:expected.entrySet()){
                p.setLong(1,uid);p.setLong(2,entry.getKey());
                try(var r=p.executeQuery()){
                    if(!r.next())throw new IllegalArgumentException("购物袋已变更，请刷新");
                    var chosen=variant(r.getString(3),r.getString(1),r.getLong(4),r.getInt(5));
                    int qty=r.getInt(2);
                    var row=entry.getValue();
                    lines.add(new Line(r.getLong(7),r.getString(8),Objects.toString(chosen.label(),""),qty,chosen.price()));
                    totals.merge(r.getLong(7),chosen.price()*qty,Long::sum);
                    if(!"ON_SALE".equals(r.getString(6))||qty>chosen.stock()||
                        !String.valueOf(qty).equals(String.valueOf(row.get("quantity")))||
                        !String.valueOf(chosen.price()).equals(String.valueOf(row.get("priceCents"))))
                        throw new IllegalArgumentException("价格、库存或数量已变化，请重新核对");
                }
            }
        }
        for(long id:expected.keySet())deleteItem(conn,uid,id);
        return new Checkout(totals,lines);
    }

    public void addOrIncrement(Connection conn, long userId, long productId, String specLabel, int qty) throws SQLException {
        try(var check=conn.prepareStatement("SELECT specs_json,price_cents,stock FROM products WHERE id=? AND status='ON_SALE' FOR UPDATE")){
            check.setLong(1,productId);
            try(var r=check.executeQuery()){
                if(!r.next())throw new IllegalArgumentException("商品已下架");
                var choice=variant(r.getString(1),specLabel,r.getLong(2),r.getInt(3));
                if(choice.stock()<qty)throw new IllegalArgumentException("当前规格不可用或库存不足");
                specLabel=choice.label();
            }
        }
        String sql = """
            INSERT INTO cart_items (user_id, product_id, spec_label, quantity)
            VALUES (?, ?, ?, ?)
            ON DUPLICATE KEY UPDATE quantity = quantity + VALUES(quantity)
            """;
        try (PreparedStatement ps = conn.prepareStatement(sql)) {
            ps.setLong(1, userId);
            ps.setLong(2, productId);
            ps.setString(3, specLabel != null ? specLabel : "");
            ps.setInt(4, Math.max(1, qty));
            ps.executeUpdate();
        }
    }

    public boolean updateQuantity(Connection conn, long userId, long cartId, int qty) throws SQLException {
        if (qty <= 0) {
            return deleteItem(conn, userId, cartId);
        }
        long pid;
        try(var find=conn.prepareStatement("SELECT c.product_id FROM cart_items c JOIN products p ON c.product_id=p.id WHERE c.id=? AND c.user_id=? AND p.status='ON_SALE' FOR UPDATE")){
            find.setLong(1,cartId);find.setLong(2,userId);
            try(var rs=find.executeQuery()){
                if(!rs.next())throw new IllegalArgumentException("购物袋条目不可用");
                pid=rs.getLong(1);
            }
        }
        String sql = "UPDATE cart_items SET quantity = ? WHERE id = ? AND user_id = ?";
        try (PreparedStatement ps = conn.prepareStatement(sql)) {
            ps.setInt(1, qty);
            ps.setLong(2, cartId);
            ps.setLong(3, userId);
            boolean changed=ps.executeUpdate()>0;
            validateStock(conn,userId,pid);
            return changed;
        }
    }

    public boolean deleteItem(Connection conn, long userId, long cartId) throws SQLException {
        String sql = "DELETE FROM cart_items WHERE id = ? AND user_id = ?";
        try (PreparedStatement ps = conn.prepareStatement(sql)) {
            ps.setLong(1, cartId);
            ps.setLong(2, userId);
            return ps.executeUpdate() > 0;
        }
    }

    public void clear(Connection conn, long userId) throws SQLException {
        String sql = "DELETE FROM cart_items WHERE user_id = ?";
        try (PreparedStatement ps = conn.prepareStatement(sql)) {
            ps.setLong(1, userId);
            ps.executeUpdate();
        }
    }
}
