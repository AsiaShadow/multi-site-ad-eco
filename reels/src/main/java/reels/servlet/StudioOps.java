package reels.servlet;

import eco.*;
import jakarta.servlet.http.HttpServletResponse;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.sql.SQLException;
import java.util.*;
import static eco.ApiError.*;
import static eco.Util.*;

/** Extended creator studio & moderation operations: drafts, batch review, appeals, reports, audit logs, captions. */
final class StudioOps {
    private static final Set<String> CATEGORIES=Set.of("sports","audio","camera","outdoor");

    static void audit(Dao d,long actor,long id)throws SQLException{
        d.update("INSERT INTO moderation_log(video,actor,version,status,note,file_key) SELECT video,?,version,status,note,file_key FROM submissions WHERE video=?",actor,id);
    }

    static List<Map<String,Object>> listDrafts(Dao d,long uid,boolean admin)throws SQLException{
        permit(!admin);
        return d.list("""
            SELECT id,target_video targetVideo,target_version targetVersion,title,category,description,tags,
            duration_sec durationSec,original,updated updatedAt
            FROM studio_drafts WHERE creator=? ORDER BY updated DESC,id DESC LIMIT 30
            """,uid);
    }

    static Map<String,Object> saveDraft(Dao d,long uid,boolean admin,Map<String,Object> m)throws SQLException{
        permit(!admin);
        String title=str(m,"title"),desc=str(m,"description"),tags=str(m,"tags"),cat=str(m,"category");
        if(cat.isEmpty())cat="sports";
        check(title.length()<=160&&desc.length()<=400&&tags.length()<=255&&CATEGORIES.contains(cat),"草稿字段格式或长度无效");
        int dur=15;
        String durRaw=str(m,"durationSec");
        if(!durRaw.isEmpty()){
            try{dur=Math.max(1,Math.min(MediaCheck.MAX_DURATION_SEC,Integer.parseInt(durRaw)));}
            catch(NumberFormatException ex){throw new ApiError(400,"时长格式无效");}
        }
        long targetVideo=parseOptLong(m,"targetVideo");
        int targetVersion=(int)parseOptLong(m,"targetVersion");
        int original=Boolean.parseBoolean(str(m,"original"))?1:0;
        long draftId=parseOptLong(m,"id");
        if(draftId>0){
            int n=d.update("""
                UPDATE studio_drafts SET target_video=?,target_version=?,title=?,category=?,description=?,tags=?,duration_sec=?,original=?
                WHERE id=? AND creator=?
                """,targetVideo,targetVersion,title,cat,desc,tags,dur,original,draftId,uid);
            if(n!=1)throw new ApiError(404,"草稿不存在或无权编辑");
        }else{
            draftId=d.insert("""
                INSERT INTO studio_drafts(creator,target_video,target_version,title,category,description,tags,duration_sec,original)
                VALUES(?,?,?,?,?,?,?,?,?)
                """,uid,targetVideo,targetVersion,title,cat,desc,tags,dur,original);
        }
        var row=d.one("""
            SELECT id,target_video targetVideo,target_version targetVersion,title,category,description,tags,
            duration_sec durationSec,original,updated updatedAt FROM studio_drafts WHERE id=? AND creator=?
            """,draftId,uid);
        return obj("ok",true,"id",draftId,"draft",row);
    }

    static void deleteDraft(Dao d,long uid,boolean admin,Map<String,Object> m)throws SQLException{
        permit(!admin);
        long id=parseOptLong(m,"id");
        check(id>0,"请指定草稿编号");
        d.update("DELETE FROM studio_drafts WHERE id=? AND creator=?",id,uid);
    }

