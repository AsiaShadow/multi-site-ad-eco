// Windows one-click installer. Run through bootstrap.ps1, from a single role package.
import fs from 'node:fs'
import path from 'node:path'
import net from 'node:net'
import https from 'node:https'
import tls from 'node:tls'
import {fileURLToPath} from 'node:url'
import {spawn,spawnSync} from 'node:child_process'
import {randomBytes,X509Certificate} from 'node:crypto'
import {roles,checkAccounts,demoAccount,loginText,passwordHash} from './demo-users.mjs'
import {setTimeout as sleep} from 'node:timers/promises'
import {createInterface} from 'node:readline'
import assert from 'node:assert/strict'

const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)))
process.chdir(root)
const local=path.join(root,'private'),run=path.join(local,'run')
const stateFile=path.join(local,'state.json'),cfgFile=path.join(root,'config.json')
const conf=path.join(run,'conf'),pem=path.join(local,'site-public.cer')
const exists=fs.existsSync, read=file=>JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''))
const atomic=(file,contents)=>{
  const temp=file+'.'+randomBytes(6).toString('hex')+'.new'
  fs.writeFileSync(temp,contents,{flag:'wx'})
  fs.renameSync(temp,file)
}
const save=(file,obj)=>atomic(file,JSON.stringify(obj,null,2)+'\n')
const {site,release}=read('role.json'),v4=['4.0-P0','4.0-Connect'].includes(release),sites=['ads','mall','news','reels'],idx=sites.indexOf(site)
const labels=['聚量智投','星选商城','潮汐资讯','光年视界'],label=labels[idx]
const partners=sites.slice(1),action=process.argv[2]
const token=()=>randomBytes(32).toString('hex')
const {ECO_JDK:jdk,ECO_MYSQL:mysql,ECO_TOMCAT:tc,ADECO_PFX_PASSWORD:pfxPass}=process.env
delete process.env.ADECO_PFX_PASSWORD
const java=path.join(jdk,'bin/java.exe'),keytool=path.join(jdk,'bin/keytool.exe')
const dbExe=name=>path.join(mysql,'bin',name+'.exe')
const roleEnv={...process.env,ECO_BASE:run,ECO_CONFIG:cfgFile}
const serviceEnv=Object.fromEntries(Object.entries(process.env).filter(([key])=>!/^ECO_|^ADECO_|^MYSQL_PWD$/i.test(key)))
let state,cfg,paired,publicIP=false,authorityInfo,issued
// Only accept the per-run fallback name selected by bootstrap.ps1.
let setupLog=/^setup-[a-f0-9]{32}\.log$/.test(process.env.ADECO_SETUP_LOG||'')?process.env.ADECO_SETUP_LOG:'setup.log'
const log=text=>{
  console.log(text)
  const line=new Date().toISOString()+' '+text+'\n'
  while(setupLog){
    try{
      fs.appendFileSync(path.join(local,setupLog),line)
      return
    }catch(e){
      if(setupLog==='setup.log'){
        setupLog='setup-'+randomBytes(16).toString('hex')+'.log'
        console.warn('setup.log 暂时无法写入（'+e.code+'），改用 '+path.join(local,setupLog))
      }else{
        setupLog=null
        console.warn('备用部署日志无法写入（'+e.code+'）。请保留本窗口输出。')
      }
    }
  }
}
function execute(file,args,options={}){
  const r=spawnSync(file,args,{windowsHide:true,encoding:'utf8',timeout:360000,env:serviceEnv,...options})
  if(r.status!==0){
    const err=(r.error?.message||r.stderr||r.stdout||'退出码 '+r.status).trim()
    throw Error(path.basename(file)+' (code '+r.status+', '+(r.signal||'')+') '+(err.match(/^.*(?:Error:|ERROR |错误|Exception:).*$/m)?.[0]||err.slice(-360)))
  }
  return r.stdout.trim()
}
function role(command,secrets={}){
  return execute(process.execPath,['role.mjs',command],{env:{...roleEnv,...secrets}})
}
function launch(file,args,folder,logfile){
  const fd=fs.openSync(path.join(local,logfile),'a')
  try{
    const child=spawn(file,args,{cwd:folder,windowsHide:true,env:serviceEnv,detached:true,stdio:['ignore',fd,fd]})
    child.on('error',e=>log(path.basename(file)+' 启动失败 '+e.message))
    child.unref()
    return child
  }finally{fs.closeSync(fd)}
}
function listenable(port,address='127.0.0.1'){
  return new Promise(resolve=>{
    const s=net.createServer()
    s.once('error',()=>resolve(false))
    s.listen({port,host:address,exclusive:true},()=>s.close(()=>resolve(true)))
  })
}
function listening(port){
  return new Promise(resolve=>{
    const s=net.connect(port,'127.0.0.1')
    const done=v=>{s.destroy();resolve(v)}
    s.setTimeout(1500,()=>done(false)).once('error',()=>done(false)).once('connect',()=>done(true))
  })
}
function assertHost(value){
  const name=value.toLowerCase()
  const valid=net.isIPv4(name)?!/^(0|22[4-9]|23\d|24\d|25[0-5])\./.test(name):
    name==='localhost'||name.length<=253&&name.includes('.')&&/^[a-z]/.test(name.split('.').at(-1))&&
    name.split('.').every(part=>/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(part))
  assert(valid,'请填写合法 IPv4 或域名，不含协议、路径和端口')
  return name
}
function toOrigin(host,port){
  assert(/^[1-9]\d{0,4}$/.test(port)&&+port<=65535,'端口范围为 1–65535')
  return 'https://'+assertHost(host)+(+port===443?'':':'+port)
}
function checkOrigin(input){
  const m=typeof input==='string'&&input.match(/^https:\/\/([a-zA-Z0-9.-]+)(?::(\d+))?$/)
  assert(m&&toOrigin(m[1],m[2]||'443')===input,'公开地址必须是 HTTPS 源，不包含子路径')
  return input
}
const externalPort=o=>Number(new URL(o).port||443)
function checkMap(map){
  const urls=sites.map(id=>checkOrigin(map[id]))
  for(let i=0;i<urls.length;i++)for(let j=0;j<i;j++){
    const a=new URL(urls[i]), b=new URL(urls[j])
    assert(a.hostname!==b.hostname||a.port!==b.port,'同一服务器的各站需要不同的外部端口')
  }
  return Object.fromEntries(sites.map((id,i)=>[id,urls[i]]))
}
async function getOrigins(){
  if(exists('ads-config.json')){
    const template=read('ads-config.json')
    return checkMap({...template.origins,ads:template.publicOrigin})
  }
  const rl=createInterface({input:process.stdin,output:process.stdout,terminal:!!process.stdin.isTTY})
  const lines=rl[Symbol.asyncIterator]()
  const ask=async(text,fallback,parse)=>{
    for(;;){
      process.stdout.write(text+(fallback?' ['+fallback+']':'')+' > ')
      const ans=await lines.next()
      assert(!ans.done,'输入已中止，尚未完成配置')
      try{return parse(ans.value.trim()||fallback)}catch(e){console.log(e.message)}
    }
  }
  try{
    log('请填写浏览器访问的公网或内网 IP。按回车使用方括号内的值。')
    const ads=await ask('聚量智投所在服务器 IP','',assertHost)
    const b=await ask('业务服务器 IP（分三台时按商城、资讯、视频顺序用逗号分隔）',ads,value=>{
      const arr=value.split(/[,，]/).map(x=>assertHost(x.trim()))
      assert([1,3].includes(arr.length),'请输入一个共用 IP 或三个独立 IP')
      return arr.length===1?[arr[0],arr[0],arr[0]]:arr
    })
    const hosts=[ads,...b],map={}
    for(const [i,id] of sites.entries()){
      map[id]=await ask(labels[i]+' '+hosts[i]+' 的 HTTPS 端口',String((v4?18443:8443)+i),v=>{
        const url=toOrigin(hosts[i],v)
        assert(!Object.values(map).includes(url),'该 IP 及端口已分配给其他站点')
        return url
      })
    }
    return checkMap(map)
  }finally{rl.close()}
}
function checkCert(cert,host){
  const x=new X509Certificate(cert)
  assert(net.isIPv4(host)?x.checkIP(host):x.checkHost(host,{subject:'never'}),'证书的 SAN 与地址不匹配')
  assert(Date.parse(x.validFrom)<=Date.now()&&Date.parse(x.validTo)>Date.now(),'证书尚未生效或已过期，检查服务器时钟')
  return x
}
function readJoin(){
  if(paired)return checkedJoin(paired.join)
  const name=site+'.join.json'
  const file=exists(name)?name:path.join(root,'..','transfer',name)
  assert(exists(file),'需从聚量智投 private\\transfer 复制 '+name+' 到本站目录')
  return checkedJoin(read(file))
}
function checkedJoin(j){
  assert(j.release===release,'连接文件与安装包版本不同，请重新从同版聚量智投复制 transfer')
  assert(j.version===1&&j.site===site&&/^[0-9a-f]{64}$/.test(j.key),'连接文件与本站不匹配或密钥无效')
  checkOrigin(j.publicOrigin)
  checkOrigin(j.ads)
  assert(j.ads!==j.publicOrigin,'业务站与聚量不能占用同一个地址')
  if(publicIP){
    assert(!j.adsCertificate,'公网配对不能混入固定证书')
    return {ads:j.ads,publicOrigin:j.publicOrigin,key:j.key}
  }
  const c=checkCert(j.adsCertificate,new URL(j.ads).hostname)
  return {ads:j.ads,publicOrigin:j.publicOrigin,key:j.key,adsCertificate:c.toString()}
}
// Private bundles are personalised before either server starts. Never learn a key
// or replace a trust anchor from the first network connection.
function readPair(){
  const name='paired-install.json'
  if(!exists(name))return
  assert(release==='4.0-Connect'&&read('checksums.json')[name],'专用配置不属于本安装包')
  const p=read(name)
  assert(p.site===site&&p.release===release&&/^[0-9a-f]{32}$/.test(p.batch),'专用包与本站不匹配')
  if(p.tlsMode){
    assert(['letsencrypt-ip','loopback-acme'].includes(p.tlsMode)&&!p.identity&&!p.mallCertificate,'公网证书配置冲突')
    publicIP=true
  }
  if(action==='stop')return p
  assert(!exists('site.pfx')&&!exists(site+'.join.json')&&!exists('ads-config.json')&&
    !exists(path.join('..','transfer',site+'.join.json')),'专用部署包不能混用独立站点配置。请解压到新空目录。')
  let destination
  if(idx){
    destination=checkedJoin(p.join).publicOrigin
  }else{
    destination=checkMap(p.origins).ads
    assert(partners.every(id=>/^[a-f0-9]{64}$/.test(p.keys[id]))&&new Set(Object.values(p.keys)).size===3,'站点凭证不完整')
    if(publicIP)return p
    const peer=checkCert(p.mallCertificate,new URL(p.origins.mall).hostname)
    assert(!peer.ca,'商城信任文件不是站点证书')
  }
  if(!publicIP&&idx<=1){
    const own=checkCert(p.identity.publicPem,new URL(destination).hostname)
    assert(!own.ca&&own.fingerprint256.replaceAll(':','').toLowerCase()===p.identity.fingerprint,'专用包证书指纹不符')
    assert(/^[a-f0-9]{32,128}$/.test(p.identity.passphrase),'专用包证书参数损坏')
  }
  return p
}
async function verifyAds(join){
  if(publicIP){
    await new Promise((resolve,reject)=>{
      const r=https.get(join.ads+'/ads/health',{agent:false,ca:authorityInfo.ca,family:4,rejectUnauthorized:true,
        signal:AbortSignal.timeout(15000)},res=>{
        let b=''
        res.on('data',v=>b+=v).on('error',reject).once('end',()=>{
          try{
            const h=JSON.parse(b)
            assert(res.statusCode===200&&h.site==='ads'&&h.database==='ok')
            resolve()
          }catch{reject(Error('A 机身份或数据库状态异常'))}
        })
      })
      r.on('error',reject)
    }).catch(e=>{throw Error('不能验证聚量的证书链、IP 或状态（'+(e.code||'未就绪')+'），请先启动 A 机并检查业务端口')})
    log('已通过受信任的签发链和 IP 验证 A 机')
    return
  }
  const cert=checkCert(join.adsCertificate,new URL(join.ads).hostname)
  await new Promise((resolve,reject)=>{
    const req=https.get(join.ads+'/ads/health',{agent:false,ca:cert.toString(),family:4,rejectUnauthorized:true,
      signal:AbortSignal.timeout(15000)},res=>{
      res.resume()
      if(res.statusCode===200&&res.socket.getPeerCertificate().fingerprint256===cert.fingerprint256)resolve()
      else reject(Error('聚量 HTTPS 身份或状态不匹配'))
    })
    req.on('error',reject)
  }).catch(()=>{throw Error('无法验证 A 机 '+join.ads+'。请先启动 A，核对两包配对编号、IP、端口、防火墙和系统时间。未修改信任配置。')})
  log('已通过本批次预置的聚量公钥验证 A 机')
}
function ensureMallTrust(){
  if(publicIP){
    assert(!exists(path.join(run,'webapps','ads','WEB-INF','mall-public.cer')),'公网模式不允许固定旧商城证书')
    return
  }
  const dest=path.join(run,'webapps','ads','WEB-INF','mall-public.cer')
  const peer=checkCert(paired.mallCertificate,new URL(cfg.origins.mall).hostname)
  if(!exists(dest)&&action==='deploy')fs.writeFileSync(dest,peer.toString(),{flag:'wx'})
  assert(exists(dest)&&new X509Certificate(fs.readFileSync(dest)).raw.equals(peer.raw),'商城公钥与本批次不一致或缺失。未覆盖旧证书，请检查安装目录。')
  log('商城证书信任已核对，无需从 B 机复制文件')
}
async function initializeState(){
  assert(action==='deploy','请先运行 00 一键部署')
  for(const f of [cfgFile,'run',path.join(local,'data'),run]){
    assert(!exists(f),'发现旧配置或运行数据，已停止以免覆盖。请将新包单独解压到空目录')
  }
  const map=idx===0?(paired?checkMap(paired.origins):await getOrigins()):null
  const join=idx?readJoin():null
  const url=idx?join.publicOrigin:map.ads,ads=idx?join.ads:url
  const bind=['localhost','127.0.0.1'].includes(new URL(url).hostname)?'127.0.0.1':'0.0.0.0'
  if(paired&&idx&&!publicIP)await verifyAds(join)
  if(!paired&&bind!=='127.0.0.1'){
    const rl=createInterface({input:process.stdin,output:process.stdout,terminal:!!process.stdin.isTTY})
    try{
      process.stdout.write('本包使用公开的固定演示密码（含管理角色）。请先在防火墙中限制来源 IP，仅允许演示成员及必要的站点服务器访问。\n确认已限制访问，输入 DEMO 继续，其他输入取消 > ')
      const answer=await rl[Symbol.asyncIterator]().next()
      assert(answer.value?.trim()==='DEMO','已取消受控演示安装，未创建站点')
    }finally{rl.close()}
  }
  const port=externalPort(url)
  assert(await listenable(port,bind),'HTTPS 端口 '+port+' 已被占用或系统禁止监听。未更改已有服务')
  const used=new Set((map?Object.values(map):[url,ads]).map(externalPort))
  // On B, the other two HTTPS listeners may not exist yet. Reserve their
  // ports now, before assigning loopback MySQL, Tomcat and shutdown ports.
  if(paired?.reservedPorts){
    assert(Array.isArray(paired.reservedPorts)&&paired.reservedPorts.length===4&&
      paired.reservedPorts.every(p=>Number.isInteger(p)&&p>=1&&p<=65535)&&
      paired.reservedPorts[idx]===port&&paired.reservedPorts[0]===externalPort(ads),'配套包端口清单不一致')
    for(const p of paired.reservedPorts)used.add(p)
  }
  async function internal(start){
    for(let n=start+idx;n<start+400;n+=4)if(!used.has(n)&&await listenable(n)){used.add(n);return n}
    throw Error('无法选取空闲的内部端口')
  }
  cfg={publicOrigin:url,browserOrigin:ads,apiBase:ads+'/ads/api',prefix:v4?'eco_v4_':'eco_v3_',
    port:await internal(v4?20080:19080),mysqlPort:await internal(v4?24360:23360)}
  if(map)cfg.origins=Object.fromEntries(partners.map(id=>[id,map[id]]))
  const secrets=idx?{[site]:join.key}:paired?paired.keys:Object.fromEntries(partners.map(id=>[id,token()]))
  state={version:1,release,site,bind,config:cfg,shutdown:token(),shutdownPort:await internal(v4?30080:29080),
    root:token(),db:token(),seed:token(),keys:secrets,certPass:token(),trustPass:token(),
    platformCert:join?.adsCertificate,installed:false}
  if(paired)state.pairBatch=paired.batch
  if(publicIP)state.tlsMode=paired.tlsMode
  save(stateFile,state)
  save(cfgFile,cfg)
}
async function loadState(){
  if(!exists(stateFile))return initializeState()
  state=read(stateFile)
  assert(state.release===release,'已有安装版本与本包不符。请将完整部署包解压到新的独立目录，不能覆盖旧版。')
  assert(state.site===site&&state.version===1,'原有部署信息与本站不一致')
  assert(state.pairBatch===paired?.batch,'原有安装来自其他批次。已停止以保护数据库和证书。')
  assert(state.tlsMode===paired?.tlsMode,'不能直接切换已安装站点的证书模式')
  cfg=state.config
  if(!exists(cfgFile)&&action==='deploy')save(cfgFile,cfg)
  if(action!=='stop')assert.deepEqual(read(cfgFile),cfg,'config.json 与已安装地址不一致，未自动改写')
  if(idx&&action==='deploy'&&exists(site+'.join.json')){
    const j=readJoin()
    assert(j.key===state.keys[site]&&j.ads===cfg.browserOrigin&&j.publicOrigin===cfg.publicOrigin&&j.adsCertificate===state.platformCert,
      '连接文件已改变，请检查是否误用了其他部署的文件。旧数据未覆盖')
  }
  if(!state.installed)assert(action==='deploy'||action==='stop','上次安装未完成，请重新运行 00')
}

