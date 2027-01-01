import {expand} from './p1-data.mjs'
import {initializeShowcase,initializeAudiences} from './v4-demo.mjs'
import path from 'node:path'
import fs from 'node:fs'
import {pbkdf2Sync} from 'node:crypto'
export function initialize({cfg,qa,sites,prefix,settings,keys,rand,sql,demoPassword}){
const accounts={ads:['admin:ADMIN','advertiser:ADVERTISER','news:PUBLISHER','reels:PUBLISHER'],mall:['merchant:MERCHANT','user:USER','buyer:USER'],news:['reader:USER','user:USER','buyer:USER'],reels:['reviewer:ADMIN','viewer:USER','user:USER','buyer:USER']}
for(const site of sites){
 const name=prefix+site
 const user="'"+name+"'@'127.0.0.1'"
 sql("CREATE DATABASE IF NOT EXISTS "+name+" CHARACTER SET utf8mb4; CREATE USER IF NOT EXISTS "+user+" IDENTIFIED BY '"+settings[site].password+"'; GRANT SELECT,INSERT,UPDATE,DELETE ON `"+name.replaceAll('_','\\_')+"`.* TO "+user+";")
 sql(fs.readFileSync('common/schema.sql','utf8'),keys.root,name)
 if(sql('SELECT COUNT(*) FROM users',keys.root,name)==='0'){
    let seed=''
    if(!qa){
      sql("CREATE TABLE IF NOT EXISTS demo_batches(code VARCHAR(40) PRIMARY KEY,created TIMESTAMP DEFAULT CURRENT_TIMESTAMP)",keys.root,name)
      // Only the transaction that created the accounts may opt this database into demo data.
      seed+="INSERT IGNORE INTO demo_batches(code) VALUES('v4-fresh');\n"
    }
    for(const entry of accounts[site]){
      const [account,role]=entry.split(':'),salt=rand(),hash=pbkdf2Sync(demoPassword,salt,600000,32,'sha256').toString('hex')
      seed+="INSERT INTO users(username,role,salt,pass) VALUES('"+account+"','"+role+"','"+salt+"','"+hash+"');\n"
    }
    sql('START TRANSACTION;\n'+seed+'COMMIT;',keys.root,name)
 }
 const schema=site+'/schema.sql'
 const mark=path.join(cfg,(qa?'qa-':'')+site+'.installed')
 if(fs.existsSync(schema)&&!fs.existsSync(mark)&&sql("SELECT COUNT(*) FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name='"+({ads:'members',mall:'products',news:'news_articles',reels:'short_videos'})[site]+"'",keys.root,name)==='0'){
    sql(fs.readFileSync(schema,'utf8'),keys.root,name)
    fs.writeFileSync(mark,'1')
 }
 if(site==='ads'){
    sql(fs.readFileSync('ads/upgrade.sql','utf8'),keys.root,name)
    if(sql("SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='campaigns' AND column_name='reelsImage'",keys.root,name)==='0')
      sql("ALTER TABLE campaigns ADD COLUMN reelsImage MEDIUMTEXT",keys.root,name)
 }
 if(site!=='ads')sql(fs.readFileSync('common/activity.sql','utf8'),keys.root,name)
 const addColumn=(table,column,definition)=>{
   if(sql("SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='"+table+"' AND column_name='"+column+"'",keys.root,name)==='0')
     sql("ALTER TABLE "+table+" ADD COLUMN "+column+" "+definition,keys.root,name)
 }
 if(site==='mall'){
   sql(fs.readFileSync('mall/p2.sql','utf8'),keys.root,name)
   addColumn('ad_click_visits','verified_request','BIGINT NULL UNIQUE')
   addColumn('local_history','price_cents','BIGINT NULL')
   addColumn('local_history','visits','INT NOT NULL DEFAULT 1')
 }
 if(site==='news'){
   sql(fs.readFileSync('news/editorial.sql','utf8'),keys.root,name)
   addColumn('news_articles','withdrawn','TINYINT NOT NULL DEFAULT 0')
   if(sql("SELECT COUNT(*) FROM users WHERE role='EDITOR'",keys.root,name)==='0'){
     const salt=rand(),hash=pbkdf2Sync(demoPassword,salt,600000,32,'sha256').toString('hex')
     const login=sql("SELECT COUNT(*) FROM users WHERE username='editor'",keys.root,name)==='0'?'editor':'editor_'+rand().slice(0,8)
     sql("INSERT INTO users(username,role,salt,pass) VALUES('"+login+"','EDITOR','"+salt+"','"+hash+"')",keys.root,name)
     console.log('News editor: '+login)
   }
   sql("CREATE TABLE IF NOT EXISTS topic_follows(uid BIGINT NOT NULL, topic VARCHAR(80) NOT NULL, created DATETIME DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY(uid,topic)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4",keys.root,name)
 }
 if(site==='reels'){
   sql(fs.readFileSync('reels/studio.sql','utf8'),keys.root,name)
   sql(fs.readFileSync('reels/library.sql','utf8'),keys.root,name)
   if(sql("SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='video_progress' AND column_name='watched_sec'",keys.root,name)==='0')
     sql("ALTER TABLE video_progress ADD COLUMN watched_sec INT NOT NULL DEFAULT 0",keys.root,name)
   if(sql("SELECT COUNT(*) FROM users WHERE role='ADMIN'",keys.root,name)==='0'){
     const salt=rand(),hash=pbkdf2Sync(demoPassword,salt,600000,32,'sha256').toString('hex')
     // Never promote an existing user who registered the demo name.
     const login=sql("SELECT COUNT(*) FROM users WHERE username='reviewer'",keys.root,name)==='0'?'reviewer':'studio_'+rand().slice(0,8)
     sql("INSERT INTO users(username,role,salt,pass) VALUES('"+login+"','ADMIN','"+salt+"','"+hash+"')",keys.root,name)
     console.log('Video reviewer: '+login)
   }
 }
 if(site==='ads'){
   addColumn('members','kind','VARCHAR(16) NULL')
   addColumn('members','media_type','VARCHAR(32) NULL')
   addColumn('members','creative_format',"VARCHAR(12) NOT NULL DEFAULT 'STANDARD'")
   addColumn('members','publisher_site','VARCHAR(12) NULL')
   addColumn('applications','org_access','TINYINT NOT NULL DEFAULT 0')
   sql(fs.readFileSync('ads/network.sql','utf8'),keys.root,name)
    addColumn('partners','checked_at','DATETIME NULL')
    addColumn('partners','issued_at','DATETIME NULL')
   addColumn('pair_grants','source_site',"VARCHAR(12) NOT NULL DEFAULT 'mall'")
   addColumn('behaviors','occurred_ms','BIGINT NOT NULL DEFAULT 0')
   addColumn('members','share_version','BIGINT NOT NULL DEFAULT 1')
   addColumn('members','product_path','VARCHAR(140) NULL')
   addColumn('slots','layout','VARCHAR(12) NULL')
   addColumn('slots','width_px','INT NULL')
   addColumn('slots','height_px','INT NULL')
   for(const [key,definition] of Object.entries({
     attribution_hash:'CHAR(64)', payer:'VARCHAR(12)', payee:'VARCHAR(12)', share_pct:'INT',
     share_version:'BIGINT', target_hash:'CHAR(64)', unit_cost:'BIGINT'
   }))addColumn('requests',key,definition)
   sql(fs.readFileSync('ads/contracts.sql','utf8'),keys.root,name)
   sql(fs.readFileSync('ads/v3.sql','utf8'),keys.root,name)
   addColumn('integration_log','contract_rule','VARCHAR(4) NULL')
   addColumn('integration_log','contract_field','VARCHAR(40) NULL')
   sql(fs.readFileSync('ads/p2.sql','utf8'),keys.root,name)
   addColumn('identity_requests','source_site',"VARCHAR(12) NOT NULL DEFAULT 'mall'")
   addColumn('requests','freq_key','CHAR(64) NULL')
   addColumn('campaigns','target_policy',"VARCHAR(12) NOT NULL DEFAULT 'AUTO'")
   addColumn('campaigns','review_hash','CHAR(64) NULL')
   addColumn('campaigns','review_field',"VARCHAR(16) NOT NULL DEFAULT ''")
   addColumn('campaigns','previous_id','BIGINT NULL')
   addColumn('campaigns','review_until','DATETIME NULL')
   addColumn('requests','commerce_epoch','CHAR(64) NULL')
   if(sql("SELECT datetime_precision FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='pair_grants' AND column_name='expires'",keys.root,name)==='0')
     sql("ALTER TABLE pair_grants MODIFY expires DATETIME(3) NOT NULL",keys.root,name)
   for(const [column,def] of [['advertiser',"VARCHAR(12) NOT NULL DEFAULT 'mall'"],['landing','VARCHAR(500)']]){
     if(sql("SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='campaigns' AND column_name='"+column+"'",keys.root,name)==='0')
       sql("ALTER TABLE campaigns ADD COLUMN "+column+" "+def,keys.root,name)
   }
   sql(fs.readFileSync('ads/operations.sql','utf8'),keys.root,name)
   for(const migration of ['policy','commerce','privacy','integrity','connect'])
     sql(fs.readFileSync('ads/v4-'+migration+'.sql','utf8'),keys.root,name)
 }
 // Only migrate known demo assets shipped before the JPEG switch.
 const migrations={
  mall:"UPDATE products SET cover_image=REPLACE(cover_image,'.png','.jpg'),gallery_json=REPLACE(gallery_json,'.png','.jpg') WHERE id<=20 AND (cover_image LIKE '/mall/images/prod-%.png' OR cover_image LIKE '/mall/images/news-%.png')",
  ads:"UPDATE campaigns SET image=REPLACE(image,'.png','.jpg') WHERE id<=5 AND image LIKE '/mall/images/prod-%.png'",
  news:"UPDATE news_articles SET cover_image=REPLACE(cover_image,'.png','.jpg') WHERE id<=30 AND cover_image LIKE '/news/images/%.png'",
  reels:"UPDATE short_videos SET poster_url=REPLACE(poster_url,'.png','.jpg'),creator_avatar=REPLACE(creator_avatar,'.png','.jpg') WHERE id<=12 AND poster_url LIKE '/reels/media/poster-%.png'"
 }
 sql(migrations[site],keys.root,name)
 const run=s=>sql(s,keys.root,name)
 if(!qa)run("CREATE TABLE IF NOT EXISTS demo_batches(code VARCHAR(40) PRIMARY KEY,created TIMESTAMP DEFAULT CURRENT_TIMESTAMP)")
 const fresh=!qa&&run("SELECT COUNT(*) FROM demo_batches WHERE code='v4-fresh'")==='1'
 if(site!=='ads'||qa||fresh||run('SELECT EXISTS(SELECT 1 FROM requests)')==='1')expand(site,run,qa)
 if(fresh)initializeShowcase(site,run)
 // Local developer installations may predate the fresh-install flag. Only add isolated examples there.
 if(site==='ads'&&(qa||fresh||prefix==='eco_')){
   if(qa)run("CREATE TABLE IF NOT EXISTS demo_batches(code VARCHAR(40) PRIMARY KEY,created TIMESTAMP DEFAULT CURRENT_TIMESTAMP)")
   initializeAudiences(run)
 }
 console.log('Ready: '+name)
}
}
