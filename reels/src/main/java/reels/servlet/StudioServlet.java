package reels.servlet;

import eco.*;
import jakarta.servlet.*;
import jakarta.servlet.http.*;
import jakarta.servlet.annotation.*;
import java.io.*;
import java.nio.file.*;
import java.util.*;
import static eco.Util.*;
import static eco.ApiError.*;

@WebServlet({"/api/local/studio","/api/local/studio/*"})
@MultipartConfig(maxFileSize=209715200L, maxRequestSize=216530944L, fileSizeThreshold=262144)
public final class StudioServlet extends HttpServlet {
    private static final Path STORE=Path.of(System.getProperty("catalina.base"),"creator-media");
    private static final Set<String> CATEGORIES=Set.of("sports","audio","camera","outdoor");
    private static final String BASE="/reels/api/local/studio/media/";

    @Override protected void service(HttpServletRequest r,HttpServletResponse res)throws IOException,ServletException {
        long uid=Auth.id(r);
        boolean admin=Auth.role(r).equals("ADMIN");
        String path=Objects.toString(r.getPathInfo(),"");
        try(var d=new Dao()){
            if("GET".equals(r.getMethod())&&path.startsWith("/media/")){
                stream(d,r,res,path,uid,admin);return;
            }
            if("GET".equals(r.getMethod())&&path.startsWith("/captions/")){
                StudioOps.streamCaption(d,STORE,res,path.substring(10),uid,admin);return;
            }
            if(uid==0)throw new ApiError(401,"请先登录光年视界");
            if("GET".equals(r.getMethod())){
                if(path.isEmpty()){
                    boolean review="review".equals(r.getParameter("scope"));
                    permit(!review||admin);
                    var rows=d.list("""
                        SELECT v.id,category,title,description,creator_name creatorName,creator_handle creatorHandle,
                        creator_avatar creatorAvatar,video_url videoUrl,poster_url posterUrl,duration_sec durationSec,
                        tags,view_count viewCount,like_count likeCount,bookmark_count bookmarkCount,share_count shareCount,
                        music_title musicTitle,created_at createdAt,s.status,s.version,s.note reviewNote,
                        (SELECT COUNT(*) FROM video_captions vc WHERE vc.video=v.id) hasCaption,
                        (SELECT COUNT(*) FROM video_reports vr WHERE vr.video=v.id AND vr.status='OPEN') openReportCount,
                        (SELECT COUNT(*) FROM studio_appeals sa WHERE sa.video=v.id AND sa.status='OPEN') openAppealCount
                        FROM short_videos v JOIN submissions s ON s.video=v.id
                        WHERE (? OR s.creator=?) ORDER BY s.status='PENDING' DESC,s.updated DESC,v.id DESC
                        """,review,uid);
                    for(var row:rows){
                        row.put("tagList",reels.util.Maps.splitTags(str(row,"tags")));
                        row.put("hasCaption",num(row,"hasCaption")>0);
                    }
                    Json.send(res,obj("items",rows));return;
                }
                if(path.equals("/drafts")){
                    Json.send(res,obj("items",StudioOps.listDrafts(d,uid,admin)));return;
                }
                if(path.equals("/appeals")){
                    boolean review="review".equals(r.getParameter("scope"));
                    Json.send(res,obj("items",StudioOps.listAppeals(d,uid,admin,review)));return;
                }
                if(path.equals("/reports")){
                    Json.send(res,obj("items",StudioOps.listReports(d,admin)));return;
                }
                if(path.equals("/logs")){
                    long videoId=0;
                    try{videoId=Long.parseLong(Objects.toString(r.getParameter("id"),"0"));}catch(NumberFormatException ignored){}
                    Json.send(res,obj("items",StudioOps.listLogs(d,uid,admin,videoId)));return;
                }
                if(path.equals("/analytics")){
                    permit(!admin);
                    int days=14;
                    try{days=Integer.parseInt(Objects.toString(r.getParameter("days"),"14"));}catch(NumberFormatException ignored){}
                    Json.send(res,reels.dao.StudioAnalyticsDao.creatorAnalytics(d,uid,days));return;
                }
                if(path.equals("/review-stats")){
                    permit(admin);
                    Json.send(res,reels.dao.StudioAnalyticsDao.reviewSummary(d));return;
                }
                throw new ApiError(404,"页面不存在");
            }
            if(!"POST".equals(r.getMethod()))throw new ApiError(405,"请求方式有误");
            if(path.equals("/decision")){
                decide(d,uid,admin,Json.read(r));
                Json.send(res,obj("ok",true));
            }else if(path.equals("/batch-decision")){
                Json.send(res,StudioOps.batchDecide(d,uid,admin,Json.read(r)));
            }else if(path.equals("/drafts")){
                Json.send(res,StudioOps.saveDraft(d,uid,admin,Json.read(r)));
            }else if(path.equals("/drafts/delete")){
                StudioOps.deleteDraft(d,uid,admin,Json.read(r));
                Json.send(res,obj("ok",true));
            }else if(path.equals("/appeals")){
                Json.send(res,StudioOps.createAppeal(d,uid,admin,Json.read(r)));
            }else if(path.equals("/appeals/resolve")){
                Json.send(res,StudioOps.resolveAppeal(d,uid,admin,Json.read(r)));
            }else if(path.equals("/report")){
                Json.send(res,StudioOps.submitReport(d,uid,admin,Json.read(r)));
            }else if(path.equals("/reports/handle")){
                Json.send(res,StudioOps.handleReport(d,uid,admin,Json.read(r)));
            }else if(path.isEmpty()){
                try{upload(d,r,uid);}
                catch(IllegalStateException ex){throw new ApiError(413,"视频限 200 MiB，封面限 5 MB，字幕限 512 KB");}
                Json.send(res,obj("ok",true));
            }else throw new ApiError(404,"页面不存在");
        }catch(java.sql.SQLException ex){throw new ServletException(ex);}
    }

