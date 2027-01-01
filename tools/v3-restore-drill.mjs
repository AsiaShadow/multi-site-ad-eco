// Offline drill. Only the local V3 lab is read; no in-place restore is possible.
import {spawnSync} from 'node:child_process'
import fs from 'node:fs'
import assert from 'node:assert/strict'
import {randomBytes} from 'node:crypto'
const bin=(process.env.ECO_MYSQL||'C:/Program Files/MySQL/MySQL Server 9.6')+'/bin/'
const env={...process.env,MYSQL_PWD:JSON.parse(fs.readFileSync('.runtime/private.json')).root}
const run=(exe,args,input='')=>{
 const r=spawnSync(bin+exe+'.exe',['--no-defaults','--protocol=TCP','-h127.0.0.1','-P18336','-uroot','--default-character-set=utf8mb4',...args],{input,windowsHide:true,env,maxBuffer:256*1024*1024})
 if(r.status!==0)throw Error(exe+' failed '+(r.stderr?.toString().match(/ERROR \d+/)?.[0]||r.status))
 return r.stdout
}
const sql=(q,db)=>run('mysql',['-BN',...(db?[db]:[])],q).toString().trim()
const runId=process.env.ECO_LAB_RUN||''
assert(/^[a-z0-9]{0,8}$/.test(runId))
const result=[]
for(const site of ['ads','mall','news','reels']){
 const from='eco_v3lab'+runId+'_'+site,temp='eco_drill_'+randomBytes(8).toString('hex')
 const dump=run('mysqldump',['--single-transaction','--no-tablespaces','--set-gtid-purged=OFF','--skip-add-drop-table','--hex-blob',from])
 assert(dump.length>1024)
 const tables=sql("SELECT TABLE_NAME FROM information_schema.tables WHERE table_schema=DATABASE() AND TABLE_TYPE='BASE TABLE' ORDER BY TABLE_NAME",from).split(/\r?\n/)
 assert(tables.every(x=>/^\w+$/.test(x)))
 const counts=tables.map(x=>'SELECT COUNT(*) FROM `'+x+'`;').join('\n')
 const expected=sql(counts,from)
 sql('CREATE DATABASE '+temp+' CHARACTER SET utf8mb4')
 try{
  sql(dump,temp)
  assert.equal(sql(counts,temp),expected)
  if(site==='ads'){
    const ledger="SELECT COUNT(*),SUM(amount),SUM(income),SUM(fee),SUM(amount<>income+fee) FROM ledger;SELECT COUNT(*) FROM pair_grants WHERE phase='ACTIVE';SELECT COUNT(*) FROM ad_consents WHERE closed=0;"
    assert.equal(sql(ledger,temp),sql(ledger,from))
    const before=sql('SELECT SUM(balance) FROM members',temp)
    sql("START TRANSACTION; UPDATE members SET balance=0; ROLLBACK;",temp)
    assert.equal(sql('SELECT SUM(balance) FROM members',temp),before)
    const v4=['policy','commerce','privacy','integrity'].map(n=>fs.readFileSync('ads/v4-'+n+'.sql','utf8')).join('\n');
    const access="SELECT site,revision,channel FROM site_policy ORDER BY site; SELECT site,enabled FROM partner_privacy ORDER BY site;"
    const baseline=sql(access,temp)
    sql(v4,temp);sql(v4,temp)
    assert.equal(sql(access,temp),baseline)
    assert.equal(sql(ledger,temp),sql(ledger,from))
    console.log('PASS V4 schema twice, roles, revocations and ledger preserved')
    const migration=fs.readFileSync('ads/p2.sql','utf8')
    // Seed only the disposable copy with an old primary site and two funded children.
    sql("INSERT INTO members(site,name,kind,balance,publisher_site) VALUES ('drillroot','root','PUBLISHER',111,NULL),('drillone','one','PUBLISHER',222,'drillroot'),('drilltwo','two','PUBLISHER',333,'drillroot')",temp)
    const checkWallet=()=>{
      assert.equal(sql("SELECT balance FROM members WHERE site='drillroot'",temp),'666')
      assert.equal(sql("SELECT SUM(balance) FROM members WHERE publisher_site='drillroot'",temp),'0')
      assert.equal(sql("SELECT SUM(amount) FROM wallet_transfers WHERE payee='drillroot' AND applied=1",temp),'555')
    }
    sql(migration,temp)
    checkWallet()
    const after=sql('SELECT SUM(balance) FROM members',temp)
    assert.equal(BigInt(after),BigInt(before)+666n)
    sql(migration,temp)
    checkWallet()
    assert.equal(sql('SELECT SUM(balance) FROM members',temp),after)
  }
  result.push({site,tables:tables.length,rows:expected.split(/\s+/).reduce((n,x)=>n+Number(x),0)})
  console.log('PASS',site,tables.length,'tables')
 }finally{
  assert(/^eco_drill_[0-9a-f]{16}$/.test(temp))
  sql('DROP DATABASE '+temp)
 }
}
fs.writeFileSync(process.argv.includes('--ux')?'.runtime/r8-drill.json':process.argv.includes('--rc')?'.runtime/r7-drill.json':process.argv.includes('--insights')?'.runtime/r5-drill.json':'.runtime/r3-drill.json',JSON.stringify(result))
