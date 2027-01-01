package eco;

import java.util.*;
import static eco.Util.*;
import static eco.ApiError.*;

/** One explicit source-to-medium grant, never an implicit, transitive global identity. */
final class Grants {
    private final Dao db;
    private final String site;
    private final String ref;
    Grants(Dao db,String site,String ref){this.db=db;this.site=site;this.ref=ref;}

    static void requireAccess(Dao d,String site)throws Exception{SitePolicy.sharing(d,site);}
    static void disable(Dao d,String site)throws Exception{
        d.update("UPDATE partner_privacy SET enabled=0 WHERE site=?",site);
        d.update("DELETE FROM web_choices WHERE site=? OR ?='mall'",site,site);
        d.update("DELETE FROM web_auto WHERE site=? OR ?='mall'",site,site);
        d.update("DELETE FROM identity_requests WHERE target=? OR source_site=?",site,site);
        d.update("DELETE s FROM consent_scope s JOIN ad_consents a ON a.id=s.consent WHERE s.target=? OR a.site=?",site,site);
        d.update("UPDATE ad_consents SET closed=1 WHERE site=?",site);
        d.update("DELETE t FROM browser_tickets t JOIN ad_consents a ON a.id=t.consent WHERE a.site=?",site);
        d.update("DELETE FROM source_events WHERE site=?",site);
        d.update("UPDATE pair_grants SET phase='REVOKED',code_hash=NULL,target_ref=NULL WHERE (target=? OR source_site=?) AND phase<>'REVOKED'",site,site);
        d.update("DELETE b FROM behaviors b JOIN pair_grants g ON b.uid=g.id WHERE g.target=? OR g.source_site=?",site,site);
    }
    private List<Map<String,Object>> partners(boolean source)throws Exception{
        var list=db.list("""
            SELECT m.site,m.name,p.origin FROM members m LEFT JOIN partners p ON m.site=p.site
            WHERE m.kind=? AND
            """+SitePolicy.SHARED+" AND "+PublisherSites.ACTIVE+" ORDER BY m.site='mall' DESC,m.site",source?"PUBLISHER":"ADVERTISER");
        for(var row:list)if(row.get("origin")==null)row.put("origin",Db.config.getProperty("origin."+row.get("site"),Db.origin));
        return list;
    }
    private void allowedPeer(String peer,boolean source)throws Exception{
        requireAccess(db,peer);
        permit(db.one("SELECT 1 FROM members m WHERE m.site=? AND m.kind=? AND "+PublisherSites.ACTIVE+" FOR SHARE",peer,source?"PUBLISHER":"ADVERTISER")!=null);
    }

