import fs from 'node:fs'
import path from 'node:path'
import {fork,spawnSync} from 'node:child_process'
import {randomBytes,X509Certificate,createHash} from 'node:crypto'
import {setTimeout as wait} from 'node:timers/promises'
import https from 'node:https'
import http from 'node:http'
import assert from 'node:assert/strict'
import {openPort} from './infra.mjs'
const roles=['ads','mall','news','reels']
const run=process.env.ECO_LAB_RUN||''
assert(/^[a-z0-9]{0,8}$/.test(run))
export const prefix='eco_v3lab'+run+'_'
const suffix=run?'-'+run:''
export const dir=path.resolve('.runtime/v3-lab'+suffix)
fs.mkdirSync(dir,{recursive:true})
const env=process.env,jdk=env.ECO_JDK||'C:/Program Files/Java/jdk-25.0.4.1',mysql=env.ECO_MYSQL||'C:/Program Files/MySQL/MySQL Server 9.6'
const random=()=>randomBytes(32).toString('hex')
const file=dir+'/local.json'
if(!fs.existsSync(file))fs.writeFileSync(file,JSON.stringify(Object.fromEntries([...roles,'mallkey','newskey','reelskey','pass','cert'].map(k=>[k,random()]))),{mode:0o600})
const keys=JSON.parse(fs.readFileSync(file))
const admin=JSON.parse(fs.readFileSync('.runtime/private.json')).root
export const password=keys.pass
const cwd=s=>path.resolve('.runtime/v3-packages'+suffix,s)
const list=[...roles,'blog','store']
const port=s=>19080+roles.indexOf(s)
export const origin=s=>'https://'+s+'.test:'+(19440+list.indexOf(s))
const cfg=s=>({port:port(s),publicOrigin:origin(s),browserOrigin:origin('ads'),apiBase:'http://127.0.0.1:19080/ads/api',
  origins:Object.fromEntries(roles.slice(1).map(id=>[id,origin(id)])),prefix:prefix,mysqlPort:18336})
