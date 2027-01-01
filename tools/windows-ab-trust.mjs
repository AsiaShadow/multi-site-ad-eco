// Local-only A/B trust probes. Requires the fresh deployment test roots and no cloud addresses.
import assert from 'node:assert/strict'
import path from 'node:path'
import fs from 'node:fs'
import {X509Certificate,createHash} from 'node:crypto'
import https from 'node:https'
import {setTimeout as pause} from 'node:timers/promises'
import {spawnSync} from 'node:child_process'
const base=path.resolve(process.argv[2])
assert(base.startsWith(path.resolve('.runtime')+path.sep)&&/^ws-ab-[a-z0-9]{3,14}$/.test(path.basename(base)))
const read=p=>JSON.parse(fs.readFileSync(p,'utf8').replace(/^\uFEFF/,''))
const root=site=>path.join(base,site==='ads'?'A':'B',site)
const sites=['ads','mall','news','reels'],certs={},origins={},evidence=[]
const check=(name,detail='')=>{evidence.push({name,detail});console.log('PASS',name,detail)}
const custom=path.basename(base)==='ws-ab-pair03'
const iso=process.argv.includes('--recheck')
const paired=fs.existsSync(path.join(root('ads'),'paired-install.json'))
const pair=paired&&read(path.join(root('ads'),'paired-install.json'))
const bNode=path.join(base,'B','AdEco-runtime','node-4263b6f719b2','node.exe')
assert.equal(process.execPath.toLowerCase(),bNode.toLowerCase())
for(const [index,id] of sites.entries()){
 const entry=root(id)
 const cfg=read(path.join(entry,'config.json'))
 const origin=custom?'https://127.0.0.1:'+([28443,28444,20081,24361][index]):'https://'+(index?'localhost':'127.0.0.1')+':'+(18443+index)
 assert.equal(cfg.publicOrigin,origin)
 assert.equal(cfg.browserOrigin,custom?'https://127.0.0.1:28443':'https://127.0.0.1:18443')
 origins[id]=origin
 const pem=fs.readFileSync(path.join(entry,'private/site-public.cer'))
 const cert=certs[id]=new X509Certificate(pem)
 assert(!cert.ca&&Date.parse(cert.validTo)>Date.now()&&Date.parse(cert.validFrom)<Date.now())
 assert(index&&!custom?cert.checkHost('localhost'):cert.checkIP('127.0.0.1'))
 check(id+' certificate',cert.subjectAltName+' / '+cert.fingerprint256)
 if(index){
  const file=id+'.join.json',from=path.join(root('ads'),'private/transfer',file),to=path.join(base,'B/transfer',file)
  let join
  if(paired){
    assert(!fs.existsSync(from)&&!fs.existsSync(to)&&!fs.existsSync(path.join(entry,file)))
    const p=read(path.join(entry,'paired-install.json'))
    assert(p.batch===pair.batch&&p.join.key===pair.keys[id]&&p.join.key===read(path.join(entry,'private/state.json')).keys[id])
    join=p.join
  }else{
    assert(fs.readFileSync(from).equals(fs.readFileSync(to)))
    join=read(to)
  }
  assert.equal(join.site,id)
  assert.equal(join.ads,origins.ads)
  assert.equal(join.publicOrigin,origin)
  assert(new X509Certificate(join.adsCertificate).raw.equals(certs.ads.raw))
 }
}
assert.equal(new Set(sites.map(k=>certs[k].fingerprint256)).size,4)
check(paired?'Four independent certificates, same batch, no transfer files':'Four independent certificates and exact per-site transfers')
const cert=id=>certs[id].toString()
let cookie=''
function call(id,endpoint,options={}){
 const data=options.body&&JSON.stringify(options.body)
 const headers={Origin:origins[id],'Content-Type':'application/json',Connection:'close'}
 if(id==='ads'&&options.session)headers.Cookie=cookie
 return new Promise((resolve,reject)=>{
   const url=origins[id]+'/'+id+'/'+endpoint
   const r=https.request(url,{agent:false,method:data?'POST':'GET',family:4,headers,ca:options.ca??cert(id),rejectUnauthorized:true},resp=>{
     if(options.session)for(const h of resp.headers['set-cookie']||[])if(/^SESSION_ads=/.test(h))cookie=h.split(';')[0]
     const blocks=[]
     resp.on('data',b=>blocks.push(b))
     resp.on('end',()=>{
       const bytes=Buffer.concat(blocks)
       let result;try{result=JSON.parse(bytes)}catch{}
       resolve({status:resp.statusCode,bytes,result})
     })
   })
   r.setTimeout(12000,()=>r.destroy(Error('timeout')))
   r.on('error',reject);r.end(data)
 })
}
for(const id of sites){
 const r=await call(id,'health')
 assert.equal(r.status,200);assert.equal(r.result.database,'ok')
 if(id!=='ads')assert.equal(r.result.platform,'ok')
 await assert.rejects(call(id,'health',{ca:cert(id==='news'?'mall':'news')}),e=>/SELF_SIGNED|CERT_|ISSUER|VERIFY/.test(e.code))
 check(id+' health, DB and wrong-leaf rejection')
}
const java=path.join(base,'B/AdEco-runtime/jdk-206e1fff36e6/bin/java.exe')
const probe=spawnSync(java,['-Djava.net.preferIPv4Stack=true','-Djava.io.tmpdir='+path.join(base,'B/temp'),path.resolve('tools/WindowsABTrust.java'),base],{encoding:'utf8',windowsHide:true,timeout:50000})
assert.equal(probe.status,0,probe.stderr?.slice(-650))
for(const row of probe.stdout.trim().split(/\r?\n/))check(row.replace(/^PASS /,''))
const pin=path.join(root('ads'),'private/run/webapps/ads/WEB-INF/mall-public.cer')
const account=read(path.join(root('ads'),'private/state.json')).accounts.find(a=>a.user==='advertiser')
const cat=()=>call('ads','mall-products.jsp',{session:true})
assert.equal((await cat()).status,401)
assert.equal((await call('ads','api/login',{body:{username:account.user,password:account.password,remember:false,auto:false},session:true})).status,200)
assert(cookie)
check('Anonymous catalogue rejected; authorised advertiser session')
async function blocked(label){
 const r=await cat()
 assert.equal(r.status,502)
 assert(r.bytes.toString().includes('证书'),'need certificate-specific failure')
 check(label,'HTTP 502 / certificate validation')
}
async function success(){
 let reply
 for(let i=0;i<16;i++){
   reply=await cat()
   if(reply.status===200)break
   assert.equal(reply.status,502)
   await pause(1000)
 }
 assert.equal(reply.status,200)
 assert(reply.result.items.length>=20)
 const rows=(await call('mall','api/local/products?pageSize=100')).result.data.items
 assert.equal(rows.length,reply.result.items.length)
 for(const row of reply.result.items){
    const m=rows.find(x=>x.id===row.id)
    assert(m)
    for(const k of ['title','category','coverImage'])assert.equal(m[k],row[k])
 }
 check('A to B authenticated catalogue matches B',rows.length)
 return rows
}
let rows
if(!iso){
 if(paired){
   assert(fs.existsSync(pin)&&new X509Certificate(fs.readFileSync(pin)).raw.equals(certs.mall.raw))
   rows=await success()
   check('A automatically trusts B before any manual certificate operation')
 }else{
 assert(!fs.existsSync(pin),'expected clean A before copying B certificate')
 await blocked('A to B no mall cert')
 try{
   fs.writeFileSync(pin,cert('news'),{flag:'wx'})
   await pause(11000)
   await blocked('A to B wrong leaf with same DNS name')
 }finally{
   fs.copyFileSync(path.join(root('mall'),'private/site-public.cer'),pin)
 }
 assert(new X509Certificate(fs.readFileSync(pin)).raw.equals(certs.mall.raw))
 rows=await success()
 }
}else{
 assert(new X509Certificate(fs.readFileSync(pin)).raw.equals(certs.mall.raw))
 rows=await success()
 check('Pin and catalogue survived restart')
}
const distinct=[...new Set(rows.map(x=>x.coverImage).filter(x=>x.startsWith('/mall/images/')))]
assert(distinct.length>0)
for(const key of distinct){
 const [fromA,fromB]=await Promise.all([call('ads',key.slice(1)),call('mall',key.slice(6))])
 assert.equal(fromA.status,200,key)
 assert.equal(fromB.status,200,key)
 assert(fromA.bytes.length>200&&fromA.bytes.equals(fromB.bytes),key)
}
check('A thumbnail copies byte-identical to B',distinct.length)
fs.writeFileSync(path.join(base,'proof',iso?'trust-after.json':'trust.json'),JSON.stringify(evidence,null,2))