    @SuppressWarnings("unchecked")
    static Map<String,Object> batchDecide(Dao d,long uid,boolean admin,Map<String,Object> m)throws SQLException{
        permit(admin);
        String action=str(m,"action"),note=str(m,"reason");
        String status=switch(action){
            case "approve" -> "PUBLIC";
            case "reject" -> "REJECTED";
            case "offline" -> "OFFLINE";
            default -> throw new ApiError(400,"批量操作类型无效");
        };
        check(note.length()<=300&&(!Set.of("reject","offline").contains(action)||!note.isBlank()),"批量驳回或下架必须填写理由（最多 300 字）");
        Object rawItems=m.get("items");
        check(rawItems instanceof List<?> list&&!list.isEmpty()&&list.size()<=50,"请选择 1 至 50 条稿件进行批量处理");
        var succeeded=new ArrayList<Long>();
        var conflicts=new ArrayList<Map<String,Object>>();
        String before=action.equals("offline")?"PUBLIC":"PENDING";
        for(Object entry:(List<?>)rawItems){
            if(!(entry instanceof Map<?,?> itemMap))continue;
            Map<String,Object> item=(Map<String,Object>)itemMap;
            long id=parseOptLong(item,"id");
            long ver=parseOptLong(item,"version");
            if(id<=0||ver<=0){
                conflicts.add(obj("id",id,"error","缺少作品编号或版本号"));
                continue;
            }
            d.begin();
            try{
                var s=d.one("SELECT creator,status,version FROM submissions WHERE video=? FOR UPDATE",id);
                if(s==null){
                    d.commit();conflicts.add(obj("id",id,"error","作品不存在"));continue;
                }
                boolean owner=uid==num(s,"creator");
                if(!action.equals("offline")&&owner){
                    d.commit();conflicts.add(obj("id",id,"error","不可审核本人投稿"));continue;
                }
                int updated=d.update("UPDATE submissions SET status=?,note=? WHERE video=? AND version=? AND status=?",status,note,id,ver,before);
                if(updated!=1){
                    d.commit();conflicts.add(obj("id",id,"error","状态或版本已变更"));continue;
                }
                audit(d,uid,id);
                d.commit();
                succeeded.add(id);
            }catch(SQLException ex){
                throw ex;
            }
        }
        return obj("ok",true,"succeeded",succeeded,"conflicts",conflicts);
    }

    static List<Map<String,Object>> listLogs(Dao d,long uid,boolean admin,long videoId)throws SQLException{
        check(videoId>0,"无效的作品编号");
        var sub=d.one("SELECT creator FROM submissions WHERE video=?",videoId);
        if(sub==null)throw new ApiError(404,"作品不存在");
        permit(admin||uid==num(sub,"creator"));
        return d.list("""
            SELECT l.id,l.version,l.status,l.note,l.created createdAt,COALESCE(u.username,CONCAT('用户#',l.actor)) actorName
            FROM moderation_log l LEFT JOIN users u ON u.id=l.actor
            WHERE l.video=? ORDER BY l.id DESC LIMIT 40
            """,videoId);
    }

    static List<Map<String,Object>> listAppeals(Dao d,long uid,boolean admin,boolean reviewScope)throws SQLException{
        permit(!reviewScope||admin);
        return d.list("""
            SELECT a.id,a.video videoId,a.creator creatorId,a.version,a.source_status sourceStatus,a.reason,
            a.status,a.reply,a.created createdAt,a.updated updatedAt,
            v.title,v.category,v.poster_url posterUrl,v.video_url videoUrl,v.creator_name creatorName,
            s.status currentStatus,s.version currentVersion,s.note reviewNote
            FROM studio_appeals a
            JOIN short_videos v ON v.id=a.video
            JOIN submissions s ON s.video=a.video
            WHERE (? OR a.creator=?)
            ORDER BY a.status='OPEN' DESC,a.created DESC,a.id DESC LIMIT 100
            """,reviewScope,uid);
    }

    static Map<String,Object> createAppeal(Dao d,long uid,boolean admin,Map<String,Object> m)throws SQLException{
        permit(!admin);
        long videoId=parseOptLong(m,"id");
        String reason=str(m,"reason");
        check(videoId>0,"无效的作品编号");
        check(reason.length()>=5&&reason.length()<=400,"请详细说明申诉理由（5-400 字）");
        d.begin();
        var s=d.one("SELECT creator,version,status FROM submissions WHERE video=? FOR UPDATE",videoId);
        if(s==null)throw new ApiError(404,"作品不存在");
        permit(uid==num(s,"creator"));
        String st=str(s,"status");
        check("REJECTED".equals(st)||"OFFLINE".equals(st),"仅已驳回或已下架的作品支持申诉");
        int ver=(int)num(s,"version");
        var existing=d.one("SELECT id FROM studio_appeals WHERE video=? AND version=? AND status='OPEN' LIMIT 1",videoId,ver);
        if(existing!=null)throw new ApiError(409,"当前版本已有处理中的申诉，请耐心等待审核回复");
        long appealId=d.insert("""
            INSERT INTO studio_appeals(video,creator,version,source_status,reason,status)
            VALUES(?,?,?,?,?,'OPEN')
            """,videoId,uid,ver,st,reason);
        d.commit();
        return obj("ok",true,"appealId",appealId);
    }