    Object change(Map<String,Object> data)throws Exception{
        permit(ref.matches("[a-f0-9]{64}"));
        boolean source=db.one("SELECT 1 FROM members WHERE site=? AND kind='ADVERTISER'",site)!=null;
        String action=str(data,"action"),code="";
        db.begin();
        if(Set.of("measure","unmeasure").contains(action))return EffectConsent.account(db,site,ref,source,action);
        long through=data.containsKey("through")?num(data,"through"):System.currentTimeMillis();
        check(through>0&&through<=System.currentTimeMillis()+2000,"无效清除时间");
        if(!Set.of("revoke","clear","revokeAll").contains(action))requireAccess(db,site);
        else if(ConsentJournal.repeated(db,site,ref,data,through))action="status";
        switch(action){
            case "start" -> {
                permit(!source);
                String from=data.containsKey("source")?field(data,"source",12):"mall";
                allowedPeer(from,false);
                db.update("DELETE FROM identity_requests WHERE expires<=NOW() OR (target=? AND target_ref=?)",site,ref);
                String ticket=token();
                db.update("INSERT INTO identity_requests(ticket,target,target_ref,expires,source_site) VALUES(?,?,?,NOW(3)+INTERVAL 2 MINUTE,?)",digest(ticket),site,ref,from);
                db.commit();
                return obj("ticket",ticket);
            }
            case "connect" -> {
                permit(source);
                String target=field(data,"target",12),key=digest(field(data,"ticket",64));
                requireAccess(db,target);
                var pending=db.one("SELECT target_ref FROM identity_requests WHERE ticket=? AND target=? AND source_site=? AND expires>NOW(3) FOR UPDATE",key,target,site);
                permit(pending!=null);
                // Serialize both the manual and code-free paths for this destination.
                permit(db.one("SELECT 1 FROM members m WHERE m.site=? AND m.kind='PUBLISHER' AND "+PublisherSites.ACTIVE+" FOR UPDATE",target)!=null);
                check(db.one("SELECT id FROM pair_grants WHERE target=? AND (target_ref=? OR (source_site=? AND source_ref=?)) AND phase='ACTIVE' AND expires>NOW() FOR UPDATE",target,pending.get("target_ref"),site,ref)==null,"请先撤销已有授权");
                long grant=db.insert("INSERT INTO pair_grants(source_site,source_ref,target,target_ref,phase,expires) VALUES(?,?,?,?,'ACTIVE',NOW(3)+INTERVAL 30 DAY)",site,ref,target,pending.get("target_ref"));
                ConsentJournal.grant(db,grant);
                db.update("DELETE FROM identity_requests WHERE ticket=?",key);
            }
            case "issue" -> {
                String target=str(data,"target");
                permit(source);
                allowedPeer(target,true);
                db.update("UPDATE pair_grants SET phase='REVOKED',code_hash=NULL WHERE source_site=? AND source_ref=? AND target=? AND phase IN ('WAIT','CLAIMED')",site,ref,target);
                code=token().substring(0,12).toUpperCase(Locale.ROOT);
                db.update("INSERT INTO pair_grants(source_site,source_ref,target,code_hash,phase,expires) VALUES(?,?,?,?,'WAIT',NOW()+INTERVAL 5 MINUTE)",site,ref,target,digest(code));
            }
            case "claim" -> {
                permit(!source);
                String raw=field(data,"code",12).toUpperCase(Locale.ROOT);
                permit(db.update("UPDATE pair_grants SET target_ref=?,code_hash=NULL,phase='CLAIMED' WHERE target=? AND code_hash=? AND phase='WAIT' AND expires>NOW()",ref,site,digest(raw))==1);
            }
            case "confirm" -> {
                permit(source);
                long id=num(data,"id");
                var row=db.one("SELECT target,target_ref FROM pair_grants WHERE id=? AND source_site=? AND source_ref=? AND phase='CLAIMED' AND expires>NOW() FOR UPDATE",id,site,ref);
                permit(row!=null);
                requireAccess(db,str(row,"target"));
                permit(db.one("SELECT 1 FROM members m WHERE m.site=? AND "+PublisherSites.ACTIVE+" FOR UPDATE",row.get("target"))!=null);
                var existing=db.one("SELECT id FROM pair_grants WHERE target=? AND (target_ref=? OR (source_site=? AND source_ref=?)) AND phase='ACTIVE' AND expires>NOW() FOR UPDATE",row.get("target"),row.get("target_ref"),site,ref);
                check(existing==null,"请先解除原关联");
                db.update("UPDATE pair_grants SET phase='ACTIVE',expires=NOW(3)+INTERVAL 30 DAY WHERE id=?",id);
                ConsentJournal.grant(db,id);
            }
            case "clear" -> {
                long id=num(data,"id");
                permit(db.one("SELECT id FROM pair_grants WHERE id=? AND ((source_site=? AND source_ref=?) OR (target=? AND target_ref=?)) AND phase='ACTIVE' AND expires>NOW() FOR UPDATE",id,site,ref,site,ref)!=null);
                long now=through;
                db.update("INSERT INTO signal_cutoffs VALUES(?,-1,?) ON DUPLICATE KEY UPDATE through_ms=GREATEST(through_ms,?)",id,now,now);
                db.update("DELETE FROM behaviors WHERE uid=? AND occurred_ms<=?",id,through);
                ConsentJournal.record(db,site,"ads","ACCOUNT",id,action,null,through);
            }
            case "revokeAll" -> {
                // Scope is derived from the authenticated site's reference, never from a client list.
                db.update("DELETE FROM identity_requests WHERE target=? AND target_ref=?",site,ref);
                var owned=db.list("""
                    SELECT id FROM pair_grants WHERE ((source_site=? AND source_ref=?) OR (target=? AND target_ref=?))
                    AND phase<>'REVOKED' AND (phase<>'ACTIVE' OR expires-INTERVAL 30 DAY<=FROM_UNIXTIME((?+2000)/1000.0))
                    ORDER BY id FOR UPDATE
                    """,site,ref,site,ref,through);
                for(var grant:owned){
                    db.update("UPDATE pair_grants SET phase='REVOKED',code_hash=NULL,target_ref=NULL WHERE id=?",grant.get("id"));
                    db.update("DELETE FROM behaviors WHERE uid=?",grant.get("id"));
                    ConsentJournal.record(db,site,"ads","ACCOUNT",num(grant,"id"),action,null,through);
                }
            }
            case "revoke" -> {
                long id=num(data,"id");
                permit(db.update("""
                    UPDATE pair_grants SET phase='REVOKED',code_hash=NULL,target_ref=NULL
                    WHERE id=? AND ((source_site=? AND source_ref=?) OR (target=? AND target_ref=?)) AND phase<>'REVOKED'
                    """,id,site,ref,site,ref)==1);
                db.update("DELETE FROM behaviors WHERE uid=?",id);
                ConsentJournal.record(db,site,"ads","ACCOUNT",id,action,null,through);
                db.update("DELETE FROM identity_requests WHERE target=? AND target_ref=?",site,ref);
            }
            case "status" -> {}
            default -> throw new ApiError(400,"未知授权操作");
        }
        var rows=db.list("""
            SELECT id,source_site sourceSite,target,phase,expires,TIMESTAMPDIFF(SECOND,NOW(),expires) remainingSeconds,
            (SELECT j.notice FROM privacy_journal j WHERE j.purpose='ACCOUNT' AND j.object_id=pair_grants.id AND j.action='grant' LIMIT 1) notice,
            (SELECT j.created FROM privacy_journal j WHERE j.purpose='ACCOUNT' AND j.object_id=pair_grants.id AND j.action='grant' LIMIT 1) grantedAt
            FROM pair_grants
            WHERE ((source_site=? AND source_ref=?) OR (target=? AND target_ref=?))
            AND phase<>'REVOKED' AND expires>NOW() ORDER BY id DESC
            """,site,ref,site,ref);
        var options=partners(source);
        Map<String,Object> peers=new LinkedHashMap<>();
        for(var row:options)peers.put(str(row,"site"),row.get("origin"));
        db.commit();
        return obj("peers",peers,"options",options,"items",rows,"code",code,"linked",rows.stream().anyMatch(x->"ACTIVE".equals(x.get("phase"))));
    }

