// Read-only, loopback-only proof of the scenarios shipped inside the actual Windows installer.
import assert from 'node:assert/strict'
import path from 'node:path'
import fs from 'node:fs'
import {spawnSync} from 'node:child_process'
const base=path.resolve(process.argv[2])
assert(path.dirname(base)===path.resolve('.runtime')&&/^ws-ab-[a-z0-9]{3,14}$/.test(path.basename(base)))
const fresh=process.argv.includes('--fresh')
const marker=path.join(base,'proof','demo-initial.json'),result={}
const read=f=>JSON.parse(fs.readFileSync(f,'utf8').replace(/^\uFEFF/,''))
const sites=['ads','mall','news','reels']
const tables={
 ads:{demo_profiles:1500,demo_profile_events:34843,demo_profile_matches:10000,campaigns:65,requests:14400,events:22588,ledger:4823,traffic_cases:16,site_intakes:2},
 mall:{products:100,cart_items:6,favorites:20,demo_orders:16,local_history:56},
 news:{news_articles:60,news_submissions:5,news_bookmarks:20,local_history:48},
 reels:{short_videos:60,video_progress:48,submissions:8,studio_appeals:1,video_reports:1,watch_later:9}
}
for(const [i,site] of sites.entries()){
 const side=path.join(base,i?'B':'A'),folder=path.join(side,site,'private')
 const {installed,root,bind,config,tlsMode}=read(path.join(folder,'state.json'))
 assert(installed&&bind==='127.0.0.1'&&config.prefix==='eco_v4_')
 assert.equal(config.publicOrigin,'https://'+(i&&tlsMode!=='loopback-acme'?'localhost':'127.0.0.1')+':'+(18443+i))
 const cli=path.join(side,'AdEco-runtime/mysql-e799c423e1df/bin/mysql.exe')
 const columns=Object.keys(tables[site])
 const check=site==='ads'?`
 SELECT COUNT(*) FROM ledger WHERE amount<>income+fee;
 SELECT COUNT(*) FROM campaigns c WHERE c.spent<>(SELECT COALESCE(SUM(l.amount),0) FROM ledger l WHERE l.campaign=c.id);
 SELECT COUNT(*) FROM ledger l JOIN traffic_cases t ON t.request_id=l.request_id WHERE t.phase<>'RELEASED';
 SELECT COUNT(*) FROM ledger l WHERE NOT EXISTS(SELECT 1 FROM events e WHERE e.request_id=l.request_id AND e.kind=l.kind);
 SELECT COUNT(*) FROM members m WHERE m.kind='PUBLISHER' AND m.publisher_site IS NULL AND m.balance<>(SELECT COALESCE(SUM(l.income),0) FROM ledger l JOIN requests r ON r.id=l.request_id WHERE r.payee=m.site);
 SELECT COUNT(*) FROM pair_grants;
 SELECT COUNT(*) FROM ad_consents;
 SELECT COUNT(*) FROM web_choices;
       SELECT COUNT(*) FROM web_auto;
       SELECT COUNT(*) FROM web_auto_tickets;
 SELECT COUNT(*)<>3000 FROM demo_profile_matches WHERE clicked=1;`:''
 const input="SELECT @@server_uuid;\nSELECT COUNT(*) FROM demo_batches WHERE code='v4-web-showcase';\nSELECT "+columns.map(k=>'(SELECT COUNT(*) FROM '+k+')').join(',')+';\n'+check
 const r=spawnSync(cli,['--no-defaults','--protocol=TCP','-h127.0.0.1','-P'+config.mysqlPort,'-uroot','--connect-timeout=4','-BN',config.prefix+site],{input,encoding:'utf8',env:{...process.env,MYSQL_PWD:root},windowsHide:true})
 assert.equal(r.status,0)
 const [uuid,runs,counts,...failures]=r.stdout.trim().split(/\r?\n/)
 assert(uuid&&fs.readFileSync(path.join(folder,'data/auto.cnf'),'utf8').includes(uuid))
 assert.equal(runs,'1');assert(failures.every(x=>x==='0'),site+' inconsistent totals '+failures)
 result[site]=Object.fromEntries(counts.split('\t').map((n,i)=>[columns[i],Number(n)]))
 for(const [table,value] of Object.entries(tables[site])){
    if(fresh)assert.equal(result[site][table],value,site+'.'+table)
    else assert(result[site][table]>=value)
 }
 console.log('PASS',site,JSON.stringify(result[site]),'one verified seed batch')
}
if(fresh){
 if(fs.existsSync(marker))assert.deepEqual(result,read(marker))
 else fs.writeFileSync(marker,JSON.stringify(result))
}
console.log('PASS balances, paid-only ledger, zero fabricated grants and no duplicate demo imports')
