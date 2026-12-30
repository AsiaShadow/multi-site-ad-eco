package eco;

import java.util.*;
import java.sql.*;
import static eco.Util.*;
import static eco.ApiError.*;

/** All queries are scoped to the current site's own connection and authenticated user. */
public final class Activity {
    private static String source(){
        return switch(Db.site){
            case "mall" -> "SELECT id,title,cover_image image,category,price_cents,status='ON_SALE' available FROM products";
            case "news" -> "SELECT id,title,cover_image image,channel category,1 available FROM news_articles WHERE published_at<=NOW() AND withdrawn=0";
            case "reels" -> "SELECT v.id,v.title,v.poster_url image,v.category,IF(s.status IS NULL OR s.status='PUBLIC',1,0) available FROM short_videos v LEFT JOIN submissions s ON s.video=v.id";
            default -> throw new ApiError(404,"本站没有足迹");
        };
    }
    static Map<String,Object> prefs(Dao d,long uid)throws SQLException {
        d.update("INSERT IGNORE INTO local_preferences(uid,ref_id) VALUES(?,?)",uid,token());
        return d.one("SELECT * FROM local_preferences WHERE uid=?",uid);
    }
    static String interest(Dao d,long uid)throws SQLException {
        var row=d.one("SELECT x.category,COUNT(*) hits FROM local_history h JOIN ("+source()+") x ON x.id=h.item AND x.available=1 WHERE h.uid=? AND h.visited>NOW()-INTERVAL 14 DAY GROUP BY x.category ORDER BY hits DESC,MAX(visited) DESC LIMIT 1",uid);
        return row==null?"":str(row,"category");
    }
    static Map<String,Object> history(Dao d,long uid,boolean get,Map<String,Object> m)throws Exception {
        d.begin();
        var p=prefs(d,uid);
        if(get){
            String extra=Db.site.equals("mall")
                ?",x.price_cents/100 AS price,h.price_cents/100 AS lastPrice,h.visits":"";
            var list=d.list("""
                SELECT h.item id,x.title,x.category,x.image,COALESCE(x.available,0) available,h.position_sec AS position,
                DATE_FORMAT(h.visited,'%Y-%m-%d %H:%i:%s') visitedAt {extra}
                FROM local_history h LEFT JOIN (
                """.replace("{extra}",extra)+source()+") x ON x.id=h.item WHERE h.uid=? AND h.visited>NOW()-INTERVAL 90 DAY ORDER BY h.visited DESC,h.item DESC LIMIT 300",uid);
            for(var row:list){
                boolean ok="1".equals(str(row,"available"))||Boolean.TRUE.equals(row.get("available"));
                row.put("available",ok);
                if(!ok){row.put("image","");row.put("title","内容已下架");}
            }
            d.commit();
            return obj("items",list,"paused",num(p,"paused")==1,"personalized",num(p,"personalized")==1);
        }
        String action=str(m,"action");
        int value=Boolean.TRUE.equals(m.get("value"))?1:0;
        switch(action){
            case "pause" -> d.update("UPDATE local_preferences SET paused=? WHERE uid=?",value,uid);
            case "personalize" -> d.update("UPDATE local_preferences SET personalized=? WHERE uid=?",value,uid);
            case "deleteMany" -> {
                permit(Db.site.equals("mall"));
                if(!(m.get("ids") instanceof List<?> ids)||ids.isEmpty()||ids.size()>300)
                    throw new ApiError(400,"请选择 1 至 300 件商品");
                Set<Long> unique=new LinkedHashSet<>();
                for(Object id:ids){
                    check(id instanceof Number&&id.toString().matches("[1-9][0-9]{0,17}"),"商品编号无效");
                    unique.add(((Number)id).longValue());
                }
                String marks=String.join(",",Collections.nCopies(unique.size(),"?"));
                try(var delete=d.c.prepareStatement("DELETE FROM local_history WHERE uid=? AND item IN ("+marks+")")){
                    delete.setLong(1,uid);
                    int i=2;
                    for(long id:unique)delete.setLong(i++,id);
                    delete.executeUpdate();
                }
            }
            case "delete","clear" -> {
                long id=action.equals("clear")?0:num(m,"id");
                check(id>0||action.equals("clear"),"无效内容");
                d.update("DELETE FROM local_history WHERE uid=? AND (?=0 OR item=?)",uid,id,id);
                if(Db.site.equals("reels"))d.update("DELETE FROM video_progress WHERE user_id=? AND (?=0 OR video_id=?)",uid,id,id);
            }
            case "visit" -> {
                permit(!Db.site.equals("reels"));
                long item=num(m,"id");
                check(d.one("SELECT 1 FROM ("+source()+") t WHERE t.id=? AND t.available=1",item)!=null,"内容不可用");
                if(num(p,"paused")==0){
                    if(Db.site.equals("mall")){
                        d.update("""
                            INSERT INTO local_history(uid,item,day_seen,position_sec,visited,price_cents,visits)
                            SELECT ?,id,CURDATE(),0,NOW(3),price_cents,1 FROM products WHERE id=? AND status='ON_SALE'
                            ON DUPLICATE KEY UPDATE visited=NOW(3),price_cents=VALUES(price_cents),visits=local_history.visits+1
                            """,uid,item);
                    }else record(d.c,uid,item,m.containsKey("position")?(int)Math.clamp(num(m,"position"),0,100):0);
                }
            }
            default -> throw new ApiError(400,"未知操作");
        }
        // Enqueue in the same transaction as the history deletion. A crash cannot lose the revocation.
        var result=obj("ok",true);
        if(Db.site.equals("mall")&&Set.of("delete","deleteMany","clear").contains(action)){
            Object items=action.equals("deleteMany")?m.get("ids"):List.of(action.equals("clear")?0L:num(m,"id"));
            var msg=obj("route","erase","subject",p.get("ref_id"),"items",items,"through",System.currentTimeMillis());
            result.put("outboxId",d.insert("INSERT INTO outbox(message) VALUES(?)",Json.M.writeValueAsString(msg)));
            result.put("erase",msg);
        }
        d.commit();return result;
    }
    public static void record(Connection c,long uid,long item,int position)throws SQLException {
        try(var s=c.prepareStatement("""
            INSERT INTO local_history(uid,item,day_seen,position_sec,visited) VALUES(?,?,CURDATE(),?,NOW(3))
            ON DUPLICATE KEY UPDATE position_sec=?,visited=NOW(3)
            """)){
            s.setLong(1,uid);s.setLong(2,item);s.setInt(3,position);s.setInt(4,position);s.executeUpdate();
        }
    }
}
