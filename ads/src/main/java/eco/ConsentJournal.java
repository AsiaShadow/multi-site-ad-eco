package eco;

import java.util.*;
import static eco.Util.*;
import static eco.ApiError.*;

/** A receipt identifies one purpose and counterpart, not a person. */
final class ConsentJournal {
    static final String NOTICE="V4.0-01";
    static String record(Dao d,String site,String to,String purpose,long object,
                         String action,Object expires,Long through)throws Exception{
        String id=token();
        d.update("""
            INSERT INTO privacy_journal(receipt_hash,site,recipient,purpose,object_id,action,expires,through_ms)
            VALUES(?,?,?,?,?,?,?,?)
            """,digest(id),site,to,purpose,object,action,expires,through);
        return id;
    }
    static void grant(Dao d,long id)throws Exception{
        var g=d.one("SELECT source_site,target,expires FROM pair_grants WHERE id=?",id);
        record(d,str(g,"source_site"),str(g,"target"),"ACCOUNT",id,"grant",g.get("expires"),null);
    }
    static void visit(Dao d,String site,long id,String action)throws Exception{
        var list=d.list("""
            SELECT IFNULL(s.target,a.site) peer,a.expires FROM ad_consents a
            LEFT JOIN consent_scope s ON s.consent=a.id WHERE a.id=?
            """,id);
        for(var r:list)record(d,site,str(r,"peer"),"BROWSER",id,action,r.get("expires"),null);
    }
    // The same site may retry after losing the success response. Do not revoke a newer grant.
    static boolean repeated(Dao d,String site,String ref,Map<String,Object> m,long until)throws Exception{
        if(!m.containsKey("operationId"))return false;
        String op=field(m,"operationId",64);
        check(op.matches("[a-f0-9]{64}"),"无效撤回编号");
        return d.update("""
            INSERT IGNORE INTO privacy_journal(receipt_hash,site,recipient,purpose,object_id,action,through_ms)
            VALUES(?,?,'ads','CONTROL',?,?,?)
            """,digest(site+"|"+ref+"|"+op+"|"+str(m,"id")+"|"+str(m,"action")),site,
            m.containsKey("id")?num(m,"id"):0,str(m,"action"),until)!=1;
    }
}

