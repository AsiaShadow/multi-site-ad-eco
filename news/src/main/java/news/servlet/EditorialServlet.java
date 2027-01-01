package news.servlet;

import eco.ApiError;
import eco.Auth;
import eco.Dao;
import eco.Json;
import jakarta.servlet.annotation.WebServlet;
import jakarta.servlet.http.HttpServlet;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import news.dao.EditorialDao;

import java.io.IOException;
import java.sql.SQLException;
import java.util.Map;

import static eco.ApiError.permit;
import static eco.Util.obj;

@WebServlet(urlPatterns = {"/api/local/editorial", "/api/local/editorial/*"})
public final class EditorialServlet extends HttpServlet {

    @Override
    protected void service(HttpServletRequest req, HttpServletResponse resp) throws IOException {
        String method = req.getMethod();
        boolean isGet = "GET".equals(method);
        if (!isGet && !"POST".equals(method)) {
            throw new ApiError(405, "请求方式无效");
        }

        long uid = Auth.id(req);
        if (uid <= 0) {
            throw new ApiError(401, "请先登录潮汐资讯账号");
        }
        String role = Auth.role(req);
        String pathInfo = req.getPathInfo();
        String sub = pathInfo == null ? "" : pathInfo.replaceAll("^/+|/+$", "");

        try (var d = new Dao()) {
            if (isGet) {
                if (sub.isEmpty()) {
                    String scope = req.getParameter("scope");
                    if ("review".equalsIgnoreCase(scope)) {
                        permit("EDITOR".equals(role));
                        String statusFilter = req.getParameter("status");
                        Json.send(resp, obj(
                            "items", EditorialDao.listForReview(d, statusFilter),
                            "counts", EditorialDao.reviewCounts(d),
                            "covers", EditorialDao.coverPresets()
                        ));
                        return;
                    }
                    Json.send(resp, obj(
                        "items", EditorialDao.listMine(d, uid),
                        "covers", EditorialDao.coverPresets()
                    ));
                    return;
                }

                long id;
                try {
                    id = Long.parseLong(sub);
                } catch (NumberFormatException e) {
                    throw new ApiError(400, "无效稿件编号");
                }
                Json.send(resp, obj("item", EditorialDao.findForViewer(d, id, uid, role)));
                return;
            }

            Map<String, Object> body = Json.read(req);
            switch (sub) {
                case "draft" -> {
                    var item = EditorialDao.saveOrSubmit(d, uid, role, body, false);
                    Json.send(resp, obj("item", item));
                }
                case "submit" -> {
                    var item = EditorialDao.saveOrSubmit(d, uid, role, body, true);
                    Json.send(resp, obj("item", item));
                }
                case "delete" -> {
                    EditorialDao.deleteDraft(d, uid, body);
                    Json.send(resp, obj("ok", true));
                }
                case "decision" -> {
                    var res = EditorialDao.decide(d, uid, role, body);
                    Json.send(resp, res);
                }
                default -> throw new ApiError(404, "未知的稿件接口路径");
            }
        } catch (SQLException e) {
            throw new IOException(e);
        }
    }
}
