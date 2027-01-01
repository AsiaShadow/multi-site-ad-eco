// Run only in a disposable local lab. Extract the old ads ZIP and demo-accounts-update.zip
// side by side there. Install ads on 127.0.0.1:25743 before running this regression.
import fs from 'node:fs'
import path from 'node:path'
import https from 'node:https'
import {spawnSync} from 'node:child_process'
import {randomBytes} from 'node:crypto'
import assert from 'node:assert/strict'
import {isDeepStrictEqual as equal} from 'node:util'
import {demoPassword,loginText,passwordHash} from './windows/demo-users.mjs'

const base=fs.realpathSync('.runtime/ws-demo-existing')
assert.equal(base,path.join(fs.realpathSync('.runtime'),'ws-demo-existing'))
const own=path.join(base,'ads'),local=path.join(own,'private')
const file=name=>fs.readFileSync(path.join(local,name),'utf8')
const state=()=>JSON.parse(file('state.json'))
const before=state(),cfg=before.config
assert(before.site==='ads'&&before.bind==='127.0.0.1'&&cfg.publicOrigin==='https://127.0.0.1:25743')
assert(before.installed&&before.accounts.length===4&&before.accounts.every(a=>/^[0-9a-f]{32}$/.test(a.password)))
const ca=file('site-public.cer')
const settings=()=>fs.readFileSync(path.join(own,'config.json'),'utf8')
const connections=()=>['mall','news','reels'].map(id=>file('transfer/'+id+'.join.json'))
const origSettings=settings(),origConnections=connections()
function checkUnchanged(){
  assert(equal({...state(),accounts:undefined},{...before,accounts:undefined}))
  assert(settings()===origSettings&&equal(origConnections,connections())&&ca===file('site-public.cer'))
  assert(file('login.txt')===loginText('ads',state().accounts))
}
function sql(input){
  const client=process.env.ECO_MYSQL||path.join(process.env.ProgramFiles,'MySQL/MySQL Server 9.6')
  const r=spawnSync(path.join(client,'bin/mysql.exe'),['--no-defaults','--protocol=TCP','-h127.0.0.1',
    '-P'+cfg.mysqlPort,'-ueco_v3_ads','-BN','eco_v3_ads'],{input,encoding:'utf8',windowsHide:true,timeout:12000,
    env:{...process.env,MYSQL_PWD:before.db}})
  assert(r.status===0,'fixture SQL failed')
  return r.stdout.trim()
}
const uuid=file('data/auto.cnf').match(/server-uuid\s*=\s*([a-f0-9-]+)/i)?.[1]
assert(uuid&&sql('SELECT @@server_uuid,@@port')===uuid+'\t'+cfg.mysqlPort)
function login(account){
  return new Promise((resolve,reject)=>{
    const req=https.request(cfg.publicOrigin+'/ads/api/login',{ca,method:'POST',
      headers:{'Content-Type':'application/json',Origin:cfg.publicOrigin}},res=>{
      let data=''
      res.on('data',v=>data+=v)
      res.on('end',()=>{
        if(res.statusCode!==200||JSON.parse(data).username!==account.user)return reject(Error('login failed '+account.user))
        resolve()
      })
    })
    req.setTimeout(12000,()=>req.destroy(Error('login timeout')))
    req.on('error',reject)
    req.end(JSON.stringify({username:account.user,password:account.password,remember:false,auto:false}))
  })
}
function patch(name,expectFail=false){
  const result=spawnSync('cmd.exe',['/d','/c',name+'.cmd'],{cwd:path.join(base,'demo-accounts'),encoding:'utf8',
    env:{...process.env,ADECO_NO_PAUSE:'1'},timeout:70000,windowsHide:true})
  console.log(result.stdout.trim())
  if(expectFail)assert(result.status===1&&(result.stdout+result.stderr).includes('手动改动'))
  else assert(result.status===0,'patch command failed')
}
const sample='fixture_'+randomBytes(6).toString('hex')
const salt=randomBytes(32).toString('hex')
const hash=passwordHash({password:randomBytes(24).toString('hex'),salt})
const tok=()=>randomBytes(32).toString('hex')
const original=before.accounts.find(a=>a.user==='admin')
await login(original)
sql("INSERT INTO users(username,role,salt,pass) VALUES('"+sample+"','ADVERTISER','"+salt+"','"+hash+"');"+
  "INSERT INTO devices(token,uid,auto_login,expires) VALUES('"+tok()+"',LAST_INSERT_ID(),0,NOW()+INTERVAL 1 DAY),('"+
  tok()+"',"+original.id+",0,NOW()+INTERVAL 1 DAY)")
const untouched=()=>sql("SELECT COUNT(*) FROM users u JOIN devices d ON u.id=d.uid WHERE u.username='"+sample+
  "' AND u.pass='"+hash+"' AND u.salt='"+salt+"'")==='1'
assert(untouched())
console.log('PASS previous Windows installation and unrelated account fixture')
patch('01-apply')
const migrated=state()
assert(migrated.accounts.every(a=>a.password===demoPassword))
assert(untouched()&&sql('SELECT COUNT(*) FROM devices WHERE uid='+original.id)==='0')
checkUnchanged()
for(const account of migrated.accounts)await login(account)
console.log('PASS four live logins, unaffected registration, separate remember records, keys, config and certificates')
patch('01-apply')
assert(equal(migrated,state()))
patch('02-rollback')
assert(equal(before,state())&&untouched())
checkUnchanged()
await login(original)
console.log('PASS idempotent apply and live rollback')
const snapshot=()=>sql('SELECT id,username,salt,pass FROM users ORDER BY id')
const prior=snapshot()
try{
  sql("UPDATE users SET pass='"+hash+"' WHERE id="+original.id)
  const changed=snapshot()
  patch('01-apply',true)
  assert(changed===snapshot()&&equal(state(),before))
}finally{
  sql("UPDATE users SET pass='"+passwordHash(original)+"' WHERE id="+original.id)
}
assert(prior===snapshot())
console.log('PASS protected a manually modified account without changing any other account')
patch('01-apply')
assert(equal(migrated,state())&&untouched())
checkUnchanged()
await login(migrated.accounts.find(a=>a.user==='admin'))
console.log('PASS reapplied after rollback')
