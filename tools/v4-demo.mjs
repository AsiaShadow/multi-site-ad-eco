// Synthetic scenarios for a newly-created demo database. Never backfill a user's existing deployment.
// All counts and balances come from actual business tables. No grant, credential, cookie or visitor ID is seeded.
const marker='v4-web-showcase'
export function initializeShowcase(site,exec){
 if(exec("SELECT COUNT(*) FROM demo_batches WHERE code='v4-fresh'")==='0')return
 if(exec("SELECT COUNT(*) FROM demo_batches WHERE code='"+marker+"'")==='1')return
 const [prepare,statements]=site==='ads'?ads():['',({mall,news,reels})[site]()]
 exec(prepare+'\nSTART TRANSACTION;\nINSERT INTO demo_batches(code) VALUES(\''+marker+'\');\n'+statements+'\nCOMMIT;')
 console.log('Demo scenarios ready: '+site)
}


// Separate, deterministic sample data. Neither guest cookies nor paired identities are imported.
// The seed ages let the console replay a seven-day window even after a long deployment.
export function initializeAudiences(run){
 const marker='v4-audience-v1'
 if(run("SELECT COUNT(*) FROM demo_batches WHERE code='"+marker+"'")==='1')return
 const scenes=[
  ['同款重访 · 降噪耳机','PRODUCT',2],['类目探索 · 影像摄影','CATEGORY',3],
  ['购物车未付款 · 跑鞋','CART',1],['购买后抑制 · 耳机','PURCHASE',2],
  ['拒绝个性化 · 仅语境','DENIED',3],['同站自动推荐 · 相机','SAME_SITE',3],
  ['主动撤回 · 停止推荐','REVOKED',2],['重复高频 · 待复核','RISK',2],
  ['授权到期 · 已失效','EXPIRED',4]
 ]
 const topics=['跑步装备','音频设备','摄影器材','户外露营']
 const categories=['sports','audio','camera','outdoor']
 const rows=[]
 for(let id=1;id<=1500;id++){
  const main=(id*13+Math.floor(id/11))%8+1
  const sample=scenes[id-1]
  const scenario=sample?.[1]||(id<=108?'EXPIRED':id<=187?'REVOKED':id<=228?'DENIED':['PRODUCT','CATEGORY','CART','PURCHASE','SAME_SITE','PRODUCT','CART','CATEGORY'][id%8])
  const state=({EXPIRED:'EXPIRED',REVOKED:'REVOKED',DENIED:'NEW'})[scenario]||'ACTIVE'
  const title=sample?.[0]||(topics[(main-1)%4]+' · 样本 '+String(id).padStart(4,'0'))
  rows.push("("+id+",'"+title+"','"+(id%3===0?'reels':'news')+"','"+scenario+"','"+state+"','"+state+"',NOW(3)-INTERVAL 7 DAY)")
 }
 const sampleEvents=[]
 const add=(id,product,kind,...ages)=>ages.forEach(age=>sampleEvents.push("("+id+","+product+",'"+categories[(product-1)%4]+"','"+kind+"',NOW(3)-INTERVAL "+age+" MINUTE,"+age+")"))
 add(1,3,'VIEW',4080,3020);add(1,2,'VIEW',2560,1650,178,90,6);add(1,2,'FAVORITE',65)
 add(2,3,'VIEW',8900,5100,300);add(2,7,'VIEW',250,60)
 add(3,1,'VIEW',4030,3870,120);add(3,1,'FAVORITE',110);add(3,1,'CART',50)
 add(4,2,'VIEW',2050);add(4,2,'CART',1810);add(4,2,'PURCHASE',540)
 add(6,3,'VIEW',5600,18);add(6,7,'VIEW',150)
 add(7,2,'VIEW',4200,3850)
 add(8,2,'VIEW',...Array.from({length:15},(_,i)=>1+(i%4)))
 add(9,4,'VIEW',8500,6200)
 const series=Array.from({length:24},(_,i)=>'('+i+')').join(',')
 run(`
 CREATE TEMPORARY TABLE demo_positions(pos INT PRIMARY KEY);
 INSERT INTO demo_positions VALUES ${series};
 START TRANSACTION;
 INSERT INTO demo_batches(code) VALUES('${marker}');
 INSERT INTO demo_profiles(id,label,site,scenario,state,seed_state,created) VALUES ${rows.join(',')};
 INSERT INTO demo_profile_events(profile_id,product_id,category,kind,created,seed_age) VALUES ${sampleEvents.join(',')};
 INSERT INTO demo_profile_events(profile_id,product_id,category,kind,created,seed_age)
 SELECT id,pid,ELT(1+MOD(pid-1,4),'sports','audio','camera','outdoor'),kind,NOW(3)-INTERVAL age MINUTE,age
 FROM (
   SELECT id,1+MOD(main-1+CASE WHEN pos<12 THEN pos WHEN pos=20 THEN 1 WHEN pos=21 THEN 3
      WHEN pos=22 AND scenario NOT IN ('CART','PURCHASE') THEN 2
      WHEN pos=23 AND scenario<>'PURCHASE' THEN IF(id%3=0,3,4) ELSE 0 END,8) pid,
     CASE WHEN pos<19 THEN 'VIEW' WHEN pos=19 OR pos=20 THEN 'FAVORITE'
       WHEN pos=23 AND (scenario='PURCHASE' OR id%3=0) THEN 'PURCHASE'
       WHEN pos IN (21,22) THEN 'CART'
       WHEN pos=23 AND id%2=0 THEN 'FAVORITE' ELSE 'VIEW' END kind,
     (23-pos)*420+MOD(CRC32(CONCAT('sample/',id,'/',pos)),409)+1 age
   FROM (SELECT id,scenario,MOD(id*13+FLOOR(id/11),8)+1 main FROM demo_profiles WHERE id>9 AND state<>'NEW') p
   CROSS JOIN demo_positions
 ) x;
 INSERT INTO demo_profile_matches(profile_id,site,product_id,reason,clicked,seed_age)
 SELECT id,site,CASE WHEN state<>'ACTIVE' OR scenario='RISK' THEN 4
       WHEN scenario IN ('CATEGORY','PURCHASE') THEN 1+MOD(main+3,8) ELSE main END,
   CASE WHEN state<>'ACTIVE' OR scenario='RISK' THEN 'CONTEXT'
        WHEN scenario IN ('CATEGORY','PURCHASE') THEN 'LINKED_CATEGORY' ELSE 'LINKED_PRODUCT' END,
   IF(MOD(n*3917,10000)<3000,1,0),1+MOD(CRC32(CONCAT('match/',n)),10070)
 FROM (
   SELECT p.id,p.site,p.scenario,p.state,pos*1500+p.id-1 n,
      CASE WHEN p.id<=9 THEN ELT(p.id,2,3,1,2,3,3,2,2,4)+0 ELSE MOD(p.id*13+FLOOR(p.id/11),8)+1 END main
   FROM demo_profiles p CROSS JOIN demo_positions WHERE pos*1500+p.id<=10000
 ) m;
 COMMIT;
 DROP TEMPORARY TABLE demo_positions;
 `)
}

