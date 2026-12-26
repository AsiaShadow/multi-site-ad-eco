import './project-paths.mjs'
// Reproducible weekly demo history generated from synthetic impressions, not UI constants.
import {spawnSync} from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import {createHash} from 'node:crypto'
const keys=JSON.parse(fs.readFileSync('.runtime/private.json'))
const sql=(query)=>{
 const r=spawnSync(path.join(process.env.ECO_MYSQL||'C:/Program Files/MySQL/MySQL Server 9.6','bin/mysql.exe'),['--no-defaults','--protocol=TCP','-h127.0.0.1','-P18336','-ueco_ads','--default-character-set=utf8mb4','-BN','eco_ads'],{input:query,env:{...process.env,MYSQL_PWD:keys.sites.ads.password},encoding:'utf8',windowsHide:true})
 if(r.status!==0)throw Error(r.stderr)
 return r.stdout.trim()
}
if(sql("SELECT count(*) FROM requests")==='0' && !fs.existsSync('.runtime/demo.seeded')){
 let seq=0,seed=1121
 const probability=()=>{seed=(seed*16807)%2147483647;return seed/2147483647}
 let rows=[],events=[],charges=[]
 const add=(table,cols,arr)=>{
   let statements=''
   for(let i=0;i<arr.length;i+=400)statements+='INSERT INTO '+table+' ('+cols+') VALUES '+arr.slice(i,i+400).join(',')+';\n'
   return statements
 }
 for(const [i,count] of [612,823,720,1139,959,1350,1253,1582,1370,1861,2041,1710,2269,1987].entries()){
    for(let j=0;j<count;j++){
       const id=++seq,day=13-i,site=probability()>.42?'news':'reels',slot=site==='news'?(probability()>.4?'NEWS_FEED':'NEWS_BOTTOM'):'REELS_CARD'
       const p=probability(),c=p<.35?1:p<.65?2:p<.83?3:4
       const date='DATE_SUB(CURDATE(), INTERVAL '+day+' DAY)+INTERVAL '+Math.floor(probability()*(day?86400:24000))+' SECOND'
       const filled=probability()<.92
       const hash=createHash('sha256').update('demo'+id).digest('hex')
       rows.push("("+id+",'"+hash+"',0,'"+site+"','"+slot+"',"+(filled?c:'NULL')+",'历史演示数据',"+date+")")
       if(!filled||probability()<.025)continue
       events.push("("+id+",'DISPLAY',"+date+")")
       const seen=probability()<.66+i*.012
       if(!seen)continue
       events.push("("+id+",'VIEWABLE',"+date+")")
       const clicked=probability()<.043+(.01*(i%4))
       if(clicked)events.push("("+id+",'CLICK',"+date+")")
       if(c>2||clicked){
         let cost=c>2?10000:500000
         charges.push("("+id+","+c+",'"+site+"','"+(c>2?'VIEWABLE':'CLICK')+"',"+cost+","+cost*.8+","+cost*.2+","+date+")")
       }
    }
 }
 sql('START TRANSACTION;\n'+add('requests','id,token_hash,uid,site,slot,campaign,reason,created',rows)+add('events','request_id,kind,created',events)+add('ledger','request_id,campaign,site,kind,amount,income,fee,created',charges)+
 "UPDATE campaigns c SET spent=(SELECT COALESCE(SUM(amount),0) FROM ledger WHERE campaign=c.id); UPDATE members m SET balance=IF(site='mall',balance-(SELECT SUM(amount) FROM ledger),(SELECT SUM(income) FROM ledger WHERE site=m.site)); COMMIT;")
 fs.writeFileSync('.runtime/demo.seeded','1')
 console.log('Created '+seq+' simulated historical ad requests')
}