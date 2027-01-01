package eco;

import com.zaxxer.hikari.*;
import jakarta.servlet.*;
import jakarta.servlet.annotation.WebListener;
import java.sql.*;
import java.util.*;
import java.io.*;

@WebListener
public class Db implements ServletContextListener {
    private static HikariDataSource pool;
    static String site, origin, key;
    static final Properties config = new Properties();

    public void contextInitialized(ServletContextEvent e) {
        site = e.getServletContext().getContextPath().substring(1);
        try (var input=e.getServletContext().getResourceAsStream("/WEB-INF/runtime.properties")) {
            config.load(input);
            key=config.getProperty("key");
            origin=config.getProperty("origin");
            var cookie=e.getServletContext().getSessionCookieConfig();
            if(config.containsKey("ads.api"))cookie.setName("SESSION_"+site);
            cookie.setHttpOnly(true);
            cookie.setSecure(origin.startsWith("https:"));
            Class.forName("com.mysql.cj.jdbc.Driver");
            HikariConfig h=new HikariConfig();
            h.setJdbcUrl(config.getProperty("jdbc"));
            h.setUsername(config.getProperty("user"));
            h.setPassword(config.getProperty("password"));
            h.setMaximumPoolSize(site.equals("ads")?22:12);
            h.setMinimumIdle(1);
            h.setConnectionTimeout(4000);
            h.setPoolName("eco-"+site);
            pool=new HikariDataSource(h);
        } catch(Exception ex) {throw new IllegalStateException(ex);}
    }
    public void contextDestroyed(ServletContextEvent e) {
        if(pool!=null) pool.close();
        DriverManager.drivers().filter(d->d.getClass().getClassLoader()==getClass().getClassLoader()).forEach(d->{
            try{DriverManager.deregisterDriver(d);}catch(SQLException ignored){}
        });
    }
    public static Connection open() throws SQLException {return pool.getConnection();}
}