    private static void decide(Dao d,long uid,boolean admin,Map<String,Object> m)throws java.sql.SQLException {
        String action=str(m,"action"),note=str(m,"reason");
        String status=switch(action){
            case "approve" -> "PUBLIC"; case "withdraw" -> "WITHDRAWN";
            case "offline" -> "OFFLINE"; case "reject" -> "REJECTED";
            default -> throw new ApiError(400,"审核操作无效");
        };
        check(note.length()<=300&&(!Set.of("offline","reject").contains(action)||!note.isBlank()),"请填写处理理由（最多 300 字）");
        d.begin();
        long id=num(m,"id");
        var s=d.one("SELECT * FROM submissions WHERE video=? FOR UPDATE",id);
        if(s==null)throw new ApiError(404,"作品不存在");
        boolean owner=uid==num(s,"creator");
        permit(action.equals("withdraw")?owner:action.equals("offline")?(admin||owner):admin&&!owner);
        String before=action.equals("offline")?"PUBLIC":"PENDING";
        if(d.update("UPDATE submissions SET status=?,note=? WHERE video=? AND version=? AND status=?",status,note,id,num(m,"version"),before)!=1)
            throw new ApiError(409,"状态已变更，请刷新列表");
        StudioOps.audit(d,uid,id);d.commit();
    }

    private static String value(HttpServletRequest r,String field,int max){
        String s=Objects.toString(r.getParameter(field),"").strip();
        check(s.length()<=max,"字段过长 "+field);return s;
    }

