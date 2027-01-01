package eco;

import java.util.*;
import static eco.ApiError.*;
import static eco.Util.*;

/** Server references never go to the bridge. Scope is frozen when a visitor opts in. */
final class BrowserMatches {
    static String origin(Dao d,String site)throws Exception{
        var p=d.one("SELECT origin FROM partners WHERE site=?",site);
        return p!=null?str(p,"origin"):Db.config.getProperty("origin."+site,Db.origin);
    }
    static boolean allowed(Dao d,String origin)throws Exception{
        for(var row:d.list("SELECT m.site FROM members m WHERE "+PublisherSites.ACTIVE+" AND "+SitePolicy.SHARED))
            if(origin.equals(origin(d,str(row,"site"))))return true;
        return false;
    }
    static Object consent(Dao d,String site,Map<String,Object> data)throws Exception{
        String action=str(data,"action"),ref=digest(site+"|"+field(data,"visitor",100));
        d.begin();
        var a=d.one("SELECT id,expires,IF(closed=0 AND expires>NOW(3),1,0) valid FROM ad_consents WHERE site=? AND ref=? FOR UPDATE",site,ref);
        if(action.equals("revoke")){
            if(a!=null){
                ConsentJournal.visit(d,site,num(a,"id"),"revoke");
                d.update("UPDATE ad_consents SET closed=1 WHERE id=?",a.get("id"));
                d.update("DELETE FROM source_events WHERE consent=?",a.get("id"));
                d.update("DELETE FROM browser_tickets WHERE consent=?",a.get("id"));
                d.update("DELETE FROM consent_scope WHERE consent=?",a.get("id"));
            }
            d.commit();return obj("active",false);
        }
        Grants.requireAccess(d,site);
        var member=d.one("SELECT kind FROM members m WHERE site=? AND "+PublisherSites.ACTIVE,site);
        permit(member!=null&&d.one("SELECT 1 FROM partners WHERE site=? AND checked_at IS NULL",site)==null);
        boolean source="ADVERTISER".equals(member.get("kind"));
        String origin=origin(d,site);
        boolean secure=Db.origin.startsWith("https:")&&origin.startsWith("https:");
        var targets=new ArrayList<Map<String,Object>>();
        boolean active=a!=null&&num(a,"valid")==1;
        if(source){
            if(active)targets.addAll(d.list("SELECT s.target site,m.name,s.origin FROM consent_scope s JOIN members m ON m.site=s.target WHERE consent=? ORDER BY site",a.get("id")));
            else for(var row:d.list("SELECT m.site,m.name FROM members m WHERE m.kind='PUBLISHER' AND "+SitePolicy.SHARED+" AND "+PublisherSites.ACTIVE+" ORDER BY m.site")){
                String address=origin(d,str(row,"site"));
                if(address.startsWith("https:")){row.put("origin",address);targets.add(row);}
            }
        }
        String scope=digest(ConsentJournal.NOTICE+"|"+origin+"|"+targets);
        if(action.equals("grant")){
            check(secure&&a==null&&scope.equals(str(data,"scope"))&&(!source||!targets.isEmpty()),"接入清单已变更，请刷新确认");
            if(data.containsKey("targets")){
                if(!source||!(data.get("targets") instanceof List<?> selected)||selected.isEmpty()||selected.size()>targets.size())
                    throw new ApiError(400,"请选择接收方");
                targets.removeIf(t->!selected.contains(t.get("site")));
                check(selected.size()==targets.size(),"接收方无效或重复");
            }
            long id=d.insert("INSERT INTO ad_consents(site,ref,since,expires) VALUES(?,?,NOW(3),NOW(3)+INTERVAL 14 DAY)",site,ref);
            for(var row:targets)d.update("INSERT INTO consent_scope VALUES(?,?,?)",id,row.get("site"),row.get("origin"));
            ConsentJournal.visit(d,site,id,"grant");
            a=d.one("SELECT id,expires FROM ad_consents WHERE id=?",id);
            active=true;
        }
        if(action.equals("challenge")){
            permit(active&&secure);
            String challenge=token();
            d.update("DELETE FROM browser_tickets WHERE expires<NOW() LIMIT 100");
            d.update("DELETE FROM source_events WHERE created<NOW()-INTERVAL 14 DAY LIMIT 100");
            d.update("INSERT INTO browser_tickets(challenge,consent,purpose,origin,expires) VALUES(?,?,?,?,NOW(3)+INTERVAL 60 SECOND)",digest(challenge),a.get("id"),source?"signal":"request",origin);
            d.commit();return obj("challenge",challenge,"bridge",Db.origin+"/ads/bridge/");
        }
        check(Set.of("status","grant").contains(action),"无效操作");
        d.commit();
        return obj("active",active,"scope",scope,"targets",targets,"secure",secure,
            "expires",active?a.get("expires"):null,"notice",ConsentJournal.NOTICE);
    }
    record Match(String browser,long consent){}
    static Match consume(Dao d,String site,String purpose,Map<String,Object> m)throws Exception{
        if(str(m,"ticket").isEmpty()||str(m,"visitor").isEmpty())return null;
        var t=d.one("""
            SELECT t.browser,t.consent,t.challenge FROM browser_tickets t JOIN ad_consents a ON a.id=t.consent
            WHERE t.proof=? AND a.site=? AND a.ref=? AND t.purpose=? AND BINARY t.origin=? AND t.expires>NOW(3)
            AND a.closed=0 AND a.expires>NOW(3) FOR UPDATE
            """,digest(field(m,"ticket",64)),site,digest(site+"|"+field(m,"visitor",100)),purpose,origin(d,site));
        if(t==null)return null;
        d.update("DELETE FROM browser_tickets WHERE challenge=?",t.get("challenge"));
        return new Match(str(t,"browser"),num(t,"consent"));
    }
    static Object report(Dao d,String site,Map<String,Object> m)throws Exception{
        d.begin();
        Grants.requireAccess(d,site);
        return new SignalEvidence(d,site,m,true).browser();
    }
}
