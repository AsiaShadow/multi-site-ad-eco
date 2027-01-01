// Run against the project-only MySQL port. Fresh random, pre-checked names only.
import {spawnSync} from 'node:child_process'
import {randomBytes} from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import {initialize} from './schema.mjs'
const root=JSON.parse(fs.readFileSync('.runtime/private.json')).root
const mysql=path.join(process.env.ECO_MYSQL||'C:/Program Files/MySQL/MySQL Server 9.6','bin/mysql.exe')
const rand=()=>randomBytes(32).toString('hex')
const prefix='show_'+rand().slice(0,10)+'_'
const sites=['ads','news','mall','reels']
const settings=Object.fromEntries(sites.map(s=>[s,{password:rand(),key:rand()}]))
const cfg=fs.mkdtempSync(path.resolve('.runtime','showcase-check-'))
const sql=(input,pass=root,db='')=>{
 const res=spawnSync(mysql,['--no-defaults','--protocol=TCP','-h127.0.0.1','-P18336','-uroot','--default-character-set=utf8mb4','-BN',...(db?[db]:[])],
    {windowsHide:true,encoding:'utf8',env:{...process.env,MYSQL_PWD:pass},input})
 if(res.status)throw Error((res.stderr||String(res.error)).replace(/[a-f0-9]{32,}/g,'[redacted]').slice(-1000))
 return res.stdout.trim().replaceAll('\r\n','\n')
}
const query=(site,q)=>sql(q,root,prefix+site)
const init=()=>initialize({cfg,qa:false,sites,prefix,settings,keys:{root},rand,sql,demoPassword:rand()})
const snapshot=()=>{
 const counts={ads:['demo_profiles','demo_profile_events','demo_profile_matches','members','campaigns','requests','events','ledger','traffic_cases','billing_samples','site_intakes'],
   mall:['products','cart_items','favorites','demo_orders','demo_order_lines','local_history'],
   news:['news_articles','news_submissions','news_editorial_logs','news_bookmarks','local_history'],
   reels:['short_videos','video_progress','video_bookmarks','watch_later','submissions','studio_drafts','studio_appeals','video_reports']}
 const summary={}
 for(const [site,tables] of Object.entries(counts)){
  const sizes=query(site,'SELECT '+tables.map(t=>'(SELECT COUNT(*) FROM '+t+')').join(',')).split('\t').map(Number)
  summary[site]=Object.fromEntries(tables.map((t,i)=>[t,sizes[i]]))
  assert(sizes.every(n=>n>0),site+' has empty scenario')
 }
 const money=query('ads',`SELECT COUNT(*),SUM(amount),SUM(income),SUM(fee),SUM(amount<>income+fee) FROM ledger;
 SELECT SUM(spent) FROM campaigns;
 SELECT SUM(balance) FROM members WHERE kind='PUBLISHER';
 SELECT COUNT(*) FROM ledger l JOIN traffic_cases t ON l.request_id=t.request_id WHERE t.phase<>'RELEASED';
 SELECT COUNT(*) FROM requests WHERE created>NOW(3);
 SELECT COUNT(*) FROM members m WHERE m.kind='PUBLISHER' AND balance<>(SELECT COALESCE(SUM(l.income),0) FROM ledger l WHERE l.site=m.site);
 SELECT COUNT(*) FROM campaigns c WHERE spent<>(SELECT COALESCE(SUM(l.amount),0) FROM ledger l WHERE l.campaign=c.id);
 SELECT COUNT(*) FROM pair_grants; SELECT COUNT(*) FROM ad_consents; SELECT COUNT(*) FROM partners;
 SELECT COUNT(*) FROM requests WHERE token_hash IS NULL;
 SELECT COUNT(*) FROM ledger l WHERE NOT EXISTS(SELECT 1 FROM events e WHERE e.request_id=l.request_id AND e.kind=l.kind);
 SELECT COUNT(*) FROM ledger WHERE created>NOW();
 SELECT COUNT(*) FROM campaigns WHERE status='APPROVED';
 SELECT COUNT(*) FROM campaigns WHERE status='PENDING';`).split(/\s+/).map(Number)
 const [lines,spent,income,fee,bad,actual,paid,...other]=money
 assert.equal(spent,actual);assert.equal(income,paid);assert.equal(income+fee,spent);assert.equal(bad,0)
 assert.deepEqual(other,[0,0,0,0,0,0,0,0,0,0,8,5])
 const evidence=query('ads',`SELECT COUNT(*) FROM web_choices;
 SELECT COUNT(*) FROM demo_profiles WHERE hidden<>0;
 SELECT COUNT(*) FROM demo_profile_events WHERE created>NOW(3) OR seed_age IS NULL;
 SELECT COUNT(*) FROM demo_profile_matches WHERE clicked=1;
 SELECT COUNT(*) FROM demo_profiles WHERE state='EXPIRED';
 SELECT COUNT(*) FROM demo_profiles WHERE state='REVOKED';
 SELECT COUNT(DISTINCT p.id,e.category) FROM demo_profiles p JOIN demo_profile_events e ON p.id=e.profile_id AND p.state='ACTIVE';`).split(/\s+/).map(Number)
 assert.equal(summary.ads.demo_profiles,1500)
 assert.equal(summary.ads.demo_profile_matches,10000)
 assert.equal(summary.ads.demo_profile_events,34843)
 assert.deepEqual(evidence.slice(0,6),[0,0,0,3000,100,80])
 assert(evidence[6]>=5000)
 summary.audiences={activeInterests:evidence[6],events:Object.fromEntries(query('ads','SELECT kind,COUNT(*) FROM demo_profile_events GROUP BY kind').split('\n').map(row=>row.split('\t')))}
 for(const [k,min] of Object.entries({VIEW:25000,FAVORITE:3000,CART:2000,PURCHASE:500}))assert(+summary.audiences.events[k]>=min,k)
 assert.equal(summary.ads.requests,14400)
 assert(lines>2000&&summary.mall.products>=100&&summary.reels.short_videos>=52&&summary.news.news_articles>=60)
 summary.totals={spent,income,fee}
 return summary
}
const names=sites.map(s=>prefix+s)
assert.equal(sql("SELECT COUNT(*) FROM information_schema.schemata WHERE LEFT(schema_name,"+prefix.length+")='"+prefix+"'; SELECT COUNT(*) FROM mysql.user WHERE LEFT(user,"+prefix.length+")='"+prefix+"'"),'0\n0')
try{
 init()
 const first=snapshot()
 console.log(JSON.stringify(first))
 init()
 assert.deepEqual(snapshot(),first)
 console.log('PASS fresh demo, money, zero pre-authorizations and idempotent reinstall')
}finally{
 for(const name of names){
   assert(/^show_[a-f0-9]{10}_(ads|mall|news|reels)$/.test(name))
   sql("DROP DATABASE IF EXISTS "+name+"; DROP USER IF EXISTS '"+name+"'@'127.0.0.1';")
 }
 for(const site of sites)fs.rmSync(path.join(cfg,site+'.installed'),{force:true})
 fs.rmdirSync(cfg)
}