function ads(){
 const plans=[
  [5,'sports','prod-5-watch','跑出自己的节奏 · 双频定位腕表','APPROVED'],
  [6,'audio','prod-6-earbuds','AirBuds · 把安静带上地铁','APPROVED'],
  [7,'camera','prod-7-lens','一支镜头的周末走读 · 35mm 定焦','APPROVED'],
  [8,'outdoor','prod-8-backpack','沿山脊出发 · 45L 徒步背包','APPROVED'],
  [9,'sports','prod-1-shoe','从公路到山野 · 雨季越野训练','PENDING'],
  [12,'audio','prod-2-headphone','小空间里的双声道 · 桌面试听季','PENDING'],
  [16,'camera','prod-7-lens','日出前的第一张照片 · 轻量三脚架','PENDING'],
  [18,'outdoor','prod-4-tent','营地灯下的夜读时光','PENDING'],
  [10,'sports','prod-5-watch','夜间开跑 · 反光训练装备','REJECTED'],
  [13,'audio','prod-6-earbuds','水下也能听 · 开放式运动耳机','REJECTED'],
  [17,'camera','prod-3-camera','带着复古相机来一趟慢旅行','PAUSED'],
  [19,'outdoor','prod-8-backpack','春季山野 · 轻量睡袋体验','PAUSED']
 ]
 const extra=plans.map(([id,cat,img,title,status],i)=>{
   const reason=status==='REJECTED'?'素材与所选商品不一致，请更换后重新提交':status==='PAUSED'?'阶段活动已结束':''
   return "('mall','v4-show-"+id+"',"+id+",'"+cat+"','"+title+"','/mall/images/"+img+".jpg','"+(i%2?'VCPM':'CPC')+"',"+(i%2?14000000:420000)+",900000000,100000000,'"+status+"','"+reason+"',NOW()-INTERVAL "+(status==='PENDING'?1:32)+" DAY)"
 }).join(',\n')
 // Offset the newest requests so installation never creates live event capabilities or triggers a burst limit.
 const series=Array.from({length:600},(_,i)=>'('+i+')').join(',')
 const days=Array.from({length:14},(_,i)=>'('+i+')').join(',')
 return [`
 CREATE TEMPORARY TABLE demo_index(n INT PRIMARY KEY);
 CREATE TEMPORARY TABLE demo_days(d INT PRIMARY KEY);
 CREATE TEMPORARY TABLE demo_stream(n INT PRIMARY KEY, ref CHAR(64) UNIQUE, site VARCHAR(12), slot VARCHAR(32),
   campaign BIGINT, stage INT, risk VARCHAR(12), sent DATETIME(3));`,`
 INSERT INTO campaigns(advertiser,requestId,productId,category,title,image,mode,price,budget,daily,status,reason,created) VALUES ${extra};
 UPDATE campaigns SET created=NOW()-INTERVAL 32 DAY WHERE requestId IN ('shoe','audio','camera','outdoor');
 INSERT INTO ad_reviews(campaign,advertiser,reviewer,decision,reason,title,landing,fingerprint,created)
 SELECT id,advertiser,1,status,reason,title,landing,SHA2(CONCAT('sample|',requestId),256),created+INTERVAL 1 HOUR
 FROM campaigns WHERE advertiser='mall' AND status IN ('APPROVED','REJECTED');
 INSERT INTO demo_index VALUES ${series};
 INSERT INTO demo_days VALUES ${days};
 INSERT INTO demo_stream
 SELECT n, SHA2(CONCAT(UUID(),RAND(),n),256), IF(place=2,'reels','news'),
   ELT(place+1,'NEWS_FEED','NEWS_BOTTOM','REELS_CARD'), c.id,
   IF(n<16,3,CASE WHEN chance<8 THEN 0 WHEN chance<32 THEN 1 WHEN chance<95 THEN 2 ELSE 3 END),
   IF(n<16,ELT(1+MOD(n DIV 4,4),'HELD','APPEALED','INVALID','RELEASED'),NULL),
   NOW(3)-INTERVAL (1800+offset_sec) SECOND
 FROM (
   SELECT d*600+n n,MOD(CRC32(CONCAT('where',d,'-',n)),3) place,
     MOD(CRC32(CONCAT('rate',d,'-',n)),100) chance,
     d*86400+IF(n<16 AND d=0,n*120,MOD(CRC32(CONCAT('time',d,'-',n)),84600)) offset_sec
   FROM demo_index CROSS JOIN demo_days
 ) x JOIN campaigns c ON c.requestId=ELT(1+MOD(n,8),'shoe','audio','camera','outdoor','v4-show-5','v4-show-6','v4-show-7','v4-show-8');
 INSERT INTO requests(token_hash,site,slot,campaign,reason,payer,payee,share_pct,share_version,unit_cost,target_hash,created)
 SELECT s.ref,s.site,s.slot,IF(s.stage=0,NULL,c.id),IF(s.risk IN ('HELD','APPEALED'),'异常流量，待复核',
   IF(s.stage=0,'NO_FILL',IF(MOD(s.n,3)=0,'GENERAL','CONTEXT'))),IF(s.stage=0,NULL,'mall'),s.site,m.share,m.share_version,
   IF(s.stage=0,NULL,IF(c.mode='CPC',c.price,c.price DIV 1000)),IF(s.stage=0,NULL,SHA2(CONCAT('|',c.productId),256)),s.sent
 FROM demo_stream s JOIN campaigns c ON c.id=s.campaign JOIN members m ON m.site=s.site ORDER BY s.sent;
 INSERT INTO match_diagnostics SELECT r.id,'NONE',0,'NO_PROOF' FROM requests r JOIN demo_stream s ON r.token_hash=s.ref;
 INSERT INTO events(request_id,kind,created)
 SELECT r.id,e.kind,s.sent+INTERVAL e.lag_ms MICROSECOND FROM requests r JOIN demo_stream s ON s.ref=r.token_hash
 JOIN (SELECT 1 step,'DISPLAY' kind,100000 lag_ms UNION ALL SELECT 2,'VIEWABLE',1500000 UNION ALL SELECT 3,'CLICK',3800000) e ON s.stage>=e.step;
 INSERT INTO traffic_cases(request_id,site,campaign,kind,amount,reason,phase,appeal,reply,created,reviewed)
 SELECT r.id,s.site,s.campaign,IF(c.mode='CPC','CLICK','VIEWABLE'),r.unit_cost,
   IF(c.mode='CPC','同一来源短时密集点击 · 演示样本','广告位短时集中曝光 · 演示样本'),s.risk,
   IF(s.risk='APPEALED','线下活动集中访问，请核对活动时段的展示和点击。',NULL),
   CASE s.risk WHEN 'INVALID' THEN '复核确认重复访问，不计费。' WHEN 'RELEASED' THEN '已核对活动时段，允许结算。' ELSE NULL END,
   s.sent+INTERVAL 4 SECOND,IF(s.risk IN ('INVALID','RELEASED'),s.sent+INTERVAL 10 MINUTE,NULL)
 FROM requests r JOIN demo_stream s ON s.ref=r.token_hash JOIN campaigns c ON c.id=s.campaign WHERE s.risk IS NOT NULL;
 INSERT INTO traffic_history(request_id,revision,actor,side,action,note,created)
 SELECT t.request_id,2,IF(t.phase='APPEALED',m.owner_id,1),IF(t.phase='APPEALED','PUBLISHER','ADMIN'),
 t.phase,COALESCE(t.appeal,t.reply),COALESCE(t.reviewed,t.created+INTERVAL 3 MINUTE)
 FROM traffic_cases t JOIN members m ON m.site=t.site JOIN requests r ON r.id=t.request_id JOIN demo_stream s ON s.ref=r.token_hash WHERE t.phase<>'HELD';
 INSERT INTO ledger(request_id,campaign,site,kind,amount,income,fee,created)
 SELECT r.id,c.id,r.site,e.kind,r.unit_cost,r.unit_cost*r.share_pct DIV 100,r.unit_cost-(r.unit_cost*r.share_pct DIV 100),IFNULL(t.reviewed,e.created)
 FROM requests r JOIN demo_stream s ON r.token_hash=s.ref JOIN campaigns c ON c.id=r.campaign
 JOIN events e ON e.request_id=r.id AND e.kind=IF(c.mode='CPC','CLICK','VIEWABLE')
 LEFT JOIN traffic_cases t ON t.request_id=r.id WHERE t.phase IS NULL OR t.phase='RELEASED';
 INSERT INTO billing_samples(request_id,site,slot,media_type,event_kind,recent_events,threshold_used,rule_revision,stopped,created)
 SELECT r.id,r.site,r.slot,m.media_type,e.kind,IF(s.risk IS NOT NULL,IF(c.mode='CPC',9,68),1+MOD(s.n,4)),
   IF(c.mode='CPC',6,60),0,0,e.created
 FROM requests r JOIN demo_stream s ON r.token_hash=s.ref JOIN campaigns c ON c.id=r.campaign
 JOIN members m ON m.site=r.site JOIN events e ON e.request_id=r.id AND e.kind=IF(c.mode='CPC','CLICK','VIEWABLE');
 UPDATE campaigns c SET spent=(SELECT COALESCE(SUM(l.amount),0) FROM ledger l WHERE l.campaign=c.id) WHERE c.advertiser='mall';
 UPDATE members SET balance=balance-(SELECT SUM(spent) FROM campaigns WHERE advertiser='mall') WHERE site='mall';
 UPDATE members m SET balance=balance+(SELECT COALESCE(SUM(l.income),0) FROM ledger l WHERE l.site=m.site) WHERE site IN ('news','reels');
 INSERT INTO site_intakes(uid,publisher,site,name,origin,media_type,creative_format,note,challenge,receipt_hash,status,reason,created,reviewed,reviewer) VALUES
 (3,'news','journalday','城市漫步日记','https://journalday.example.invalid','社区','STANDARD','演示申请，保留用于审核流程展示。',HEX(RANDOM_BYTES(32)),SHA2(UUID(),256),'PENDING','',NOW()-INTERVAL 2 HOUR,NULL,NULL),
 (4,'reels','lensweekly','镜头周刊视频号','https://lensweekly.example.invalid','视频','VERTICAL','演示申请，展示未完成归属验证时的退回流程。',HEX(RANDOM_BYTES(32)),SHA2(UUID(),256),'REJECTED','尚未放置归属验证文件，请完成核验后重提。',NOW()-INTERVAL 1 DAY,NOW()-INTERVAL 2 HOUR,1);
 `]
}

