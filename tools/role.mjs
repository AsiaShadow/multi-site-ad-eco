// Run from a single unpacked role package. Requires JDK 21+, Tomcat 11, MySQL 8+, Node 22+.
import fs from 'node:fs'
import path from 'node:path'
import {randomBytes,createHash} from 'node:crypto'
import {spawn,spawnSync} from 'node:child_process'
import {initialize} from './tools/schema.mjs'
import net from 'node:net'
import assert from 'node:assert/strict'
const read=f=>JSON.parse(fs.readFileSync(f))
const {site}=read('role.json')
function verifyPackage(){
  const list=read('checksums.json')
  for(const [file,hash] of Object.entries(list)){
    assert(!file.includes('..')&&!path.isAbsolute(file)&&!file.includes(':'),'Invalid package path')
    assert(fs.existsSync(file)&&createHash('sha256').update(fs.readFileSync(file)).digest('hex')===hash,'Missing or modified package file: '+file)
  }
  assert(list[site+'.war']&&list['tools/schema.mjs'],'Package incomplete')
  console.log('Verified',site,Object.keys(list).length,'files')
}
if(['check','install','verify'].includes(process.argv[2]))verifyPackage()
if(process.argv[2]==='verify')process.exit(0)
const cfg=read(process.env.ECO_CONFIG||'config.json')
const {prefix,mysqlPort,port,publicOrigin,apiBase}=cfg
const run=path.resolve(process.env.ECO_BASE||'run'),home=process.env.ECO_TOMCAT||'C:/Tomcat 11.0'
const exe=name=>process.env.ECO_JDK?path.join(process.env.ECO_JDK,'bin',name):name
const env=process.env,rand=()=>randomBytes(32).toString('hex')
const secret=k=>{const value=env[k];assert(/^[a-f0-9]{64}$/.test(value),'Set '+k+' (32 random bytes as lowercase hex)');return value}
const name=prefix+site
const origin=x=>{let url=new URL(x);assert(url.protocol==='https:'&&url.origin===x,'HTTPS origin required');return x}
assert(['ads','mall','news','reels'].includes(site)&&/^[a-z][a-z0-9_]{0,18}_$/.test(prefix))
for(const n of [mysqlPort,port])assert(Number.isInteger(n)&&n>0&&n<65536)
origin(publicOrigin)
const apiURL=new URL(apiBase)
assert(apiBase===apiURL.origin+'/ads/api'&&(apiURL.protocol==='https:'||apiURL.hostname==='127.0.0.1'),'Use HTTPS or loopback for the API')
origin(cfg.browserOrigin||apiURL.origin)
if(site==='ads')for(const id of ['mall','news','reels'])if(cfg.origins?.[id])origin(cfg.origins[id])
if(process.argv[2]==='health'){
  const r=await fetch('http://127.0.0.1:'+port+'/'+site+'/health',{signal:AbortSignal.timeout(8000)})
  assert(r.ok,'Health HTTP '+r.status)
  const info=await r.json()
  assert(info.site===site&&info.database==='ok','Wrong site or database offline')
  const status={site:info.site,database:info.database,platform:info.platform||'local',ready:!info.platform||info.platform==='ok'}
  if(process.argv.includes('--json'))console.log(JSON.stringify(status))
  else console.log(info.site,'database',info.database,'platform',status.platform)
  if(info.platform&&info.platform!=='ok')process.exitCode=2
  process.exit()
}
if(['start','check','install'].includes(process.argv[2])){
  await new Promise((ok,fail)=>{
    const check=net.createServer()
    check.once('error',err=>fail(err.code==='EADDRINUSE'?new Error(site+' port '+port+' already occupied, choose another port or stop the owning instance'):err)).listen(port,'127.0.0.1',()=>check.close(ok))
  })
}
if(process.argv[2]==='check'){
  for(const file of ['bin/bootstrap.jar','bin/tomcat-juli.jar','conf/web.xml'])assert(fs.existsSync(path.join(home,file)),'Missing Tomcat '+file)
  const java=spawnSync(exe('java'),['-version'],{windowsHide:true,encoding:'utf8'})
  assert(java.status===0&&Number(java.stderr.match(/version "(\d+)/)?.[1])>=21,'JDK 21+ required')
  assert(spawnSync(exe('jar'),['--version'],{windowsHide:true}).status===0,'Missing JDK jar')
  assert(spawnSync(env.ECO_MYSQL?path.join(env.ECO_MYSQL,'bin/mysql'):'mysql',['--version'],{windowsHide:true}).status===0,'MySQL CLI missing')
  await new Promise((ok,fail)=>{
    const db=net.connect(mysqlPort,'127.0.0.1')
    db.setTimeout(3000,()=>db.destroy(new Error('MySQL port timeout')))
    db.once('error',fail).once('connect',()=>{db.destroy();ok()})
  })
  console.log('Ready for installation:',site,'HTTPS origin validated, loopback port available and MySQL port reachable')
  process.exit()
}
if(process.argv.includes('start')){
  const args=['-Dfile.encoding=UTF-8','-Dcatalina.home='+home,'-Dcatalina.base='+run,'-Djava.io.tmpdir='+run+'/temp','-Djava.util.logging.config.file='+run+'/conf/logging.properties','-Djava.util.logging.manager=org.apache.juli.ClassLoaderLogManager','-cp',home+'/bin/bootstrap.jar'+path.delimiter+home+'/bin/tomcat-juli.jar','org.apache.catalina.startup.Bootstrap','start']
  const serviceEnv=Object.fromEntries(Object.entries(env).filter(([k])=>!/^ECO_|^MYSQL_PWD$/i.test(k)))
  const child=spawn(exe('java'),args,{env:serviceEnv,stdio:'inherit',windowsHide:true})
  if(process.send)process.once('disconnect',()=>child.kill())
  process.on('SIGINT',()=>child.kill());process.on('SIGTERM',()=>child.kill())
  child.on('close',n=>process.exitCode=n??1)
}else{
  assert(process.argv.includes('install'),'Use install or start')
  const props={origin:origin(publicOrigin),networkRole:site==='ads'?'PLATFORM':site==='mall'?'ADVERTISER':'PUBLISHER',
     jdbc:'jdbc:mysql://127.0.0.1:'+mysqlPort+'/'+name+'?useSSL=false&allowPublicKeyRetrieval=true&characterEncoding=utf8&connectionTimeZone=Asia/Shanghai',
     user:name,password:secret('ECO_DB_PASSWORD')}
  const api=apiURL
  props['ads.api']=apiBase
  props['ads.browserOrigin']=origin(cfg.browserOrigin||api.origin)
  if(site==='ads'){
    for(const id of ['mall','news','reels'])if(cfg.origins[id]){
       props['origin.'+id]=origin(cfg.origins[id]);props['key.'+id]=secret('ECO_KEY_'+id.toUpperCase())
    }
    props['assets.base']=publicOrigin+'/ads'
  }else props.key=secret('ECO_KEY_'+site.toUpperCase())
  const sql=(input,pass=env.ECO_MYSQL_ADMIN,db='',user='root')=>{
    const args=['--no-defaults','--protocol=TCP','-h127.0.0.1','-P'+mysqlPort,'-u'+user,'--default-character-set=utf8mb4','--batch','--skip-column-names']
    if(db)args.push(db)
    const r=spawnSync(env.ECO_MYSQL?path.join(env.ECO_MYSQL,'bin/mysql'):'mysql',args,{input,env:{...env,MYSQL_PWD:pass},windowsHide:true,encoding:'utf8'})
    if(r.status!==0)throw Error((r.stderr||String(r.error)).replaceAll(props.password,'***'))
    return r.stdout.trim()
  }
  assert(env.ECO_MYSQL_ADMIN&&env.ECO_SEED_PASSWORD?.length>=12,'Provide database admin and a private initial demo password')
  for(const dir of ['conf','logs','temp','work','webapps/'+site])fs.mkdirSync(path.join(run,dir),{recursive:true,mode:0o700})
  initialize({sites:[site],cfg:run,qa:false,prefix,keys:{root:env.ECO_MYSQL_ADMIN},settings:{[site]:props},rand,sql,demoPassword:env.ECO_SEED_PASSWORD})
  assert.equal(sql('SELECT 1',props.password,name,name),'1')
  for(const f of ['web.xml','context.xml','catalina.properties','logging.properties','jaspic-providers.xml'])fs.copyFileSync(home+'/conf/'+f,run+'/conf/'+f)
  fs.writeFileSync(run+'/conf/server.xml','<Server port="-1"><Service name="Catalina"><Connector port="'+port+'" address="127.0.0.1" protocol="HTTP/1.1" URIEncoding="UTF-8" maxPostSize="3000000"/><Engine name="Catalina" defaultHost="localhost"><Host name="localhost" appBase="webapps" autoDeploy="false"/></Engine></Service></Server>')
  const app=run+'/webapps/'+site
  const r=spawnSync(exe('jar'),['-xf',path.resolve(site+'.war')],{cwd:app,windowsHide:true})
  assert.equal(r.status,0,'WAR extraction failed')
  if(site==='ads'){
    // Avoid Node 22's native recursive copy on non-ASCII Windows paths.
    for(const file of fs.readdirSync('images',{recursive:true})){
      const source=path.join('images',file),dest=path.join(app,'mall','images',file)
      if(!fs.lstatSync(source).isFile())continue
      fs.mkdirSync(path.dirname(dest),{recursive:true})
      fs.copyFileSync(source,dest)
    }
  }
  fs.writeFileSync(app+'/WEB-INF/runtime.properties',Object.entries(props).map(pair=>pair.join('=')).join('\n'),{mode:0o600})
  console.log('Installed',site,'on loopback port',port)
}
