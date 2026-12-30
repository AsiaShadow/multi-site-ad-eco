package reels.servlet;

import jakarta.servlet.annotation.WebServlet;
import jakarta.servlet.http.HttpServlet;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import reels.dao.VideoDao;
import reels.dao.VideoInteractionDao;
import reels.model.ShortVideo;
import reels.util.Maps;

import java.io.IOException;
import java.sql.Connection;
import java.util.*;

@WebServlet(urlPatterns = {"/api/local/videos", "/api/local/videos/*"})
public class VideoServlet extends HttpServlet {
    private final VideoDao videoDao = new VideoDao();
    private final VideoInteractionDao interactionDao = new VideoInteractionDao();

    private void updates(HttpServletRequest req,HttpServletResponse resp,long uid)throws IOException{
        if(uid<=0){Maps.sendError(resp,401,"请先登录");return;}
        resp.setHeader("Cache-Control","no-store");
        try(var c=eco.Db.open()){
            if("POST".equals(req.getMethod())){
                var ids=eco.Json.read(req).get("ids");
                if(!(ids instanceof List<?> list)||list.isEmpty()||list.size()>500||
                   list.stream().anyMatch(n->!(n instanceof Integer||n instanceof Long)||((Number)n).longValue()<=0)){
                    Maps.sendError(resp,400,"请选择 1 至 500 条订阅动态");return;
                }
                reels.dao.UpdateDao.mark(c,uid,list);
            }
            eco.Json.send(resp,Map.of("unread",reels.dao.UpdateDao.unread(c,uid)));
        }catch(java.sql.SQLException ex){throw new IOException("订阅动态暂不可用",ex);}
    }

    @Override
    protected void doGet(HttpServletRequest req, HttpServletResponse resp) throws IOException {
        long userId = eco.Auth.id(req);
        String pathInfo = req.getPathInfo();
        if("/updates".equals(pathInfo)){updates(req,resp,userId);return;}

        try (Connection conn = eco.Db.open()) {
            if (pathInfo == null || "/".equals(pathInfo)) {
                String category = req.getParameter("category");
                String q = req.getParameter("q");
                List<ShortVideo> list = videoDao.list(conn, category, q);
                var model=new reels.dao.Recommendations(conn,userId);
                String related=req.getParameter("related");
                Map<Long,Integer> later = videoDao.laterRanks(conn,userId);
                String library=req.getParameter("list");
                if ("later".equals(library)||"saved".equals(library)) {
                    if(userId<=0){Maps.sendError(resp,401,"请先登录");return;}
                    var ranks="later".equals(library)?later:videoDao.savedRanks(conn,userId);
                    list.removeIf(v->!ranks.containsKey(v.id));
                    list.sort(Comparator.comparingInt(v->ranks.get(v.id)));
                } else if (req.getParameter("id")!=null) {
                    list.removeIf(v->!String.valueOf(v.id).equals(req.getParameter("id")));
                } else model.rank(list,related!=null&&related.matches("[0-9]{1,16}")?Long.parseLong(related):0);
                Set<Long> likedIds = interactionDao.findLikedIds(conn, userId);
                Set<Long> bookmarkedIds = interactionDao.findBookmarkedIds(conn, userId);
                Map<Long, Integer> progress = videoDao.getProgressMap(conn, userId);
                Map<Long, Integer> commentCounts = videoDao.countCommentsAll(conn);

                List<Map<String, Object>> items = new ArrayList<>();
                for (ShortVideo v : list) {
                    Map<String, Object> m = v.toMap();
                    m.put("later",later.containsKey(v.id));
                    m.put("liked", likedIds.contains(v.id));
                    m.put("bookmarked", bookmarkedIds.contains(v.id));
                    m.put("lastPositionSec", progress.getOrDefault(v.id, 0));
                    m.put("commentCount", commentCounts.getOrDefault(v.id, 0));
                    model.describe(v,m);
                    items.add(m);
                }

                Map<String, Object> res = new LinkedHashMap<>();
                res.put("items", items);
                res.put("total", items.size());
                eco.Json.send(resp, res);
                return;
            }

            long id = Maps.parseId(pathInfo);
            String action = Maps.subPath(pathInfo);
            if (id > 0 && "comments".equals(action)&&videoDao.publicCreator(conn,id)!=null) {
                Map<String, Object> res = new LinkedHashMap<>();
                res.put("items", interactionDao.listComments(conn, id));
                eco.Json.send(resp, res);
                return;
            }
            Maps.sendError(resp, 404, "资源不存在");
        } catch (Exception e) {
            Maps.sendError(resp, 500, "加载视频失败");
        }
    }

    @Override
    protected void doPost(HttpServletRequest req, HttpServletResponse resp) throws IOException {
        long userId = eco.Auth.id(req);
        String pathInfo = req.getPathInfo();
        if("/updates".equals(pathInfo)){updates(req,resp,userId);return;}
        long id = Maps.parseId(pathInfo);
        String action = Maps.subPath(pathInfo);
        if (id <= 0) {
            Maps.sendError(resp, 400, "无效视频编号");
            return;
        }

        try (Connection conn = eco.Db.open()) {
            var creator=videoDao.publicCreator(conn,id);
            if(creator==null){Maps.sendError(resp,404,"视频不可用");return;}
            if ("view".equals(action)) {
                videoDao.incrementView(conn, id);
                eco.Json.send(resp, Map.of("ok", true));
                return;
            }
            if ("progress".equals(action)) {
                if (userId > 0) {
                    Map<String, Object> body = eco.Json.read(req);
                    videoDao.saveProgress(conn, userId, id, Maps.integer(body, "positionSec", 0), Maps.integer(body, "watchedSec", 0));
                }
                eco.Json.send(resp, Map.of("saved", userId > 0));
                return;
            }
            if (userId <= 0) {
                Maps.sendError(resp, 401, "请先登录后再互动");
                return;
            }
            if ("later".equals(action)) {
                Object enabled=eco.Json.read(req).get("enabled");
                if (!(enabled instanceof Boolean value)){Maps.sendError(resp,400,"请选择加入或移除");return;}
                videoDao.setLater(conn,userId,id,value);
                eco.Json.send(resp,Map.of("later",value));
                return;
            }
            if("subscribe".equals(action)||"hide".equals(action)){
                boolean subscribe="subscribe".equals(action);
                boolean value=videoDao.toggle(conn,userId,subscribe?creator:id,subscribe);
                eco.Json.send(resp,Map.of(subscribe?"subscribed":"hidden",value));return;
            }
            if ("like".equals(action)) {
                eco.Json.send(resp, interactionDao.toggleLike(conn, userId, id));
                return;
            }
            if ("bookmark".equals(action)) {
                eco.Json.send(resp, interactionDao.toggleBookmark(conn, userId, id));
                return;
            }
            if ("comments".equals(action)) {
                Map<String, Object> body = eco.Json.read(req);
                String content = Maps.str(body, "content", "");
                String authorName = Maps.str(body, "authorName", "视界观众#" + userId);
                if (content.isEmpty()) {
                    Maps.sendError(resp, 400, "评论不能为空");
                    return;
                }
                resp.setStatus(201);
                eco.Json.send(resp, interactionDao.addComment(conn, id, userId, authorName, content));
                return;
            }
            Maps.sendError(resp, 404, "未知操作");
        } catch (Exception e) {
            Maps.sendError(resp, 500, "操作失败");
        }
    }
}