    long current()throws Exception{
        if(ref.isBlank())return 0;
        requireAccess(db,site);
        var pair=db.one("SELECT g.id FROM pair_grants g JOIN members m ON m.site=g.source_site AND m.status='ACTIVE' WHERE "+SitePolicy.SHARED+" AND target=? AND target_ref=? AND phase='ACTIVE' AND expires>NOW() ORDER BY g.id DESC LIMIT 1",site,ref);
        return pair==null?0:num(pair,"id");
    }

    private List<Map<String,Object>> locked(long time)throws Exception{
        permit(ref.matches("[a-f0-9]{64}"));
        return db.list("""
            SELECT id FROM pair_grants WHERE source_site=? AND source_ref=? AND phase='ACTIVE'
            AND expires>NOW() AND expires-INTERVAL 30 DAY<=FROM_UNIXTIME(?/1000.0) ORDER BY id FOR UPDATE
            """,site,ref,time);
    }
    Object erase(Map<String,Object> data)throws Exception{
        long time=data.containsKey("through")?num(data,"through"):System.currentTimeMillis();
        check(time>0&&time<=System.currentTimeMillis(),"无效删除时间");
        if(!(data.getOrDefault("items",List.of(str(data,"item"))) instanceof List<?> items)||items.isEmpty()||items.size()>300)
            throw new ApiError(400,"请选择 1 至 300 条记录");
        db.begin();
        for(var g:locked(time)){
            long id=num(g,"id");
            for(var value:items){
                long item=Long.parseLong(value.toString());
                check(item>=0,"无效商品");
                db.update("""
                    INSERT INTO signal_cutoffs(grant_id,item,through_ms) VALUES(?,?,?)
                    ON DUPLICATE KEY UPDATE through_ms=GREATEST(through_ms,?)
                    """,id,item,time,time);
                db.update("DELETE FROM behaviors WHERE uid=? AND kind='VIEW' AND (?=0 OR product_id=?) AND occurred_ms<=?",id,item,item,time);
            }
        }
        var receipt=ConsentJournal.record(db,site,"ads","HISTORY",0,"erase",null,time);
        db.commit();return obj("ok",true,"receipt",receipt,"through",time);
    }
    Object report(Map<String,Object> data)throws Exception{
        var evidence=new SignalEvidence(db,site,data,false);
        db.begin();
        requireAccess(db,site);
        return evidence.account(locked(num(data,"occurred")));
    }
}