const proc=(exe,args,opts={})=>{
  const result=spawnSync(exe,args,{encoding:'utf8',windowsHide:true,...opts})
  if(result.status!==0)throw Error(result.stderr?.slice(0,900)||String(result.error))
  return result.stdout
}
export function sql(query,site='ads',login){
  return proc(mysql+'/bin/mysql.exe',['--no-defaults','--protocol=TCP','-h127.0.0.1','-P18336','-u'+(login?prefix+login:'root'),'-BN','--default-character-set=utf8mb4',prefix+site],{input:query,env:{...env,MYSQL_PWD:login?keys[login]:admin}}).trim()
}
const pfx=dir+'/hosts-r3.p12'
if(!fs.existsSync(pfx)){
  const keytool=(...args)=>proc(jdk+'/bin/keytool.exe',[...args,'-storepass:env','LAB_CERT','-keystore',pfx],{env:{...env,LAB_CERT:keys.cert}})
  keytool('-genkeypair','-alias','test','-storetype','PKCS12','-keyalg','RSA','-keysize','2048','-dname','CN=ads.test','-ext','SAN='+list.map(s=>'DNS:'+s+'.test').join(','),'-validity','60')
  keytool('-exportcert','-alias','test','-rfc','-file',dir+'/hosts-r3.pem')
}
const pk=new X509Certificate(fs.readFileSync(dir+'/hosts-r3.pem')).publicKey.export({type:'spki',format:'der'})
export const flags=['--no-proxy-server','--host-resolver-rules=MAP *.test 127.0.0.1','--ignore-certificate-errors-spki-list='+createHash('sha256').update(pk).digest('base64'),'--disable-background-networking']
const config=s=>dir+'/'+s+'.json'
const runtime=s=>({...env,ECO_BASE:dir+'/'+s,ECO_CONFIG:config(s),ECO_TOMCAT:env.ECO_TOMCAT||'C:/Tomcat 11.0',ECO_JDK:jdk})
export function roleCheck(s,...args){
  return proc(process.execPath,['role.mjs',...args],{cwd:cwd(s),env:{...runtime(s),ECO_MYSQL:mysql}}).trim()
}
export function install(s){
  fs.writeFileSync(config(s),JSON.stringify(cfg(s)))
  console.log(proc(process.execPath,['role.mjs','check'],{cwd:cwd(s),env:{...runtime(s),ECO_MYSQL:mysql}}).trim())
  console.log(proc(process.execPath,['role.mjs','install'],{cwd:cwd(s),env:{...runtime(s),ECO_MYSQL:mysql,ECO_DB_PASSWORD:keys[s],
    ECO_MYSQL_ADMIN:admin,ECO_SEED_PASSWORD:password,ECO_KEY_MALL:keys.mallkey,ECO_KEY_NEWS:keys.newskey,ECO_KEY_REELS:keys.reelskey}}).trim())
}
const children=[],servers=[]
export const base=s=>'http://127.0.0.1:'+port(s)+'/'+s
export async function launch(s){
  assert(!await openPort(port(s)),s+' port occupied')
  const fd=fs.openSync(dir+'/'+s+'.log','a')
  const child=fork('role.mjs',['start'],{cwd:cwd(s),env:runtime(s),windowsHide:true,stdio:['ignore',fd,fd,'ipc']})
  child.role=s;children.push(child)
  for(let i=0;i<150;i++){
    if(child.exitCode!==null)break
    try{if((await fetch(base(s)+'/health',{signal:AbortSignal.timeout(5000)})).ok)return}catch{}
    await wait(400)
  }
  throw Error('启动失败 '+s)
}
let partitioned=false
export function partition(value){partitioned=value}
let storeHandler
export function bindStore(handler){storeHandler=handler}
export async function proxy(){
 for(const site of list){
   const server=https.createServer({pfx:fs.readFileSync(pfx),passphrase:keys.cert},(req,res)=>{
     if(site==='store'){
       res.setHeader('Cache-Control','no-store')
       if(req.url==='/identity.html'){
         res.setHeader('Content-Type','text/html;charset=UTF-8')
         res.end(fs.readFileSync('examples/identity.html'));return
       }
       if(req.url==='/api/commerce/identity'&&storeHandler){
         storeHandler(req,res).catch(()=>{res.writeHead(403);res.end('{}')});return
       }
       res.setHeader('Content-Type','text/html;charset=UTF-8')
       res.end('<h1>独立电商测试站</h1>');return
     }
     if(site==='blog'){
       res.setHeader('Content-Type','text/html;charset=UTF-8')
       res.end('<main><h1>周末手记</h1><script src="'+origin('ads')+'/ads/adpulse.js" data-site="labblog" data-slot="LABBLOG_FEED" data-category="audio"></script></main>');return
     }
     if(!req.url.startsWith('/'+site+'/')){res.writeHead(404);res.end();return}
     // A service can stop while a response is already streaming during the outage drill.
     const unavailable=()=>{
       if(res.destroyed||res.writableEnded)return
       if(res.headersSent){res.destroy();return}
       res.writeHead(502);res.end()
     }
     const upstream=http.request({hostname:'127.0.0.1',port:port(site),path:req.url,method:req.method,headers:req.headers},r=>{
       if(res.destroyed||res.writableEnded){r.destroy();return}
       r.on('error',unavailable)
       if(partitioned&&req.url.endsWith('/bridge/probe')&&r.headers['set-cookie'])r.headers['set-cookie']=r.headers['set-cookie'].map(x=>x+'; Partitioned')
       res.writeHead(r.statusCode,r.headers);r.pipe(res)})
     upstream.on('error',unavailable);req.pipe(upstream)
   })
   await new Promise((ok,fail)=>server.once('error',fail).listen(Number(new URL(origin(site)).port),'127.0.0.1',ok))
   servers.push(server)
 }
}
export async function stopRole(role){
  const worker=children.find(c=>c.role===role&&c.connected)
  assert.ok(worker)
  worker.disconnect()
  for(let i=0;i<60&&await openPort(port(role));i++)await wait(250)
  assert(!await openPort(port(role)))
}
export function close(){
  for(const server of servers){server.closeAllConnections();server.close()}
  for(const child of children)if(child.connected)child.disconnect()
}
if(process.argv.includes('--install-lab'))for(const s of roles)install(s)
