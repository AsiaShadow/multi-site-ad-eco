package mall.servlet;

import jakarta.servlet.annotation.WebServlet;
import jakarta.servlet.http.HttpServlet;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import mall.dao.ClickVisitDao;
import mall.util.Maps;

import java.io.IOException;
import java.sql.Connection;
import java.util.LinkedHashMap;
import java.util.Map;

@WebServlet(urlPatterns = {"/api/local/visits"})
public class VisitServlet extends HttpServlet {
    private final ClickVisitDao visitDao = new ClickVisitDao();

    @Override
    protected void doGet(HttpServletRequest req, HttpServletResponse resp) throws IOException {
        if (!"MERCHANT".equalsIgnoreCase(eco.Auth.role(req))) {
            Maps.sendError(resp, 403, "仅商家可查看广告回流记录");
            return;
        }
        try (Connection conn = eco.Db.open()) {
            Map<String, Object> data = new LinkedHashMap<>();
            data.put("items", visitDao.recent(conn, 50));
            eco.Json.send(resp, Maps.ok(data));
        } catch (Exception e) {
            Maps.sendError(resp, 500, "读取回流记录失败: " + e.getMessage());
        }
    }

    @Override
    protected void doPost(HttpServletRequest req, HttpServletResponse resp) throws IOException {
        try {
            Map<String, Object> body = eco.Json.read(req);
            long productId = Maps.lng(body, "productId", 0);
            String sourceSite = Maps.str(body, "sourceSite", "ad");
            String clickRef = Maps.str(body, "clickRef", "");
            boolean recorded=false;
            try(Connection conn=eco.Db.open()){
                long uid=eco.Auth.id(req);
                String receipt=eco.PrivacyQueue.receipt(conn,uid);
                long requestId=eco.HubClient.verifyClick(productId,sourceSite,clickRef,receipt);
                if(requestId>0){
                    conn.setAutoCommit(false);
                    if(receipt.equals(eco.PrivacyQueue.receipt(conn,uid)))recorded=visitDao.record(conn,productId,uid,sourceSite,requestId);
                    conn.commit();
                }
            }
            eco.Json.send(resp,Maps.ok(Map.of("recorded",recorded)));
        } catch (Exception e) {
            Maps.sendError(resp, 500, "记录广告回流失败: " + e.getMessage());
        }
    }
}