    static Map<String,Object> resolveAppeal(Dao d,long uid,boolean admin,Map<String,Object> m)throws SQLException{
        permit(admin);
        long appealId=parseOptLong(m,"appealId");
        String decision=str(m,"decision"),reply=str(m,"reply");
        check(appealId>0,"缺少申诉编号");
        check(!reply.isBlank()&&reply.length()<=300,"请填写申诉处理意见（1-300 字）");
        check(Set.of("uphold_restore","uphold_requeue","reject").contains(decision),"申诉处理动作无效");
        d.begin();
        var ap=d.one("SELECT * FROM studio_appeals WHERE id=? FOR UPDATE",appealId);
        if(ap==null)throw new ApiError(404,"申诉记录不存在");
        if(!"OPEN".equals(str(ap,"status")))throw new ApiError(409,"该申诉已被其他管理员处理，请刷新队列");
        long videoId=num(ap,"video");
        var sub=d.one("SELECT creator,version,status FROM submissions WHERE video=? FOR UPDATE",videoId);
        if(sub==null)throw new ApiError(404,"关联作品不存在");
        permit(uid!=num(sub,"creator"));
        if(!"reject".equals(decision) && (num(sub,"version")!=num(ap,"version") ||
                !str(sub,"status").equals(str(ap,"source_status"))))
            throw new ApiError(409,"稿件已更新，旧版申诉不能变更新版的审核状态");
        String newAppealStatus;
        if("reject".equals(decision)){
            newAppealStatus="REJECTED";
        }else{
            newAppealStatus="UPHELD";
            String targetSubStatus="uphold_restore".equals(decision)?"PUBLIC":"PENDING";
            String prefix="uphold_restore".equals(decision)?"申诉通过恢复公开：":"申诉通过重入审核：";
            String combined=prefix+reply;
            if(combined.length()>300)combined=combined.substring(0,300);
            d.update("UPDATE submissions SET status=?,note=?,version=version+1 WHERE video=?",targetSubStatus,combined,videoId);
            audit(d,uid,videoId);
        }
        d.update("UPDATE studio_appeals SET status=?,reviewer=?,reply=? WHERE id=?",newAppealStatus,uid,reply,appealId);
        d.commit();
        return obj("ok",true);
    }

    static Map<String,Object> submitReport(Dao d,long uid,boolean admin,Map<String,Object> m)throws SQLException{
        permit(uid>0&&!admin);
        long videoId=parseOptLong(m,"id");
        String reason=str(m,"reason");
        check(videoId>0,"请指定要举报的视频编号");
        check(!reason.isBlank()&&reason.length()<=300,"请填写举报原因（最多 300 字）");
        d.begin();
        var v=d.one("SELECT id FROM short_videos WHERE id=? FOR UPDATE",videoId);
        if(v==null)throw new ApiError(404,"视频不存在");
        var sub=d.one("SELECT status FROM submissions WHERE video=?",videoId);
        if(sub!=null&&!"PUBLIC".equals(str(sub,"status")))throw new ApiError(404,"视频当前未公开");
        var open=d.one("SELECT id FROM video_reports WHERE video=? AND reporter=? AND status='OPEN' LIMIT 1",videoId,uid);
        if(open!=null){
            d.update("UPDATE video_reports SET reason=? WHERE id=?",reason,num(open,"id"));
        }else{
            d.insert("INSERT INTO video_reports(video,reporter,reason,status) VALUES(?,?,?,'OPEN')",videoId,uid,reason);
        }
        d.commit();
        return obj("ok",true);
    }