function mall(){
 return `
 INSERT INTO favorites(user_id,product_id,created_at)
 SELECT u.id,p.id,NOW()-INTERVAL p.id HOUR FROM users u JOIN products p ON p.id IN (1,3,6,9,10,14,17,21,23,31) WHERE u.username IN ('buyer','user');
 INSERT INTO cart_items(user_id,product_id,spec_label,quantity)
 SELECT u.id,p.id,CONCAT(p.specs_json->>'$[0].name',' ',p.specs_json->>'$[0].values[0]'),IF(p.id=6,2,1)
 FROM users u JOIN products p ON p.id IN (1,6,8) WHERE u.username IN ('buyer','user');
 INSERT INTO local_history(uid,item,day_seen,position_sec,visited,price_cents,visits)
 SELECT u.id,p.id,DATE(NOW()-INTERVAL (p.id*4) HOUR),0,NOW()-INTERVAL (p.id*4) HOUR,
 p.price_cents+IF(MOD(p.id,4)=0,3000,0),1+MOD(p.id,3)
 FROM users u JOIN products p ON p.id BETWEEN 1 AND 28 WHERE u.username IN ('buyer','user');
 INSERT INTO demo_orders(receipt,uid,cents,products,shared,created)
 SELECT CONCAT('D4',LPAD(u.id,4,'0'),LPAD(p.id,10,'0')),u.id,p.price_cents,1,0,NOW()-INTERVAL (p.id*13) HOUR
 FROM users u JOIN products p ON p.id IN (2,4,5,7,11,13,15,20) WHERE u.username IN ('buyer','user');
 INSERT INTO demo_order_lines(receipt,line_no,product_id,title,spec_label,quantity,price_cents)
 SELECT o.receipt,1,p.id,p.title,CONCAT(p.specs_json->>'$[0].name',' ',p.specs_json->>'$[0].values[0]'),1,p.price_cents
 FROM demo_orders o JOIN products p ON p.id=CAST(RIGHT(o.receipt,10) AS UNSIGNED) WHERE o.receipt LIKE 'D4%';
 `
}

