// Public IP TLS for paired Windows installs. One directory per physical server.
// Invoked at startup and from the Tomcat lifecycle listener. No CA trust is installed on Windows.
import fs from 'node:fs'
import path from 'node:path'
import net from 'node:net'
import tls from 'node:tls'
import {randomBytes, X509Certificate,createHash} from 'node:crypto'
import {fileURLToPath} from 'node:url'
import {spawnSync} from 'node:child_process'
import assert from 'node:assert/strict'
import {setTimeout as wait} from 'node:timers/promises'
const source=fileURLToPath(import.meta.url)
const home=path.resolve(path.dirname(source),'../..')
const dir=path.join(home,'AdEco-tls')
const file=n=>path.join(dir,n)
const read=f=>fs.readFileSync(f,'utf8').replace(/^\uFEFF/,'').trim()
const json=f=>JSON.parse(read(f))
const sha=data=>createHash('sha256').update(data).digest('hex')
const hours=3600000
const windowMs=80*hours
const legoHash='73029398d87a666f6a3f1632d033a6ba720ff6a540e40e5950294ed24a9c9eb9'
const directory='https://acme-v02.api.letsencrypt.org/directory'
const active=file('active.p12'), stateFile=file('state.json')
const trustPath=path.join(home,'AdEco-lab')
function atomic(name,bytes){
  const tmp=name+'.'+randomBytes(8).toString('hex')+'.part'
  fs.writeFileSync(tmp,bytes,{flag:'wx',mode:0o600})
  try{fs.renameSync(tmp,name)}finally{if(fs.existsSync(tmp))fs.unlinkSync(tmp)}
}
function record(text) {
  const log=file('renew.log')
  if(fs.existsSync(log)&&fs.statSync(log).size>2097152)fs.renameSync(log,file('renew.previous.log'))
  fs.appendFileSync(log,new Date().toISOString()+'  '+text+'\r\n')
}
function settings(pair){
  const lead=pair.site==='ads'?'ads':'mall'
  const origin=pair.origins?.ads||pair.join?.publicOrigin
  const ip=new URL(origin).hostname
  const lab=pair.tlsMode==='loopback-acme'
  assert(/^[0-9a-f]{32}$/.test(pair.batch)&&net.isIPv4(ip),'ACME 需要专用 IPv4 配对包')
  if(lab){
    const addresses=pair.origins?Object.values(pair.origins):[origin,pair.join.ads]
    assert(addresses.every(x=>new URL(x).hostname==='127.0.0.1'),'实验 CA 仅限回环测试')
  }else{
    assert(pair.tlsMode==='letsencrypt-ip'&&!/^(0|10|127|169\.254|172\.(1[6-9]|2\d|3[01])|192\.168|100\.(6[4-9]|[78]\d|9\d|1[01]\d|12[0-7])|192\.0\.2|198\.(18|19)|198\.51\.100|203\.0\.113|22[4-9]|23\d|24\d|25[0-5])\./.test(ip),'公网证书要求可从外网验证的固定公网 IPv4')
  }
  const port=read(file('consent.txt'))
  assert(['80','443'].includes(port)&&!pair.reservedPorts.includes(Number(port)),'请先确认协议并选择空闲的验证端口')
  const ca=lab?fs.readFileSync(path.join(trustPath,'root.crt')):tls.rootCertificates
  const base=path.join(home,lead,'windows')
  return {ip,lab,base,ca,port,lead,batch:pair.batch}
}
function identity(p){
  if(!fs.existsSync(stateFile)){
    assert(!fs.existsSync(active),'证书状态文件缺失，已停止，不会覆盖已有证书')
    const data={ip:p.ip,batch:p.batch,lab:p.lab,pass:randomBytes(32).toString('hex')}
    atomic(stateFile,JSON.stringify(data))
  }
  const s=json(stateFile)
  assert(s.ip===p.ip&&s.batch===p.batch&&s.lab===p.lab&&/^[a-f0-9]{64}$/.test(s.pass),'证书目录与此批次或 IP 不一致。请使用原部署目录或全新空目录')
  return s
}
export function trust(pair){
  const cfg=settings(pair)
  return {ca:cfg.ca,lab:cfg.lab,store:active,testJks:cfg.lab?path.join(trustPath,'issuers.jks'):null}
}
// Prove possession of the key and validate the bundled chain with an actual TLS handshake
// on a private ephemeral socket. A malformed candidate must never replace the live file.
export async function examine(pfx,passphrase,ip,ca=tls.rootCertificates){
  const server=tls.createServer({pfx,passphrase,minVersion:'TLSv1.2'},s=>s.end())
  return new Promise((resolve,reject)=>{
    let client
    function finish(error,cert){
      client?.destroy()
      server.close()
      if(error)reject(error)
      else resolve(cert)
    }
    server.once('error',finish)
    server.listen(0,'127.0.0.1',()=>{
      client=tls.connect({host:'127.0.0.1',port:server.address().port,servername:'',ca,
        checkServerIdentity:(_,peer)=>tls.checkServerIdentity(ip,peer),
        rejectUnauthorized:true,minVersion:'TLSv1.2'},()=>{
        try{
          const x=new X509Certificate(client.getPeerCertificate().raw)
          assert(!x.ca&&x.checkIP(ip)===ip&&client.authorized,'证书与公网 IP 不匹配')
          finish(null,x)
        }catch(e){finish(e)}
      })
      client.setTimeout(6000,()=>client.destroy(Error('证书握手超时')))
      client.once('error',finish)
    })
  })
}
async function exclusive(work){
  // A named mutex is released by the OS even after an interrupted installation.
  const pipe='\\\\.\\pipe\\adeco-acme-'+sha(dir.toLowerCase()).slice(0,28)
  const lock=net.createServer(s=>s.destroy())
  for(let i=0;i<270;i++){
    const free=await new Promise((resolve,reject)=>{
      const retry=e=>e.code==='EADDRINUSE'||e.code==='EACCES'?resolve(false):reject(e)
      lock.once('error',retry)
      lock.listen({path:pipe,exclusive:true},()=>{lock.off('error',retry);resolve(true)})
    })
    if(free){
      try{return await work()}finally{lock.close()}
    }
    await wait(1000)
  }
  throw Error('同机证书检查仍在进行，请稍后重试')
}
function obtain(cfg,state,renew){
  const {ip,port,lab,base}=cfg
  const challenge=port==='80'?'http':'tls'
  const bin=path.join(base,'lego.exe')
  assert(sha(fs.readFileSync(bin))===legoHash,'证书客户端校验失败，请从同批次安装包恢复')
  const addr=lab?'127.0.0.1:'+(challenge==='http'?'15002':'15001'):'0.0.0.0:'+port
  const args=['--log.format','text','run','--accept-tos','--account-id','adeco-'+state.batch.slice(0,16),
    '--server',lab?'https://127.0.0.1:14721/dir':directory,'--path',file('account'),
    '--domains',ip,'--profile','shortlived','--key-type','EC384','--pfx','--pfx.format','SHA256',
    '--no-random-sleep','--http-timeout','40','--cert.timeout','90','--'+challenge,'--'+challenge+'.address',addr]
  if(renew)args.push('--renew-force')
  // Do not inherit custom CA directories, LEGO_* flags, proxies or deploy hooks.
  const env={SystemRoot:process.env.SystemRoot,windir:process.env.SystemRoot,TEMP:dir,TMP:dir,
    USERPROFILE:dir,LEGO_PFX_PASSWORD:state.pass}
  if(lab)env.LEGO_CA_CERTIFICATES=path.join(trustPath,'server.crt')
  const r=spawnSync(bin,args,{cwd:dir,env,encoding:'utf8',windowsHide:true,timeout:210000,stdio:['ignore','pipe','pipe']})
  if(r.status!==0){
    const cause=(r.stderr||'')+' '+(r.stdout||'')+' '+(r.error?.message||'')
    const message=/rateLimited|too many|retry after/i.test(cause)?'签发机构限流，请等待限制解除，勿连续重试'
      :/bind:|address already in use|only one usage/i.test(cause)?'验证端口已被占用，检查 IIS 或其他服务'
      :/unauthorized|challenge|connection refused|timeout during connect/i.test(cause)?'外部验证未通过，检查公网 IP、云防火墙、Windows 防火墙和验证端口'
      :/x509|certificate|not yet valid/i.test(cause)?'核对系统时间、根证书及到签发机构的 HTTPS 连接'
      :'检查出站 DNS、HTTPS、服务器时间及公网验证端口'
    throw Error('ACME 失败（'+challenge+' / TCP '+port+'）。'+message+'。详情见 AdEco-tls\\renew.log')
  }
}
// Only the loopback fixture can move the renewal clock. Public issuance has no force option.
export async function ensure(pair,mode='start',clock){
  const cfg=settings(pair)
  const inspect=mode==='status'
  assert(!clock||cfg.lab)
  return exclusive(async()=>{
    const s=identity(cfg)
    const now=clock??Date.now()
    const check=pfx=>examine(pfx,s.pass,cfg.ip,cfg.ca)
    let old=null,problem=''
    if(fs.existsSync(active)){
      try{old=await check(fs.readFileSync(active))}
      catch(e){problem=e.code||e.message}
    }
    const remain=old?Date.parse(old.validTo)-now:0
    const meta=file('status.json')
    const prev=fs.existsSync(meta)?json(meta):{}
    const result=(cert,error='')=>({cert,pass:s.pass,warning:error,store:active,lab:cfg.lab})
    if(inspect){
      assert(old,'公网证书无效或缺失 '+problem+'。请运行 04 检查续签')
      return result(old,prev.error||'')
    }
    if(old&&remain>windowMs)return result(old)
    if(mode==='timer'&&prev.nextTry>Date.now())return
    const acme=file(path.join('account','certificates',cfg.ip+'.pfx'))
    try{
      record((old?'续期':'准备证书')+' '+cfg.ip+'  验证端口 '+cfg.port)
      let next,bytes
      // Recover an already issued certificate after a power loss, without another order.
      if(fs.existsSync(acme)){
        bytes=fs.readFileSync(acme)
        try{next=await check(bytes)}catch{}
      }
      if(!next||Date.parse(next.validTo)-now<=windowMs||(old&&next.fingerprint256===old.fingerprint256)){
        console.log('正在'+(old?'续签':'申请')+' IP 证书 '+cfg.ip+'，校验 TCP '+cfg.port+'，请勿关闭窗口')
        obtain(cfg,s,Boolean(old||fs.existsSync(acme)))
        bytes=fs.readFileSync(acme)
        next=await check(bytes)
      }
      assert(Date.parse(next.validTo)-Date.now()>hours*24,'返回证书剩余有效期过短')
      assert(!old||Date.parse(next.validTo)>Date.parse(old.validTo),'签发机构没有返回更新的证书')
      if(old)atomic(file('previous.p12'),fs.readFileSync(active))
      atomic(active,bytes)
      atomic(meta,JSON.stringify({updated:new Date().toISOString(),validTo:next.validTo,sha256:next.fingerprint256}))
      record('证书链、私钥与 IP 均已校验。到期 '+next.validTo+' SHA256 '+next.fingerprint256)
      return result(next)
    }catch(e){
      const msg=String(e.message).slice(0,440)
      atomic(meta,JSON.stringify({failed:new Date().toISOString(),nextTry:Date.now()+hours,error:msg}))
      record(msg+(old?'，保留当前有效证书':'，没有切换为自签证书'))
      if(!old||mode==='renew'||mode==='timer')throw e
      return result(old,msg)
    }
  })
}
if(process.argv[1]&&path.resolve(process.argv[1])===source){
  const app=path.dirname(path.dirname(source))
  try{
    assert(process.argv[2]==='timer')
    const manifest=json(path.join(app,'checksums.json'))
    const config=path.join(app,'paired-install.json')
    assert(sha(fs.readFileSync(config))===manifest['paired-install.json'],'配对文件发生变化')
    await ensure(json(config),'timer')
  }catch(e){console.error('IP 证书定时检查失败',e.message);process.exitCode=1}
}