    static List<Map<String,Object>> listReports(Dao d,boolean admin)throws SQLException{
        permit(admin);
        var rows=d.list("""
            SELECT r.id,r.video videoId,r.reporter reporterId,r.reason,r.status,r.note,
            r.created createdAt,r.updated updatedAt,
            COALESCE(u.username,CONCAT('用户#',r.reporter)) reporterName,
            v.title,v.category,v.poster_url posterUrl,v.video_url videoUrl,v.creator_name creatorName,
            s.status submissionStatus,s.version submissionVersion
            FROM video_reports r
            JOIN short_videos v ON v.id=r.video
            LEFT JOIN users u ON u.id=r.reporter
            LEFT JOIN submissions s ON s.video=r.video
            ORDER BY r.status='OPEN' DESC,r.created DESC,r.id DESC LIMIT 120
            """);
        for(var row:rows){
            row.put("isSeed",row.get("submissionStatus")==null);
        }
        return rows;
    }

    static Map<String,Object> handleReport(Dao d,long uid,boolean admin,Map<String,Object> m)throws SQLException{
        permit(admin);
        long reportId=parseOptLong(m,"reportId");
        String action=str(m,"action"),note=str(m,"note");
        check(reportId>0,"缺少举报编号");
        check(Set.of("dismiss","offline").contains(action),"举报处理方式无效");
        check(!note.isBlank()&&note.length()<=300,"请填写处理说明（1-300 字）");
        d.begin();
        var rep=d.one("SELECT * FROM video_reports WHERE id=? FOR UPDATE",reportId);
        if(rep==null)throw new ApiError(404,"举报记录不存在");
        if(!"OPEN".equals(str(rep,"status")))throw new ApiError(409,"该举报已被处理，请刷新队列");
        long videoId=num(rep,"video");
        boolean seedLimited=false;
        if("dismiss".equals(action)){
            d.update("UPDATE video_reports SET status='DISMISSED',handler=?,note=? WHERE id=?",uid,note,reportId);
        }else{
            var sub=d.one("SELECT status FROM submissions WHERE video=? FOR UPDATE",videoId);
            if(sub==null){
                seedLimited=true;
                String seedNote=note.contains("种子视频")?note:note+"（种子视频仅标记处置，不支持下架）";
                if(seedNote.length()>300)seedNote=seedNote.substring(0,300);
                d.update("UPDATE video_reports SET status='ACTIONED',handler=?,note=? WHERE id=?",uid,seedNote,reportId);
            }else{
                if("PUBLIC".equals(str(sub,"status"))){
                    String subNote="举报处置下架："+note;
                    if(subNote.length()>300)subNote=subNote.substring(0,300);
                    d.update("UPDATE submissions SET status='OFFLINE',note=?,version=version+1 WHERE video=?",subNote,videoId);
                    audit(d,uid,videoId);
                }
                d.update("UPDATE video_reports SET status='ACTIONED',handler=?,note=? WHERE video=? AND status='OPEN'",uid,note,videoId);
            }
        }
        d.commit();
        return seedLimited
            ? obj("ok",true,"seedLimited",true,"message","种子演示视频暂不支持下架，已将举报标记为已处理")
            : obj("ok",true,"seedLimited",false);
    }

    static void streamCaption(Dao d,Path store,HttpServletResponse res,String rawId,long uid,boolean admin)throws IOException,SQLException{
        long videoId;
        try{videoId=Long.parseLong(rawId);}catch(NumberFormatException ex){res.setStatus(204);return;}
        var cap=d.one("SELECT file_key FROM video_captions WHERE video=?",videoId);
        if(cap==null){res.setStatus(204);return;}
        var sub=d.one("SELECT status,creator FROM submissions WHERE video=?",videoId);
        if(sub!=null&&!admin&&uid!=num(sub,"creator")&&!"PUBLIC".equals(str(sub,"status"))){
            throw new ApiError(404,"字幕不可用");
        }
        String key=str(cap,"file_key");
        if(!key.matches("[0-9a-f]{64}")){res.setStatus(204);return;}
        Path file=store.resolve(key+".vtt");
        if(!Files.isRegularFile(file)){res.setStatus(204);return;}
        byte[] bytes=Files.readAllBytes(file);
        res.setStatus(200);
        res.setContentType("text/vtt; charset=UTF-8");
        res.setContentLength(bytes.length);
        res.getOutputStream().write(bytes);
    }

    static long parseOptLong(Map<String,Object> m,String k){
        String raw=str(m,k);
        if(raw.isEmpty())return 0;
        try{return Long.parseLong(raw);}catch(NumberFormatException ex){return 0;}
    }
}
