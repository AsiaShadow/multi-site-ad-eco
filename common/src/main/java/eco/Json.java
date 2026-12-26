package eco;

import com.fasterxml.jackson.databind.*;
import jakarta.servlet.http.*;
import java.util.*;
import java.io.*;

public final class Json {
    public static final ObjectMapper M=new ObjectMapper();
    public static Map<String,Object> read(HttpServletRequest r) throws IOException {
        var b=r.getInputStream().readNBytes(2_100_001);
        if(b.length>2_100_000)throw new ApiError(413,"请求内容过大");
        return b.length==0?new LinkedHashMap<>():parse(b);
    }
    @SuppressWarnings("unchecked")
    public static Map<String,Object> parse(byte[] bytes) throws IOException {
        return M.readValue(bytes,LinkedHashMap.class);
    }
    public static void send(HttpServletResponse r,Object value) throws IOException {
        r.setContentType("application/json;charset=UTF-8");
        r.setHeader("Cache-Control","no-store");
        M.writeValue(r.getOutputStream(),value);
    }
}