function news(){
 const pitches=[
  ['sports','沿河跑道的清晨，跑团试行分速出发','周六清晨，三个配速小组相隔五分钟从桥下出发。','一条两公里的环线，起点设在水站旁。领跑员举着手写的配速牌，把连续跑和跑走结合的队伍分开。完成一圈后，队员回到原点再决定是否加练。','PENDING'],
  ['camera','最后一班电车经过时，街角亮了','我们跟着摄影社走了三条街，记录同一扇橱窗在天色转暗时的变化。','傍晚的逆光很快退去，路口的霓虹灯把车窗染成橙色。几位摄影爱好者在安全的人行道上固定机位，每隔五分钟记录一次。同一块玻璃，先映出天空，最后只剩室内的书架。','PENDING'],
  ['outdoor','营地收帐之后，草地留下了什么','志愿者在周末活动后重新走了一遍营位，发现最容易遗漏的是细小的扎带。','离开前，大家将天幕平铺，四角的地钉用布袋清点。志愿者用木夹收起草叶间的扎带，沿进场路线又走了一次。下一次，他们计划把清点卡放在器材箱的内盖上。','PENDING'],
  ['audio','一副耳机，三段城市通勤','从地下车站到步行街，同样的录音在不同位置听起来很不一样。','这次走访选择相同音量和同一段播客，在站厅、车厢和广场各记录三分钟。受访者更在意语音是否清楚。补访名单和采访时段仍需编辑核对。','REJECTED'],
  ['camera','老街暗房的周日开放日','摄影社招募新成员，准备公开一组从底片到相纸的工作记录。','计划采访两位常驻志愿者，补充开放时段、预约方式和设备清单。稿件将以第一次冲洗照片的体验为主线。','DRAFT']
 ]
 const rows=pitches.map(([cat,title,summary,content,state],i)=>{
  const rejected=state==='REJECTED',draft=state==='DRAFT'
  return "(1,'reader','读者来稿','"+cat+"','"+title+"','"+summary+"','"+content+"','/news/images/news-"+cat+".jpg','城市观察,周末',2,'"+state+"',"+(rejected?"2,'请补充采访时段和信息来源。',4,'editor'":"1,'',0,''")+","+(draft?"NULL":"NOW()-INTERVAL "+(i+2)+" HOUR")+","+(rejected?"NOW()-INTERVAL 1 HOUR":"NULL")+",NOW()-INTERVAL "+(i+3)+" HOUR,NOW()-INTERVAL "+(i+1)+" HOUR)"
 }).join(',\n')
 return `
 INSERT INTO news_submissions(author_id,author_name,source_name,channel,title,summary,content,cover_image,tags,read_minutes,status,version,review_note,reviewer_id,reviewer_name,submitted_at,reviewed_at,created_at,updated_at) VALUES ${rows};
 INSERT INTO news_editorial_logs(submission_id,actor_id,actor_role,action,version,note,created_at)
 SELECT id,author_id,'USER','SUBMIT',1,'首次提交审核',submitted_at FROM news_submissions WHERE submitted_at IS NOT NULL;
 INSERT INTO news_editorial_logs(submission_id,actor_id,actor_role,action,version,note,created_at)
 SELECT id,reviewer_id,'EDITOR','REJECT',version,review_note,reviewed_at FROM news_submissions WHERE status='REJECTED';
 INSERT INTO news_bookmarks(user_id,article_id,created_at)
 SELECT u.id,a.id,NOW()-INTERVAL a.id HOUR FROM users u JOIN news_articles a ON a.id BETWEEN 3 AND 12 WHERE u.username IN ('reader','user');
 INSERT INTO news_likes(user_id,article_id) SELECT 1,id FROM news_articles WHERE id IN (1,2,4,7,9,10,18);
 INSERT INTO local_history(uid,item,day_seen,position_sec,visited)
 SELECT u.id,a.id,DATE(NOW()-INTERVAL (a.id*3) HOUR),0,NOW()-INTERVAL (a.id*3) HOUR
 FROM users u JOIN news_articles a ON a.id BETWEEN 1 AND 24 WHERE u.username IN ('reader','user');
 INSERT INTO topic_follows(uid,topic) SELECT DISTINCT 1,SUBSTRING_INDEX(tags,',',1) FROM news_articles WHERE id IN (1,5,8,12,17) AND tags<>'';
 `
}

