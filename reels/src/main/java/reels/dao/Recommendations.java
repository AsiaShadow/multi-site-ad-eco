package reels.dao;

import java.util.*;
import java.sql.*;
import reels.model.ShortVideo;

/** Rank only public candidates. No campaign or budget data enters this model. */
public final class Recommendations {
    private final Map<String,Double> interests=new HashMap<>();
    private final Map<Long,Double> quality=new HashMap<>(),freshness=new HashMap<>();
    private final Set<String> following=new HashSet<>();
    private final Set<Long> hidden=new HashSet<>();
    private boolean personal;
    private final Map<Long,Double> repeatPenalty=new HashMap<>();
    // Compare with videos of similar length, smoothing small samples with 20 prior views.
    private record Sample(long id,int bucket,double watched,int viewers){}

    public Recommendations(Connection c,long uid)throws SQLException{
        var samples=new ArrayList<Sample>();
        double[] completed={10,10,10},views={20,20,20};
        try(var p=c.prepareStatement("""
            SELECT v.id,POW(0.5,GREATEST(0,TIMESTAMPDIFF(SECOND,v.created_at,NOW()))/604800) freshness,
            COALESCE(SUM(LEAST(1,p.watched_sec/GREATEST(1,v.duration_sec))),0),COUNT(p.user_id),v.duration_sec
            FROM short_videos v LEFT JOIN local_history h ON h.item=v.id AND h.visited>NOW()-INTERVAL 30 DAY
            LEFT JOIN video_progress p ON p.user_id=h.uid AND p.video_id=h.item LEFT JOIN submissions b ON b.video=v.id WHERE b.status IS NULL OR b.status='PUBLIC' GROUP BY v.id
            """);var rs=p.executeQuery()){
            while(rs.next()){
                freshness.put(rs.getLong(1),rs.getDouble(2));
                int bucket=rs.getInt(5)<=15?0:rs.getInt(5)<=60?1:2;
                var sample=new Sample(rs.getLong(1),bucket,rs.getDouble(3),rs.getInt(4));
                samples.add(sample);completed[bucket]+=sample.watched();views[bucket]+=sample.viewers();
            }
        }
        for(var sample:samples){
            double prior=completed[sample.bucket()]/views[sample.bucket()];
            double lift=(sample.watched()-prior*sample.viewers())/(sample.viewers()+20);
            quality.put(sample.id(),Math.clamp(.5+lift,0,1));
        }
        if(uid<=0)return;
        try(var s=c.prepareStatement("SELECT personalized FROM local_preferences WHERE uid=?")){
            s.setLong(1,uid);try(var r=s.executeQuery()){personal=!r.next()||r.getBoolean(1);}
        }
        try(var s=c.prepareStatement("SELECT handle FROM subscriptions WHERE uid=?")){
            s.setLong(1,uid);try(var r=s.executeQuery()){while(r.next())following.add(r.getString(1));}
        }
        try(var s=c.prepareStatement("SELECT video FROM hidden_videos WHERE uid=?")){
            s.setLong(1,uid);try(var r=s.executeQuery()){while(r.next())hidden.add(r.getLong(1));}
        }
        if(!personal)return;
        try(var s=c.prepareStatement("""
            SELECT h.item, p.watched_sec, t.duration_sec FROM local_history h JOIN short_videos t ON h.item=t.id
            JOIN video_progress p ON p.user_id=h.uid AND p.video_id=t.id
            WHERE h.uid=? AND h.visited>NOW()-INTERVAL 2 DAY
            """)){
            s.setLong(1,uid);
            try(var r=s.executeQuery()){while(r.next()){
                int watched=r.getInt(2),duration=r.getInt(3);
                if(watched>0&&watched>=.85*duration)repeatPenalty.put(r.getLong(1),.32);
                else if(watched>0&&watched<=2&&duration>=10)repeatPenalty.put(r.getLong(1),.12);
            }}
        }
        try(var s=c.prepareStatement("""
            SELECT v.category,SUM(x.points*POW(0.5,TIMESTAMPDIFF(SECOND,x.stamp,NOW())/604800)) FROM (
              SELECT item,CASE WHEN p.watched_sec BETWEEN 1 AND 2 AND duration_sec>=10 THEN -0.5 ELSE 3*LEAST(1,COALESCE(p.watched_sec,0)/GREATEST(1,duration_sec)) END points,visited stamp FROM local_history h JOIN short_videos t ON h.item=t.id LEFT JOIN video_progress p ON p.user_id=h.uid AND p.video_id=h.item WHERE h.uid=?
              UNION ALL SELECT video_id,1,created_at FROM video_likes WHERE user_id=?
              UNION ALL SELECT video_id,2,created_at FROM video_bookmarks WHERE user_id=?
              UNION ALL SELECT video,-4,NOW() FROM hidden_videos WHERE uid=?
            ) x JOIN short_videos v ON v.id=x.item LEFT JOIN submissions b ON b.video=v.id
            WHERE x.stamp>NOW()-INTERVAL 30 DAY AND (b.status IS NULL OR b.status='PUBLIC') GROUP BY v.category
            """)){
            for(int i=1;i<=4;i++)s.setLong(i,uid);
            try(var r=s.executeQuery()){while(r.next())interests.put(r.getString(1),Math.clamp(r.getDouble(2)/10,0,1));}
        }
    }
    private Set<String> topics(ShortVideo v){
        var tags=new HashSet<>(reels.util.Maps.splitTags(v.tags));tags.add(v.category);return tags;
    }
    private double similarity(ShortVideo a,ShortVideo b){
        var x=topics(a);var y=topics(b);var union=new HashSet<>(x);union.addAll(y);x.retainAll(y);
        return (double)x.size()/union.size();
    }
    private double score(ShortVideo v,ShortVideo current){
        double i=interests.getOrDefault(v.category,0d),q=quality.getOrDefault(v.id,.5),f=freshness.getOrDefault(v.id,0d);
        double s=personal&&following.contains(v.creatorHandle)?1:0;
        return (current==null?.45*i+.25*q+.15*f+.15*s:.35*similarity(v,current)+.30*i+.20*q+.10*f+.05*s)-repeatPenalty.getOrDefault(v.id,0d);
    }
    public void rank(List<ShortVideo> list,long related){
        var current=list.stream().filter(v->v.id==related).findFirst().orElse(null);
        list.removeIf(v->hidden.contains(v.id)||v.id==related);
        list.sort(Comparator.<ShortVideo>comparingDouble(v->score(v,current)).reversed().thenComparingLong(v->v.id));
        // Reserve the fifth slot for an unseen recent creator when browsing discovery.
        if(current==null && list.size()>5){
            var heads=new HashSet<String>();
            for(var v:list.subList(0,4))heads.add(v.creatorHandle);
            list.subList(4,list.size()).stream().filter(v->!repeatPenalty.containsKey(v.id)&&!heads.contains(v.creatorHandle)&&freshness.getOrDefault(v.id,0d)>.5)
                .max(Comparator.comparingLong(v->v.id)).ifPresent(v->{list.remove(v);list.add(4,v);});
        }
        var counts=new HashMap<String,Integer>();
        var deferred=new ArrayList<ShortVideo>();
        for(var it=list.iterator();it.hasNext()&&counts.values().stream().mapToInt(x->x).sum()<10;){
            var v=it.next();
            if(counts.getOrDefault(v.creatorHandle,0)>=2){deferred.add(v);it.remove();}
            else counts.merge(v.creatorHandle,1,Integer::sum);
        }
        list.addAll(Math.min(list.size(),10),deferred);
    }
    public void describe(ShortVideo v,Map<String,Object> m){
        boolean subscribed=following.contains(v.creatorHandle);
        m.put("subscribed",subscribed);
        m.put("reason",personal&&subscribed?"来自你的订阅":interests.getOrDefault(v.category,0d)>0?"符合你的近期兴趣":"近期精选");
    }
}
