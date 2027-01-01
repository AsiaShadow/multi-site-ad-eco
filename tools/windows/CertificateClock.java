package eco.install;

import java.nio.file.*;
import java.security.MessageDigest;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.logging.*;
import org.apache.catalina.*;
import org.apache.coyote.http11.AbstractHttp11Protocol;

/** Tomcat-wide HTTPS lifecycle, independent of webapp redeploys and Windows login sessions. */
public final class CertificateClock implements LifecycleListener {
    private final Logger log=Logger.getLogger(CertificateClock.class.getName());
    private final ScheduledExecutorService worker=Executors.newScheduledThreadPool(2,r->{
        var t=new Thread(r,"AdEco certificate check");
        t.setDaemon(true);
        return t;
    });
    private final Path app=Path.of(System.getProperty("catalina.base")).getParent().getParent();
    private final Path active=app.getParent().resolve("AdEco-tls/active.p12");
    private final AtomicBoolean renewing=new AtomicBoolean();
    private volatile byte[] loaded;
    private byte[] digest(Path p)throws Exception{
        return MessageDigest.getInstance("SHA-256").digest(Files.readAllBytes(p));
    }
    @Override public void lifecycleEvent(LifecycleEvent e){
        switch(e.getType()){
        case Lifecycle.BEFORE_START_EVENT:
            try {loaded=digest(active);}
            catch(Exception ex){throw new IllegalStateException("Could not read IP keystore",ex);}
            break;
        case Lifecycle.AFTER_START_EVENT:
            var server=(Server)e.getLifecycle();
            worker.scheduleWithFixedDelay(()->refresh(server),10,10,TimeUnit.SECONDS);
            worker.scheduleWithFixedDelay(this::check,ThreadLocalRandom.current().nextInt(45,91),1800,TimeUnit.SECONDS);
            log.info("IP certificate check active. Recheck every 30 min; reload changed store within 10 s.");
            break;
        case Lifecycle.BEFORE_STOP_EVENT:
            worker.shutdownNow();
            break;
        default: break;
        }
    }
    private void refresh(Server server){
        try{
            byte[] current=digest(active);
            if(Arrays.equals(loaded,current))return;
            int count=0;
            for(var service:server.findServices())for(var c:service.findConnectors()){
                if(c.getProtocolHandler() instanceof AbstractHttp11Protocol<?> p && p.isSSLEnabled()){
                    p.reloadSslHostConfigs();
                    count++;
                }
            }
            if(count==0)throw new IllegalStateException("No TLS connector");
            loaded=current;
            log.info("Updated IP certificate loaded without restarting the application.");
        }catch(Exception e){
            log.log(Level.SEVERE,"Unable to reload IP certificate; will retry",e);
        }
    }
    private void check(){
        if(!renewing.compareAndSet(false,true))return;
        try{
            var script=app.resolve("windows/acme.mjs");
            if(!HexFormat.of().formatHex(digest(script)).equals(System.getProperty("adeco.acme.hash")))
                throw new SecurityException("Certificate manager changed");
            var pb=new ProcessBuilder(System.getProperty("adeco.acme.node"),script.toString(),"timer");
            pb.directory(app.toFile()).redirectErrorStream(true);
            pb.redirectOutput(ProcessBuilder.Redirect.appendTo(app.resolve("private/tomcat.log").toFile()));
            pb.environment().keySet().removeIf(k->k.toUpperCase(Locale.ROOT).startsWith("NODE_"));
            var task=pb.start();
            if(task.waitFor()!=0)log.warning("IP certificate check failed. See AdEco-tls/renew.log");
            else log.info("Scheduled IP certificate check finished.");
        }catch(InterruptedException e){Thread.currentThread().interrupt();}
        catch(Exception e){log.log(Level.SEVERE,"Certificate check failed",e);}
        finally{renewing.set(false);}
    }
}