const data=path.join(local,'data')
const dbArguments=()=>['--no-defaults','--protocol=TCP','-h127.0.0.1','-P'+cfg.mysqlPort,'-uroot','--connect-timeout=4']
function sql(input){
  return execute(dbExe('mysql'),[...dbArguments(),'-BN','--default-character-set=utf8mb4'],{
    input,env:{...serviceEnv,MYSQL_PWD:state.root},timeout:15000})
}
function dbVerified(){
  const auto=path.join(data,'auto.cnf')
  assert(exists(auto),'未检测到本实例的数据库标识，拒绝操作其他数据库')
  const uuid=fs.readFileSync(auto,'utf8').match(/server-uuid\s*=\s*([a-f0-9-]+)/i)?.[1]
  assert(uuid&&sql('SELECT @@server_uuid,@@port')===uuid+'\t'+cfg.mysqlPort,'数据库实例或端口与本站不符')
}
async function startDatabase(){
  if(await listening(cfg.mysqlPort)){dbVerified();return}
  assert(await listenable(cfg.mysqlPort),'数据库端口冲突，未停止其他进程')
  const args=['--no-defaults','--no-monitor','--basedir='+path.relative(local,mysql).replaceAll('\\','/'),
    '--datadir=./data','--port='+cfg.mysqlPort,'--mysqlx=OFF','--bind-address=127.0.0.1',
    '--secure-file-priv=NULL','--skip-log-bin','--innodb-buffer-pool-size=80M','--max-connections=70',
    '--log-error=../mysql.log','--pid-file=../mysql.pid','--local-infile=OFF']
  const init=path.join(local,'bootstrap.sql')
  if(!exists(path.join(data,'auto.cnf'))){
    assert(!state.installed&&(!exists(data)||!fs.readdirSync(data).length),'发现历史数据或未完成的初始化。停止以保护数据，请查看 private\\mysql.log')
    log('正在初始化本站独立数据库，仅监听本机回环地址')
    atomic(init,"ALTER USER 'root'@'localhost' IDENTIFIED BY '"+state.root+"';\n")
    const fresh='init-'+randomBytes(6).toString('hex')
    execute(dbExe('mysqld'),[...args.map(v=>v==='--datadir=./data'?'--datadir=./'+fresh:v),'--initialize-insecure'],{cwd:local})
    fs.renameSync(path.join(local,fresh),data)
  }
  if(exists(init)&&!state.installed)args.push('--init-file=../bootstrap.sql')
  const child=launch(dbExe('mysqld'),args,local,'mysql-start.log')
  for(let i=0;i<180&&child.exitCode===null;i++){
    await sleep(500)
    if(await listening(cfg.mysqlPort)){
      dbVerified()
      if(exists(init))fs.unlinkSync(init)
      return
    }
  }
  throw Error('MySQL 未启动，请检查 private\\mysql.log 与 mysql-start.log')
}
function setupTLS(){
  const host=new URL(cfg.publicOrigin).hostname
  const store=path.join(conf,'site.p12')
  fs.mkdirSync(conf,{recursive:true})
  const keyEnv={...serviceEnv,STORE_PASS:state.certPass}
  if(!exists(store)){
    const temp=store+'.'+randomBytes(6).toString('hex')
    if(paired?.identity){
      log('安装本批次独立 HTTPS 证书，仅写入本机站点目录')
      const file=path.join(local,'identity-'+token()+'.pfx')
      fs.writeFileSync(file,Buffer.from(paired.identity.pfxBase64,'base64'),{flag:'wx'})
      try{
        execute(keytool,['-importkeystore','-srckeystore',file,'-srcstoretype','PKCS12','-srcstorepass:env','PFX_PASS',
          '-destkeystore',temp,'-deststoretype','PKCS12','-deststorepass:env','STORE_PASS','-destkeypass:env','STORE_PASS','-noprompt'],
          {env:{...keyEnv,PFX_PASS:paired.identity.passphrase}})
      }finally{fs.unlinkSync(file)}
    }else if(exists('site.pfx')){
      log('导入自备 HTTPS 证书，验证域名或 IP')
      execute(keytool,['-importkeystore','-srckeystore','site.pfx','-srcstoretype','PKCS12','-srcstorepass:env','PFX_PASS',
        '-destkeystore',temp,'-deststoretype','PKCS12','-deststorepass:env','STORE_PASS','-destkeypass:env','STORE_PASS','-noprompt'],
        {env:{...keyEnv,PFX_PASS:pfxPass||''}})
    }else{
      log('生成仅用于受控测试的本站 HTTPS 证书，未改变系统信任设置')
      execute(keytool,['-genkeypair','-alias','adeco','-storetype','PKCS12','-keystore',temp,'-storepass:env','STORE_PASS',
        '-keyalg','RSA','-keysize','3072','-dname','CN='+host,'-ext','SAN='+(net.isIPv4(host)?'IP:':'DNS:')+host,
        '-ext','EKU=serverAuth','-ext','BC=ca:false','-validity','180'],{env:keyEnv})
    }
    const listing=execute(keytool,['-list','-rfc','-keystore',temp,'-storetype','PKCS12','-storepass:env','STORE_PASS'],{env:keyEnv})
    const first=listing.match(/-----BEGIN CERTIFICATE-----[^-]+-----END CERTIFICATE-----/)?.[0]
    assert(first,'未能从证书库读取证书')
    const x=checkCert(first,host)
    assert(!x.ca,'请使用单个 HTTPS 服务器证书和对应私钥')
    if(paired?.identity)assert(x.raw.equals(new X509Certificate(paired.identity.publicPem).raw),'证书与本批次不匹配')
    atomic(pem,x.toString())
    fs.renameSync(temp,store)
  }
  checkCert(fs.readFileSync(pem),host)
  if(idx){
    const authority=path.join(conf,'platform.pem')
    atomic(authority,state.platformCert)
    const trust=path.join(conf,'platform.jks')
    if(!exists(trust)){
      execute(keytool,['-importcert','-noprompt','-alias','ads','-file',authority,'-keystore',trust,
        '-storetype','JKS','-storepass:env','TRUST_PASS'],{env:{...serviceEnv,TRUST_PASS:state.trustPass}})
    }
  }
}
// Keep the role package's local connector. Add a second, TLS-only entry for the chosen public port.
function configureTomcat(){
  const xml=path.join(conf,'server.xml')
  const base=fs.readFileSync(xml,'utf8')
  assert(base.includes('<Server port="-1">')&&base.includes('<Engine '),'不支持的 Tomcat 模板')
  if(publicIP){
    const lib=path.join(run,'lib')
    fs.mkdirSync(lib,{recursive:true})
    execute(path.join(jdk,'bin/javac.exe'),['-encoding','UTF-8','-proc:none','--release','21','-cp',
      path.join(tc,'lib','*'),'-d',lib,path.join(root,'windows/CertificateClock.java')])
  }
  const keyStore=publicIP?'../../../AdEco-tls/active.p12':'conf/site.p12'
  const password=publicIP?issued.pass:state.certPass
  const connector='<Connector address="'+state.bind+'" port="'+externalPort(cfg.publicOrigin)+'" protocol="org.apache.coyote.http11.Http11NioProtocol" '+
    'SSLEnabled="true" scheme="https" secure="true" URIEncoding="UTF-8" maxThreads="100" maxPostSize="3000000" '+
    'sslImplementationName="org.apache.tomcat.util.net.jsse.JSSEImplementation">'+
    '<SSLHostConfig protocols="TLSv1.2,+TLSv1.3"><Certificate certificateKeystoreFile="'+keyStore+'" '+
    'certificateKeystoreType="PKCS12" certificateKeystorePassword="'+password+'"/></SSLHostConfig></Connector>'
  const server='<Server address="127.0.0.1" port="'+state.shutdownPort+'" shutdown="'+state.shutdown+'">'
  const clock=publicIP?'<Listener className="eco.install.CertificateClock"/>':''
  atomic(xml,base.replace('<Server port="-1">',server+clock).replace('<Engine ',connector+'<Engine '))
}
function install(){
  log('正在核验端口、安装数据库结构和网站程序')
  log(role('check'))
  const credentials={ECO_MYSQL_ADMIN:state.root,ECO_DB_PASSWORD:state.db,ECO_SEED_PASSWORD:state.seed}
  for(const [id,key] of Object.entries(state.keys))credentials['ECO_KEY_'+id.toUpperCase()]=key
  log(role('install',credentials))
  configureTomcat()
  // The internal bootstrap secret is replaced before the first start, only on a new database.
  const rows=sql('SELECT id, username, role FROM '+cfg.prefix+site+'.users ORDER BY id').split(/\r?\n/)
  state.accounts=rows.map(row=>{
    const [id,user,role]=row.split('\t')
    assert(roles[site][user]===role,'初始账号角色与演示名单不符')
    return demoAccount({id,user})
  })
  checkAccounts(site,state.accounts)
  const updates=state.accounts.map(a=>{
    const hash=passwordHash(a)
    return "UPDATE "+cfg.prefix+site+".users SET salt='"+a.salt+"',pass='"+hash+"' WHERE id="+a.id+";"
  })
  sql('START TRANSACTION;\n'+updates.join('\n')+'\nCOMMIT;')
  atomic(path.join(local,'login.txt'),loginText(site,state.accounts))
  state.installed=true
  save(stateFile,state)
}
function exportConnections(){
  if(idx)return
  const folder=path.join(local,'transfer')
  fs.mkdirSync(folder,{recursive:true})
  for(const id of partners){
    save(path.join(folder,id+'.join.json'),{version:1,release,site:id,publicOrigin:cfg.origins[id],ads:cfg.publicOrigin,
      key:state.keys[id],adsCertificate:fs.readFileSync(pem,'utf8')})
  }
  log('分站连接文件已生成在 private\\transfer。按站安全复制各自的 .join.json，请勿公开。')
}
function health(){
  const target=new URL(cfg.publicOrigin)
  const authority=publicIP?null:fs.readFileSync(pem,'utf8')
  const cert=publicIP?issued.cert:checkCert(authority,target.hostname)
  return new Promise((resolve,reject)=>{
    const req=https.get({host:'127.0.0.1',port:externalPort(cfg.publicOrigin),path:'/'+site+'/health',headers:{Host:target.host},
      agent:false,servername:net.isIPv4(target.hostname)?'':target.hostname,
      checkServerIdentity:(_,peer)=>tls.checkServerIdentity(target.hostname,peer),ca:publicIP?authorityInfo.ca:[authority,...tls.rootCertificates],
      allowPartialTrustChain:!publicIP,rejectUnauthorized:true,timeout:10000
    },res=>{
      if(res.socket.getPeerCertificate().fingerprint256!==cert.fingerprint256){res.resume();reject(Error('HTTPS 证书不符'));return}
      let data=''
      res.on('data',buf=>data+=buf)
      res.once('error',reject)
      res.once('end',()=>{
        try{
          assert.equal(res.statusCode,200,'HTTPS 健康检查返回 '+res.statusCode)
          const s=JSON.parse(data)
          assert(s.site===site&&s.database==='ok','站点或数据库不健康')
          resolve(s)
        }catch(e){reject(e)}
      })
    })
    req.on('error',reject)
    req.on('timeout',()=>req.destroy(Error('HTTPS 健康检查超时')))
  })
}

