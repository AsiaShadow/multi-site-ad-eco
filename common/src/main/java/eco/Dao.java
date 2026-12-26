package eco;

import java.util.*;
import java.sql.*;
import java.time.*;

public class Dao implements AutoCloseable {
    protected final Connection c;
    public Dao() throws SQLException {c=Db.open();}
    public void begin() throws SQLException {
        c.setTransactionIsolation(Connection.TRANSACTION_READ_COMMITTED);
        c.setAutoCommit(false);
    }
    public void commit() throws SQLException {c.commit();c.setAutoCommit(true);}
    public void close() throws SQLException {
        try {if(!c.getAutoCommit())c.rollback();}finally{c.close();}
    }
    private PreparedStatement stmt(String sql,Object[] args) throws SQLException {
        var s=c.prepareStatement(sql,Statement.RETURN_GENERATED_KEYS);
        for(int i=0;i<args.length;i++)s.setObject(i+1,args[i]);
        return s;
    }
    public List<Map<String,Object>> list(String sql,Object...args)throws SQLException{
        try(var s=stmt(sql,args);var r=s.executeQuery()){
            var rows=new ArrayList<Map<String,Object>>();
            var md=r.getMetaData();
            while(r.next()){
                Map<String,Object> item=new LinkedHashMap<>();
                for(int i=1;i<=md.getColumnCount();i++){
                    Object v=r.getObject(i);
                    if(v instanceof LocalDateTime||v instanceof java.util.Date||v instanceof LocalDate)
                        v=r.getString(i);
                    item.put(md.getColumnLabel(i),v);
                }
                rows.add(item);
            }
            return rows;
        }
    }
    public Map<String,Object> one(String sql,Object...args)throws SQLException{
        var rows=list(sql,args);return rows.isEmpty()?null:rows.getFirst();
    }
    public int update(String sql,Object...args)throws SQLException{
        try(var s=stmt(sql,args)){return s.executeUpdate();}
    }
    public long insert(String sql,Object...args)throws SQLException{
        try(var s=stmt(sql,args)){
            s.executeUpdate();
            try(var rs=s.getGeneratedKeys()){rs.next();return rs.getLong(1);}
        }
    }
}
