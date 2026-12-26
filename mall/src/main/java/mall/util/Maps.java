package mall.util;

import jakarta.servlet.http.HttpServletResponse;

import java.io.IOException;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

public final class Maps {
    private Maps() {}

    public static String str(Map<String, Object> m, String key, String def) {
        if (m == null) return def;
        Object v = m.get(key);
        if (v == null) return def;
        String s = String.valueOf(v).trim();
        return s.isEmpty() ? def : s;
    }

    public static long lng(Map<String, Object> m, String key, long def) {
        if (m == null) return def;
        Object v = m.get(key);
        if (v == null) return def;
        if (v instanceof Number n) return n.longValue();
        try {
            return Long.parseLong(String.valueOf(v).trim());
        } catch (Exception e) {
            try {
                return (long) Double.parseDouble(String.valueOf(v).trim());
            } catch (Exception ignored) {
                return def;
            }
        }
    }

    public static int integer(Map<String, Object> m, String key, int def) {
        return (int) lng(m, key, def);
    }

    public static double dbl(Map<String, Object> m, String key, double def) {
        if (m == null) return def;
        Object v = m.get(key);
        if (v == null) return def;
        if (v instanceof Number n) return n.doubleValue();
        try {
            return Double.parseDouble(String.valueOf(v).trim());
        } catch (Exception e) {
            return def;
        }
    }

    public static boolean bool(Map<String, Object> m, String key, boolean def) {
        if (m == null) return def;
        Object v = m.get(key);
        if (v == null) return def;
        if (v instanceof Boolean b) return b;
        return Boolean.parseBoolean(String.valueOf(v).trim());
    }

    public static long parseId(String pathInfo) {
        if (pathInfo == null || pathInfo.isBlank()) return -1;
        String p = pathInfo.startsWith("/") ? pathInfo.substring(1) : pathInfo;
        int slash = p.indexOf('/');
        String seg = slash >= 0 ? p.substring(0, slash) : p;
        try {
            return Long.parseLong(seg);
        } catch (NumberFormatException e) {
            return -1;
        }
    }

    public static String subPath(String pathInfo) {
        if (pathInfo == null) return "";
        String p = pathInfo.startsWith("/") ? pathInfo.substring(1) : pathInfo;
        int slash = p.indexOf('/');
        return slash >= 0 ? p.substring(slash + 1) : "";
    }

    public static List<String> splitTags(String csv) {
        List<String> out = new ArrayList<>();
        if (csv == null || csv.isBlank()) return out;
        for (String part : csv.split("[,，]")) {
            String t = part.trim();
            if (!t.isEmpty()) out.add(t);
        }
        return out;
    }

    public static void sendError(HttpServletResponse resp, int status, String message) throws IOException {
        resp.setStatus(status);
        Map<String, Object> err = new LinkedHashMap<>();
        err.put("ok", false);
        err.put("error", message);
        eco.Json.send(resp, err);
    }

    public static Map<String, Object> ok(Object data) {
        Map<String, Object> res = new LinkedHashMap<>();
        res.put("ok", true);
        res.put("data", data);
        return res;
    }
}
