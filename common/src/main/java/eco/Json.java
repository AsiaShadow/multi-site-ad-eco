package eco;

import com.fasterxml.jackson.databind.*;
import jakarta.servlet.http.*;
import java.util.*;
import java.io.*;

public final class Json {
    public static final ObjectMapper M=new ObjectMapper().enable(com.fasterxml.jackson.core.JsonParser.Feature.STRICT_DUPLICATE_DETECTION)
            .enable(DeserializationFeature.FAIL_ON_TRAILING_TOKENS);
    public static Map<String,Object> read(HttpServletRequest r) throws IOException {
        var b=r.getInputStream().readNBytes(2_100_001);
        if(b.length>2_100_000)throw new ApiError(413,"请求内容过大");
        return b.length==0?new LinkedHashMap<>():parse(b);
    }
    @SuppressWarnings("unchecked")
    public static Map<String,Object> parse(byte[] bytes) throws IOException {
        try {
            var value=M.readValue(bytes,LinkedHashMap.class);
            if(value==null)throw new ApiError(400,"请提交 JSON 对象");
            return value;
        }catch(com.fasterxml.jackson.core.JsonProcessingException e){throw new ApiError(400,"JSON 格式或字段重复，请核对请求");}
    }
    public static void send(HttpServletResponse r,Object value) throws IOException {
        r.setContentType("application/json;charset=UTF-8");
        r.setHeader("Cache-Control","no-store");
        M.writeValue(r.getOutputStream(),value);
    }
}
