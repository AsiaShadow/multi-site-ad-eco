package eco;
public class ApiError extends RuntimeException {
    public final int code;
    public ApiError(int code,String message){super(message);this.code=code;}
    public static void check(boolean ok,String message){if(!ok)throw new ApiError(400,message);}
    public static void permit(boolean ok){if(!ok)throw new ApiError(403,"无权执行该操作");}
}
