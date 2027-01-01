// This harness deliberately accepts only the loopback lab created by lab.ps1.
// Never output raw state, DB credentials, password hashes or connection grants.
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import https from 'node:https'
import {createHash} from 'node:crypto'
import {spawnSync} from 'node:child_process'
import {demoPassword,roles,checkAccounts} from '../demo-users.mjs'

const [name,phase]=process.argv.slice(2)
assert.match(name,/^ws-upgrade-v4-[0-9]{13}$/)
assert(['baseline','upgraded','restored','mixed'].includes(phase))
const base=path.resolve('.runtime',name)
assert.equal(fs.realpathSync.native(base),base)
assert.equal(fs.readFileSync(path.join(base,'lab.txt'),'utf8'),name)
const digest=v=>createHash('sha256').update(v).digest('hex')
const read=f=>JSON.parse(fs.readFileSync(f,'utf8').replace(/^\uFEFF/,''))
const runtime=path.join(base,'AdEco-runtime')
const mysql=path.join(runtime,fs.readdirSync(runtime).find(d=>/^mysql-[0-9a-f]{12}$/.test(d)),'bin/mysql.exe')
assert.equal(fs.realpathSync.native(mysql),mysql)
const baselineFile=path.join(base,'baseline.json')
const baseline=fs.existsSync(baselineFile)?read(baselineFile):null
if(!baseline)assert.equal(phase,'baseline','Create the V3 snapshot first')
const summary={}
const sites=['ads','mall','news','reels']
const routes={mall:'products',news:'articles',reels:'videos'}
const tables={ads:'campaigns',mall:'products',news:'news_articles',reels:'short_videos'}
const v4Ads=['site_policy','commerce_sites','commerce_intakes','commerce_contact_passes','commerce_affiliations','policy_migrations']
const v4Others=['signal_clock','privacy_choices','privacy_tasks']
for(const [index,id] of sites.entries()){
  const upgraded=phase==='upgraded'||(phase==='mixed'&&!index)
  const expectedVersion=upgraded?'4.0':'3.0'
  const own=path.join(base,id)
  const file=relative=>{
    const target=path.join(own,relative)
    assert.equal(fs.realpathSync.native(target),target)
    return target
  }
  const cfg=read(file('config.json'))
  const state=read(file('private/state.json'))
  assert.equal(cfg.publicOrigin,'https://127.0.0.1:'+(27443+index))
  assert.equal(cfg.prefix,'eco_v3_')
  assert.equal(cfg.browserOrigin,'https://127.0.0.1:27443')
  assert.equal(state.site,id)
  assert.equal(state.bind,'127.0.0.1')
  assert.equal(state.installed,true)
  assert(Number.isInteger(cfg.mysqlPort)&&cfg.mysqlPort>=23360&&cfg.mysqlPort<23760)
  assert.equal(state.config.mysqlPort,cfg.mysqlPort)
  const sql=input=>{
    const result=spawnSync(mysql,['--no-defaults','--protocol=TCP','-h127.0.0.1','-P'+cfg.mysqlPort,
      '-uroot','--connect-timeout=4','--default-character-set=utf8mb4','-BN',cfg.prefix+id],
      {input,env:{...process.env,MYSQL_PWD:state.root},encoding:'utf8',windowsHide:true,timeout:20000})
    assert.equal(result.status,0,id+' MySQL query failed')
    return result.stdout.trim()
  }
  const uuid=fs.readFileSync(file('private/data/auto.cnf'),'utf8').match(/server-uuid\s*=\s*([0-9a-f-]+)/i)?.[1]
  assert(uuid&&sql('SELECT @@server_uuid,@@port')===uuid+'\t'+cfg.mysqlPort,'Unexpected database instance')
  const ca=fs.readFileSync(file('private/site-public.cer'))
  let cookie=''
  async function api(endpoint,data){
    return new Promise((resolve,reject)=>{
      const req=https.request(cfg.publicOrigin+'/'+id+'/'+endpoint,{ca,rejectUnauthorized:true,method:data?'POST':'GET',
        headers:{Origin:cfg.publicOrigin,Cookie:cookie,'Content-Type':'application/json'}},res=>{
        for(const v of res.headers['set-cookie']||[])if(v.startsWith('SESSION_'))cookie=v.split(';')[0]
        const parts=[]
        res.on('data',buf=>parts.push(buf))
        res.on('end',()=>{
          if(res.statusCode!==200)return reject(Error(id+' /'+endpoint+' HTTP '+res.statusCode))
          if(endpoint.startsWith('mall/images/'))return resolve(Buffer.concat(parts))
          try{resolve(JSON.parse(Buffer.concat(parts).toString()))}catch{reject(Error(id+' /'+endpoint+' JSON expected'))}
        })
      })
      req.on('error',reject)
      req.setTimeout(25000,()=>req.destroy(Error('HTTP timeout')))
      req.end(data?JSON.stringify(data):undefined)
    })
  }
  const info=await api('health')
  assert.equal(info.site,id)
  assert.equal(info.database,'ok')
  assert.equal(info.version,expectedVersion)
  if(index)assert.equal(info.platform,'ok')
  console.log('PASS',id,'TLS, server version',info.version,'and local MySQL identity')
  if(!index){
    const images=fs.readdirSync(file('images'),{recursive:true}).filter(f=>fs.statSync(file('images/'+f)).isFile())
    assert(images.length>=20)
    for(const f of images){
      const original=digest(fs.readFileSync(file('images/'+f)))
      assert.equal(digest(fs.readFileSync(file('private/run/webapps/ads/mall/images/'+f))),original,'Image copy mismatch')
    }
    const image='prod-1-shoe.jpg'
    assert.equal(digest(await api('mall/images/'+image)),digest(fs.readFileSync(file('images/'+image))))
    console.log('PASS',images.length,'deployed catalogue assets and HTTPS product preview')
  }
  checkAccounts(id,state.accounts)
  async function login(username,password){
    cookie=''
    const user=await api('api/login',{username,password,remember:false,auto:false})
    assert.equal(user.username,username)
    assert.equal((await api('api/me')).username,username)
  }
  for(const user of Object.keys(roles[id])){
    await login(user,demoPassword)
    if(!index&&user==='advertiser'){
      const list=await api('mall-products.jsp')
      assert(list.items.length>=20)
      console.log('PASS authenticated HTTPS Ads -> Mall catalogue',list.items.length)
      if(phase==='baseline'&&!baseline&&!fs.existsSync(path.join(base,'funded.txt'))){
        const balance=()=>Number(sql("SELECT balance FROM members WHERE site='mall'"))
        const before=balance()
        await api('api/console/fund',{amount:'13.27'})
        assert(balance()>before,'Demo funds were not changed')
        fs.writeFileSync(path.join(base,'funded.txt'),'OK',{flag:'wx'})
      }
    }
    if(!index&&user==='admin'){
      const dash=await api('api/console/dashboard')
      assert.deepEqual(dash.siteOrigins,{ads:cfg.publicOrigin,...cfg.origins})
      if(upgraded){
        for(const site of sites.slice(1))assert(dash.sitePolicies.some(row=>row.site===site))
        const apiSpec=await api('api/v3/openapi.json')
        assert.equal(apiSpec.info.version,'4.0.0')
        assert.equal(Object.keys(apiSpec.paths).length,17)
        console.log('PASS V4 admin policy registry and OpenAPI')
      }
    }
  }
  if(index){
    const user='qa'+name.slice(-10)
    const password=digest(name+id).slice(0,24)
    if(phase==='baseline'&&!baseline&&sql("SELECT COUNT(*) FROM users WHERE username='"+user+"'")==='0'){
      cookie=''
      assert((await api('api/register',{username:user,password})).id>0)
    }
    await login(user,password)
    const data=await api('api/local/'+routes[id])
    assert((id==='mall'?data.data:data).items.length>0)
  }
  if(id==='reels'&&phase==='baseline'&&!baseline){
    const dir=path.join(file('private/run'),'creator-media')
    fs.mkdirSync(dir,{recursive:true})
    const marker=path.join(file('private/run/creator-media'),'qa-sample.txt')
    if(!fs.existsSync(marker))fs.writeFileSync(marker,name,{flag:'wx'})
  }
  const sameFiles=['config.json','private/state.json','private/login.txt','private/data/auto.cnf',
    'private/site-public.cer','private/run/conf/site.p12','private/run/conf/server.xml',
    'private/run/webapps/'+id+'/WEB-INF/runtime.properties']
  if(index)sameFiles.push('private/run/conf/platform.jks','private/run/conf/platform.pem')
  else sameFiles.push('private/run/webapps/ads/WEB-INF/mall-public.cer',...sites.slice(1).map(site=>'private/transfer/'+site+'.join.json'))
  if(id==='reels')sameFiles.push('private/run/creator-media/qa-sample.txt')
  const hashFiles=paths=>Object.fromEntries(paths.map(relative=>[relative,digest(fs.readFileSync(file(relative)))]))
  const stable=hashFiles(sameFiles)
  const bundles=hashFiles([id+'.war','private/run/webapps/'+id+'/WEB-INF/classes/eco/Health.class'])
  const accountCount=Number(sql('SELECT COUNT(*) FROM users'))
  assert(accountCount>=state.accounts.length+(index?1:0))
  const data={
    accounts:digest(sql('SELECT id,username,role,salt,pass FROM users ORDER BY id')),
    content:digest(sql('SELECT id,title FROM '+tables[id]+' ORDER BY id'))
  }
  if(!index){
    data.balances=digest(sql('SELECT site,balance,status FROM members ORDER BY site'))
    data.ledger=digest(sql('SELECT * FROM ledger ORDER BY id'))
    data.campaigns=digest(sql('SELECT id,status,budget,spent FROM campaigns ORDER BY id'))
  }
  const v4Tables=(index?v4Others:v4Ads).filter(table=>sql("SHOW TABLES LIKE '"+table+"'")===table)
  if(upgraded||phase==='restored')assert.deepEqual(v4Tables,index?v4Others:v4Ads)
  const row=summary[id]={version:info.version,accountCount,stable,bundles,data,v4Tables}
  if(baseline){
    const before=baseline[id]
    assert.equal(row.accountCount,before.accountCount)
    assert.deepEqual(data,before.data,id+' data changed')
    assert.deepEqual(stable,before.stable,id+' configuration, trust, media or credentials changed')
    if(upgraded){
      for(const key in bundles)assert.notEqual(bundles[key],before.bundles[key],key+' did not change')
    }else assert.deepEqual(bundles,before.bundles,id+' original binaries changed')
  }
  console.log('PASS',id,accountCount,'logins,',sameFiles.length,'protected files,',Object.keys(data).length,'SQL comparisons,',v4Tables.length,'V4 tables')
}
if(phase!=='baseline'||!baseline)fs.writeFileSync(path.join(base,phase+'.json'),JSON.stringify(summary,null,2))
console.log('PASS',phase,sites.length,'stations')