function reels(){
 return `
 INSERT INTO video_likes(user_id,video_id) SELECT 2,id FROM short_videos WHERE id IN (1,4,8,9,14,24,26,27);
 INSERT INTO video_bookmarks(user_id,video_id) SELECT 2,id FROM short_videos WHERE id IN (2,3,5,8,9,10,11,13,16,23);
 INSERT INTO video_progress(user_id,video_id,position_sec,watched_sec,updated_at)
 SELECT u.id,v.id,LEAST(2+MOD(v.id,11),v.duration_sec-1),LEAST(2+MOD(v.id,11),v.duration_sec-1),NOW()-INTERVAL (v.id*3) HOUR
 FROM users u JOIN short_videos v ON v.id BETWEEN 1 AND 24 WHERE u.username IN ('viewer','user');
 INSERT INTO local_history(uid,item,day_seen,position_sec,visited)
 SELECT user_id,video_id,DATE(updated_at),position_sec,updated_at FROM video_progress WHERE user_id IN (2,3);
 INSERT INTO subscriptions(uid,handle) SELECT DISTINCT 2,creator_handle FROM short_videos WHERE id IN (1,3,5,8,11,13,24);
 INSERT INTO watch_later(user_id,video_id) SELECT 2,id FROM short_videos WHERE id IN (1,3,7,8,10,18,21,26,32);
 INSERT INTO studio_drafts(creator,title,category,description,tags,duration_sec,original) VALUES
 (2,'跟拍手记 · 天亮前的海堤','camera','准备补拍逆光下的剪影，以三种焦段完成衔接。','海堤,清晨',15,1),
 (2,'一周三次的跑步计划','sports','配速与恢复的第一周记录，等待补充训练画面。','训练,日记',15,1);
 INSERT INTO short_videos(category,title,description,creator_name,creator_handle,creator_avatar,video_url,poster_url,duration_sec,tags,created_at)
 SELECT category,CONCAT('创作练习 · ',LEFT(title,88)),description,'viewer','@viewer',creator_avatar,video_url,poster_url,duration_sec,tags,NOW()-INTERVAL id HOUR
 FROM short_videos WHERE id IN (13,17,23,24,33,38,43,45) ORDER BY id;
 INSERT INTO submissions(video,creator,version,status,file_key,note,updated)
 SELECT id,2,IF(k<4,1,2),ELT(k,'PENDING','PENDING','PENDING','REJECTED','REJECTED','PUBLIC','PUBLIC','OFFLINE'),
  SHA2(UUID(),256),CASE WHEN k IN (4,5) THEN '请补充素材来源，并核对字幕与画面时间。' WHEN k=8 THEN '需补充拍摄授权说明。' ELSE '' END,created_at+INTERVAL 1 HOUR
 FROM (SELECT id,created_at,ROW_NUMBER() OVER (ORDER BY id) k FROM short_videos WHERE creator_handle='@viewer' AND title LIKE '创作练习 · %') v;
 INSERT INTO moderation_log(video,actor,version,status,note,file_key,created)
 SELECT video,creator,1,'PENDING','提交审核',file_key,updated-INTERVAL 1 HOUR FROM submissions WHERE creator=2;
 INSERT INTO moderation_log(video,actor,version,status,note,file_key,created)
 SELECT video,1,version,status,note,file_key,updated FROM submissions WHERE creator=2 AND version=2;
 INSERT INTO studio_appeals(video,creator,version,source_status,reason)
 SELECT video,creator,version,status,'已补充拍摄和剪辑的来源说明，请编辑重新核对。' FROM submissions WHERE creator=2 AND status='REJECTED' ORDER BY video LIMIT 1;
 INSERT INTO video_reports(video,reporter,reason)
 SELECT video,3,'片尾的说明和正文用词有出入，请核查。' FROM submissions WHERE status='PUBLIC' ORDER BY video LIMIT 1;
 `
}
