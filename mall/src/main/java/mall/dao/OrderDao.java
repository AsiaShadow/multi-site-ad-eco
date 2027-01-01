package mall.dao;

import java.sql.*;
import java.util.*;
import static eco.Util.*;

/** Transactional receipt, one attributed product per request. No payment or personal data goes to the hub. */
public final class OrderDao {
    public static String record(Connection conn,long uid,CartDao.Checkout checkout,boolean share)throws Exception{
        var totals=checkout.totals();
        String receipt=token().substring(0,16);
        try(var order=conn.prepareStatement("INSERT INTO demo_orders(receipt,uid,cents,products,shared) VALUES(?,?,?,?,?)")){
            order.setString(1,receipt);
            order.setLong(2,uid);
            order.setLong(3,totals.values().stream().mapToLong(Long::longValue).sum());
            order.setInt(4,totals.size());
            order.setBoolean(5,share);
            order.executeUpdate();
        }
        try(var insert=conn.prepareStatement("INSERT INTO demo_order_lines(receipt,line_no,product_id,title,spec_label,quantity,price_cents) VALUES(?,?,?,?,?,?,?)")){
            int index=0;
            for(var line:checkout.lines()){
                insert.setString(1,receipt);
                insert.setInt(2,++index);
                insert.setLong(3,line.product());
                insert.setString(4,line.title());
                insert.setString(5,line.spec());
                insert.setInt(6,line.quantity());
                insert.setLong(7,line.price());
                insert.addBatch();
            }
            insert.executeBatch();
        }
        if(!share)return receipt;
        String proof=eco.PrivacyQueue.receipt(conn,uid);
        if(proof.isEmpty())return receipt;
        try(var recent=conn.prepareStatement("""
            SELECT verified_request FROM ad_click_visits WHERE user_id=? AND product_id=?
            AND verified_request IS NOT NULL AND created_at>=NOW()-INTERVAL 7 DAY
            ORDER BY created_at DESC,id DESC LIMIT 1 FOR UPDATE
            """);
            var reserve=conn.prepareStatement("INSERT IGNORE INTO order_visits(request_id,receipt) VALUES(?,?)");
            var queue=conn.prepareStatement("INSERT INTO outbox(message) VALUES(?)")){
            for(var line:totals.entrySet()){
                recent.setLong(1,uid);
                recent.setLong(2,line.getKey());
                try(var rs=recent.executeQuery()){
                    if(!rs.next())continue;
                    long request=rs.getLong(1);
                    reserve.setLong(1,request);
                    reserve.setString(2,receipt);
                    if(reserve.executeUpdate()!=1)continue;
                    var message=obj("route","checkouts","order",token(),"requestId",request,"productId",line.getKey(),"cents",line.getValue(),"measurementReceipt",proof);
                    queue.setString(1,eco.Json.M.writeValueAsString(message));
                    queue.executeUpdate();
                }
            }
        }
        return receipt;
    }
    public static List<Map<String,Object>> recent(Connection conn,long uid)throws SQLException{
        var data=new ArrayList<Map<String,Object>>();
        try(var q=conn.prepareStatement("SELECT * FROM demo_orders WHERE uid=? ORDER BY id DESC LIMIT 10")){
            q.setLong(1,uid);
            try(var rs=q.executeQuery()){
                while(rs.next())data.add(obj("receipt",rs.getString("receipt"),"created",rs.getString("created"),
                    "cents",rs.getLong("cents"),"products",rs.getInt("products"),"shared",rs.getBoolean("shared")));
            }
        }
        if(data.isEmpty())return data;
        var lines=new HashMap<String,List<Map<String,Object>>>();
        for(var row:data){
            var items=new ArrayList<Map<String,Object>>();
            lines.put(str(row,"receipt"),items);
            row.put("lines",items);
        }
        try(var q=conn.prepareStatement("""
            SELECT l.* FROM demo_order_lines l JOIN
             (SELECT receipt FROM demo_orders WHERE uid=? ORDER BY id DESC LIMIT 10) o USING(receipt)
             ORDER BY l.receipt,l.line_no
            """)){
            q.setLong(1,uid);
            try(var rs=q.executeQuery()){
                while(rs.next()){
                    var items=lines.get(rs.getString("receipt"));
                    if(items!=null)items.add(obj("product",rs.getLong("product_id"),"title",rs.getString("title"),
                        "spec",rs.getString("spec_label"),"quantity",rs.getInt("quantity"),"price",rs.getLong("price_cents")));
                }
            }
        }
        return data;
    }
}