    private static void upload(Dao d,HttpServletRequest r,long uid)throws IOException,ServletException,java.sql.SQLException {
        check(Objects.toString(r.getContentType(),"").startsWith("multipart/form-data"),"请选择文件上传");
        permit(!"ADMIN".equals(Auth.role(r)));
        String title=value(r,"title",160),description=value(r,"description",400),tags=value(r,"tags",255),category=value(r,"category",32);
        check(!title.isEmpty()&&CATEGORIES.contains(category)&&"true".equals(r.getParameter("original")),"请填写标题、分区并确认发布权利");
        Part clip=r.getPart("file"),cover=r.getPart("cover"),caption=r.getPart("caption");
        check(clip!=null&&clip.getSize()>32,"请选择有效的 MP4 视频文件");
        if(clip.getSize()>MediaCheck.MAX_VIDEO_BYTES)throw new ApiError(413,"视频文件超过 200 MiB 限制");
        check(cover!=null&&cover.getSize()>0&&cover.getSize()<=5242880,"请选择 5 MB 以内的 JPG 或 PNG 封面");
        boolean hasCaption=caption!=null&&caption.getSize()>0;
        String key=token();
        Files.createDirectories(STORE);
        Path video=STORE.resolve(key+".mp4"),image=STORE.resolve(key+".jpg"),vtt=STORE.resolve(key+".vtt");
        boolean committed=false;
        try{
            try(var in=clip.getInputStream()){Files.copy(in,video);}
            int duration=MediaCheck.duration(video);
            MediaCheck.cover(cover,image);
            if(hasCaption)MediaCheck.caption(caption,vtt);
            d.begin();
            String name=str(d.one("SELECT username FROM users WHERE id=?",uid),"username");
            String raw=value(r,"id",20);
            long id;
            if(raw.isEmpty()){
                id=d.insert("""
                    INSERT INTO short_videos(category,title,description,creator_name,creator_handle,creator_avatar,video_url,poster_url,duration_sec,tags)
                    VALUES(?,?,?,?,?,?,?,?,?,?)
                    """,category,title,description,name,"@creator"+uid,"/reels/media/poster-"+category+".jpg",BASE+key+".mp4",BASE+key+".jpg",duration,tags);
                d.update("INSERT INTO submissions(video,creator,version,status,file_key) VALUES(?,?,1,'PENDING',?)",id,uid,key);
            }else{
                id=Long.parseLong(raw);
                if(d.update("""
                    UPDATE submissions SET status='PENDING',note='',version=version+1,file_key=?
                    WHERE video=? AND creator=? AND version=? AND status IN ('WITHDRAWN','REJECTED','OFFLINE')
                    """,key,id,uid,Integer.parseInt(value(r,"version",10)))!=1)
                    throw new ApiError(409,"无法重提该版本，请刷新作品列表");
                d.update("UPDATE studio_appeals SET status='REJECTED',reply='已重新投稿，旧版本申诉自动关闭' WHERE video=? AND status='OPEN'",id);
                d.update("UPDATE video_reports SET status='DISMISSED',note='作品已替换，旧版举报归档' WHERE video=? AND status='OPEN'",id);
                d.update("UPDATE short_videos SET title=?,description=?,category=?,video_url=?,poster_url=?,tags=?,duration_sec=? WHERE id=?",title,description,category,BASE+key+".mp4",BASE+key+".jpg",tags,duration,id);
            }
            if(hasCaption){
                d.update("INSERT INTO video_captions(video,file_key) VALUES(?,?) ON DUPLICATE KEY UPDATE file_key=VALUES(file_key)",id,key);
            }else if("true".equals(r.getParameter("clearCaption"))){
                d.update("DELETE FROM video_captions WHERE video=?",id);
            }
            String draftRaw=value(r,"draftId",20);
            if(!draftRaw.isEmpty()){
                try{
                    long draftId=Long.parseLong(draftRaw);
                    if(draftId>0)d.update("DELETE FROM studio_drafts WHERE id=? AND creator=?",draftId,uid);
                }catch(NumberFormatException ignored){}
            }
            StudioOps.audit(d,uid,id);d.commit();committed=true;
        }finally{
            if(!committed){Files.deleteIfExists(video);Files.deleteIfExists(image);Files.deleteIfExists(vtt);}
        }
    }

    private static void stream(Dao d,HttpServletRequest r,HttpServletResponse res,String path,long uid,boolean admin)throws IOException,java.sql.SQLException{
        String name=path.substring(7);
        if(!name.matches("[0-9a-f]{64}[.](mp4|jpg)"))throw new ApiError(404,"无效资源");
        var row=d.one("SELECT status,creator FROM submissions WHERE file_key=?",name.substring(0,64));
        if(row==null||(!admin&&uid!=num(row,"creator")&&!"PUBLIC".equals(row.get("status"))))throw new ApiError(404,"作品不可用");
        try(var file=new RandomAccessFile(STORE.resolve(name).toFile(),"r")){
            long length=file.length(),start=0,end=length-1;
            res.setHeader("Accept-Ranges","bytes");
            res.setContentType(name.endsWith(".mp4")?"video/mp4":"image/jpeg");
            String range=r.getHeader("Range");
            if(range!=null){
                try{
                    if(!range.matches("bytes=[0-9]*-[0-9]*"))throw new NumberFormatException();
                    String[] parts=range.substring(6).split("-",-1);
                    if(parts[0].isEmpty())start=Math.max(0,length-Long.parseLong(parts[1]));
                    else{
                        start=Long.parseLong(parts[0]);
                        if(!parts[1].isEmpty())end=Math.min(end,Long.parseLong(parts[1]));
                    }
                    if(start>end)throw new NumberFormatException();
                }catch(NumberFormatException ex){res.setStatus(416);res.setHeader("Content-Range","bytes */"+length);return;}
                res.setStatus(206);res.setHeader("Content-Range","bytes "+start+"-"+end+"/"+length);
            }
            file.seek(start);res.setContentLengthLong(end-start+1);
            var out=res.getOutputStream();
            byte[] buffer=new byte[65536];
            while(start<=end){
                int n=file.read(buffer,0,(int)Math.min(end-start+1,buffer.length));
                if(n<0)break;
                out.write(buffer,0,n);start+=n;
            }
        }
    }
}
