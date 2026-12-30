package reels.dao;

import java.sql.*;
import java.util.*;

/** Inbox receipts are explicit actions, independent of playback history or advertising. */
public final class UpdateDao {
    private static final String VISIBLE = """
        FROM subscriptions f JOIN short_videos v ON v.creator_handle=f.handle
        LEFT JOIN submissions s ON s.video=v.id
        WHERE f.uid=? AND (s.video IS NULL OR s.status='PUBLIC')
          AND NOT EXISTS (SELECT 1 FROM hidden_videos h WHERE h.uid=f.uid AND h.video=v.id)
        """;
    public static List<Long> unread(Connection c,long uid)throws SQLException {
        try(var p=c.prepareStatement("SELECT v.id "+VISIBLE+"""
            AND NOT EXISTS (SELECT 1 FROM subscription_reads r WHERE r.uid=f.uid
                            AND r.video=v.id AND r.version=COALESCE(s.version,0))
            ORDER BY COALESCE(s.updated,v.created_at) DESC,v.id DESC
            """)){
            p.setLong(1,uid);
            var out=new ArrayList<Long>();
            try(var rs=p.executeQuery()){while(rs.next())out.add(rs.getLong(1));}
            return out;
        }
    }
    public static void mark(Connection c,long uid,List<?> ids)throws SQLException {
        String sql="INSERT IGNORE INTO subscription_reads(uid,video,version) SELECT f.uid,v.id,COALESCE(s.version,0) "
             +VISIBLE+" AND v.id IN ("+String.join(",",Collections.nCopies(ids.size(),"?"))+")";
        try(var p=c.prepareStatement(sql)){
            p.setLong(1,uid);
            for(int i=0;i<ids.size();i++)p.setLong(i+2,((Number)ids.get(i)).longValue());
            p.executeUpdate();
        }
    }
}