async function startTomcat(){
  const port=externalPort(cfg.publicOrigin)
  if(await listening(port)){
    const info=await checkedHealth()
    log('本站已在运行，保留现有配置和数据')
    return info
  }
  for(const p of [cfg.port,state.shutdownPort,port]){
    assert(await listenable(p,p===port?state.bind:'127.0.0.1'),'端口 '+p+' 被占用，不会停止其他程序')
  }
  const args=['-Xms48m','-Xmx384m','-Dfile.encoding=UTF-8','-Dcatalina.home='+tc,'-Dcatalina.base='+run,
    '-Djava.io.tmpdir='+path.join(run,'temp'),'-Djava.util.logging.config.file='+path.join(conf,'logging.properties'),
    '-Djava.util.logging.manager=org.apache.juli.ClassLoaderLogManager','-Dorg.apache.catalina.startup.EXIT_ON_INIT_FAILURE=true']
  if(publicIP){
    args.push('-Dadeco.acme.node='+process.execPath,'-Dadeco.acme.hash='+read('checksums.json')['windows/acme.mjs'])
    if(authorityInfo.lab)args.push('-Djavax.net.ssl.trustStore='+authorityInfo.testJks,'-Djavax.net.ssl.trustStoreType=JKS')
  }else if(idx)args.push('-Djavax.net.ssl.trustStore='+path.join(conf,'platform.jks'),'-Djavax.net.ssl.trustStoreType=JKS')
  args.push('-cp',path.join(tc,'bin/bootstrap.jar')+path.delimiter+path.join(tc,'bin/tomcat-juli.jar'),
    'org.apache.catalina.startup.Bootstrap','start')
  log('启动 Tomcat，核对 HTTPS 证书、站点标识与数据库')
  const child=launch(java,args,run,'tomcat.log')
  let why='等待服务响应超时'
  for(let i=0;i<160&&child.exitCode===null;i++){
    await sleep(700)
    if(await listening(port)){
      try{return await health()}catch(e){why=e.message}
    }
  }
  throw Error(why+'。请查看 private\\tomcat.log 和 private\\run\\logs')
}
async function waitFree(ports){
  for(let i=0;i<90;i++){
    if((await Promise.all(ports.map(p=>listenable(p)))).every(Boolean))return
    await sleep(500)
  }
  throw Error('等待端口关闭超时，未强制停止进程')
}
async function stop(){
  if(await listening(state.shutdownPort)){
    // Never send the shutdown token to a port if the local TLS identity cannot be verified.
    if(publicIP){
      const {ensure}=await import('./acme.mjs')
      issued=await ensure(paired,'status')
      await checkedHealth(true)
    }else{
    assert(exists(pem),'缺少本站公钥，拒绝发送停止指令')
    const host=new URL(cfg.publicOrigin).hostname
    await new Promise((resolve,reject)=>{
      const socket=tls.connect({host:'127.0.0.1',port:externalPort(cfg.publicOrigin),
        servername:net.isIPv4(host)?'':host,ca:[fs.readFileSync(pem),...tls.rootCertificates],allowPartialTrustChain:true,
        checkServerIdentity:(_,peer)=>tls.checkServerIdentity(host,peer)},()=>{
        const ok=socket.getPeerCertificate().fingerprint256===new X509Certificate(fs.readFileSync(pem)).fingerprint256
        socket.end()
        ok?resolve():reject(Error('无法确认本站证书'))
      })
      socket.setTimeout(5000,()=>socket.destroy(Error('检查站点超时'))).on('error',reject)
    })
    }
    await new Promise((resolve,reject)=>{
      const s=net.connect(state.shutdownPort,'127.0.0.1',()=>s.end(state.shutdown+'\n'))
      s.once('error',reject).once('close',resolve)
    })
    await waitFree([state.shutdownPort,cfg.port,externalPort(cfg.publicOrigin)])
  }else if(await listening(cfg.port)||await listening(externalPort(cfg.publicOrigin))){
    throw Error('端口仍有进程，但不能确认本站已正常启动，未停止数据库')
  }
  if(await listening(cfg.mysqlPort)){
    dbVerified()
    execute(dbExe('mysqladmin'),[...dbArguments(),'shutdown'],{env:{...serviceEnv,MYSQL_PWD:state.root},timeout:90000})
    await waitFree([cfg.mysqlPort])
  }
  log('本站应用及专属数据库已停止。保留所有数据和配置。')
}
async function checkedHealth(stopping=false){
  // A new atomic keystore can precede connector refresh by one listener tick.
  for(let count=0;;count++){
    try{return await health()}catch(e){
      if(!publicIP||count>=8||(!String(e.message).includes('证书不符')&&e.code!=='CERT_HAS_EXPIRED'))
        throw Error((stopping?'拒绝发送停止指令。':'')+'本站 HTTPS 核验失败 '+e.message)
      await sleep(1600)
    }
  }
}
async function main(){
  assert(idx>=0&&['prepare','deploy','start','stop','status','renew'].includes(action),'启动参数异常')
  log(role('verify'))
  if(action==='prepare')return
  paired=readPair()
  if(publicIP){
    const manager=await import('./acme.mjs')
    authorityInfo=manager.trust(paired)
    if(action!=='stop'){
      if(idx&&!exists(stateFile))await verifyAds(checkedJoin(paired.join))
      issued=await manager.ensure(paired,action)
      if(issued.warning)log('注意，续签失败，暂用原有效证书。'+issued.warning)
      if(action==='renew'){
        log('证书检查完成，到期 '+issued.cert.validTo+'。运行中的站点会自动加载，请用 02 复核。')
        return
      }
    }
  }else assert(action!=='renew','此安装未启用 ACME')
  await loadState()
  if(action==='stop')return stop()
  if(paired)log('专用包 '+paired.batch.slice(0,8)+'。站点认证和信任已预置，仅限受控演示。')
  const url=cfg.publicOrigin+'/'+site+'/'
  log(label+'  '+url)
  let info
  if(action==='status'){
    assert(await listening(cfg.mysqlPort),'本站 MySQL 未启动，请运行 01')
    dbVerified()
    if(paired&&!idx)ensureMallTrust()
    info=await checkedHealth()
  }else{
    if(!state.installed){
      assert(await listenable(externalPort(cfg.publicOrigin),state.bind),'外部端口冲突')
      if(!publicIP)setupTLS()
    }
    await startDatabase()
    if(!state.installed)install()
    if(paired&&!idx)ensureMallTrust()
    info=await startTomcat()
  }
  if(v4)assert(info.version==='4.0','运行中的网站版本与 V4.0 包不符')
  log('本站 HTTPS 与数据库正常。'+url+'status.html')
  const x=publicIP?issued.cert:new X509Certificate(fs.readFileSync(pem))
  if(publicIP){
    atomic(pem,x.toString())
    log((authorityInfo.lab?'回环测试 CA':'公网 IP 证书')+'，已核对签发链与 IP，剩余约 '+Math.floor((Date.parse(x.validTo)-Date.now())/3600000)+' 小时。运行期间自动续签。')
  }
  log('证书到期时间 '+x.validTo+'   SHA-256 '+x.fingerprint256)
  if(x.issuer===x.subject)log('当前为自签测试证书，浏览器不会自动信任。公开使用前请换用受信任证书。')
  if(!paired&&idx===0&&action==='deploy')exportConnections()
  if(idx&&info.platform!=='ok'){
    await sleep(1800)
    info=await health()
    if(info.platform!=='ok')throw Error('本站已启动，但连接聚量失败 ('+info.platform+')，请核对 '+cfg.browserOrigin+' 的网络、证书和连接文件，修复后运行 02')
  }
  if(idx)log('聚量智投连接及站点认证正常')
  log('本机检查通过。演示账号见 private\\login.txt。固定密码仅限受控演示，请限制访问来源并从外部设备验证浏览器信任。')
}
main().catch(e=>{
  const msg=String(e.message).replace(/[a-f0-9]{32,}/gi,'[已隐藏]').replace(/(password|passphrase)\s*[=:]\s*\S+/gi,'$1=***')
  log('失败  '+msg.slice(0,550))
  process.exitCode=1
})
