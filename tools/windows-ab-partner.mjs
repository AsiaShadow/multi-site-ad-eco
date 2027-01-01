// Isolated Windows A/B rehearsal only. Usage: node tools/windows-ab-partner.mjs .runtime/ws-ab-1230d
// Creates disposable partner accounts and one test campaign in that rehearsal's A database.
import fs from 'node:fs'
import path from 'node:path'
import https from 'node:https'
import {X509Certificate, createHash, randomBytes, randomUUID} from 'node:crypto'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {setTimeout as sleep} from 'node:timers/promises'
import {isDeepStrictEqual} from 'node:util'

const A = 'https://127.0.0.1:18443', api = A+'/ads/api'
const digest = bytes => createHash('sha256').update(bytes).digest('hex')
const readJson = file => JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''))
const results = []
let stage = 'isolated deployment paths', folder, cert, node, env, pem, adsRoot
class TestFailure extends Error {}
function check(ok, reason='unexpected response') { if (!ok) throw new TestFailure(reason) }
function record(status,detail='') {
  const row = {status,stage,detail}
  results.push(row)
  console.log(status,stage,detail)
  if (folder) fs.writeFileSync(path.join(folder,'results.json'),JSON.stringify(results,null,2)+'\n')
}
function pass(detail) { record('PASS',detail) }

function prepare() {
  check(process.platform==='win32' && process.argv.length===3,'expected Windows and one rehearsal folder')
  const runtime = fileURLToPath(new URL('../.runtime',import.meta.url))
  const root = path.resolve(process.argv[2])
  check(path.dirname(root)===runtime && /^ws-ab-[a-z0-9_-]+$/i.test(path.basename(root)),'invalid rehearsal path')
  function local(rel) {
    const dest=path.join(root,rel)
    check(fs.realpathSync.native(dest).toLowerCase()===dest.toLowerCase(),'unexpected path redirection')
    return dest
  }
  adsRoot = local('A/ads')
  const cfg = readJson(local('A/ads/config.json')), role = readJson(local('A/ads/role.json'))
  check(role.site==='ads' && role.release==='4.0-Connect' && cfg.prefix==='eco_v4_','requires V4 Connect')
  check(cfg.publicOrigin===A && cfg.apiBase===api && cfg.browserOrigin===A,'unexpected A endpoint')
  for (const site of ['mall','news','reels']) {
    check(/^https:\/\/(127\.0\.0\.\d{1,3}|localhost):\d{2,5}$/.test(cfg.origins[site]),'expected loopback B endpoints')
  }
  cert = new X509Certificate(fs.readFileSync(local('A/ads/private/site-public.cer')))
  check(cert.checkIP('127.0.0.1') && cert.verify(cert.publicKey),'expected rehearsal certificate')
  node = local('B/AdEco-runtime/node-4263b6f719b2/node.exe')
  folder = fs.mkdtempSync(path.join(root,'partner-'))
  pem = path.join(folder,'trusted-A.pem')
  fs.writeFileSync(pem,cert.toString()+'\n')
  const win = process.env.SystemRoot
  env = {SystemRoot:win,windir:win,PATH:path.join(win,'System32'),TEMP:folder,TMP:folder,
    USERPROFILE:folder,HOME:folder,APPDATA:folder,LOCALAPPDATA:folder}
  const version = run(node,['--version'],folder)
  check(version.status===0 && /^v22\./.test(version.stdout),'B Node 22 required')
  pass(path.basename(folder)+' / '+version.stdout.trim())
  return cfg
}

// Fixed destination, no redirects or proxy. The extra trust anchor is local to each request.
function request(route,{body,headers={},method=body?'POST':'GET',trusted=true,status=200}={}) {
  return new Promise((resolve,reject)=>{
    const bytes = body ? Buffer.from(JSON.stringify(body)) : null
    if (bytes) headers = {...headers,'Content-Type':'application/json','Content-Length':bytes.length}
    const req=https.request(A+'/ads/'+route,{method,headers,agent:false,ca:trusted?cert.toString():[],
      rejectUnauthorized:true,signal:AbortSignal.timeout(12000)},res=>{
      const chunks=[]
      let length=0
      const peer=res.socket.getPeerCertificate().fingerprint256
      res.on('error',reject)
      res.on('data',data=>{
        length+=data.length
        if(length>8*1024*1024) res.destroy(new TestFailure('response too large'))
        else chunks.push(data)
      })
      res.on('end',()=>{
        if(peer!==cert.fingerprint256) return reject(new TestFailure('unexpected A certificate'))
        if(res.statusCode!==status) return reject(new TestFailure(method+' '+route.split('?')[0]+' expected '+status+' got '+res.statusCode))
        const raw=Buffer.concat(chunks)
        resolve({raw,headers:res.headers,json:()=>JSON.parse(raw.toString('utf8'))})
      })
    })
    req.on('error',reject)
    req.end(bytes)
  })
}
function consoleClient() {
  const cookies=new Map()
  return async (route,body,status=200)=>{
    const headers={Origin:A,Cookie:[...cookies.values()].join('; ')}
    const r=await request('api/'+route,{headers,body,status})
    for(const row of r.headers['set-cookie']||[]){
      const [pair]=row.split(';')
      if(/^(SESSION_ads|JSESSIONID)=/.test(pair)) cookies.set(pair.split('=')[0],pair)
    }
    return r.json()
  }
}

function run(exe,args,cwd,extra={}) {
  const result=spawnSync(exe,args,{cwd,env:{...env,...extra},windowsHide:true,encoding:'utf8',
    timeout:25000,maxBuffer:1024*1024})
  check(!result.error && result.status!==null,'subprocess unavailable or timed out')
  return result
}
function cli(kind,args,vars={},pattern=null,exit=0) {
  const r=run(node,args,path.join(folder,kind),vars)
  check(r.status===exit && (!pattern || pattern.test(r.stdout+'\n'+r.stderr)),
    kind+' '+args.join(' ')+' unexpected CLI result (exit '+r.status+')')
}

async function kits() {
  const sums=(await request('connect/SHA256SUMS.txt')).raw.toString('utf8').split(/\r?\n/)
  const spec=(await request('api/v3/adpulse-api.json')).json()
  check(spec.info.version==='4.0.0' && Object.keys(spec.paths).length>=17,'OpenAPI version or endpoints')
  const kits={
    publisher:['adpulse-connect.mjs','adpulse.js','v3-publisher.mjs','v3_publisher.py'],
    commerce:['adpulse-shop.mjs','v3-commerce.mjs','v4_shop.py','product.json']
  }
  for(const [kind,files] of Object.entries(kits)) {
    stage=kind+' HTTPS ZIP, manifest, OpenAPI and offline CLI'
    const zip=kind+'.zip', raw=(await request('connect/'+zip)).raw
    check(sums.includes(digest(raw)+'  '+zip),'archive checksum mismatch')
    check(raw.equals(fs.readFileSync(path.join(adsRoot,'private/run/webapps/ads/connect',zip))),'archive differs from local A package')
    const archive=path.join(folder,zip), dest=path.join(folder,kind)
    fs.writeFileSync(archive,raw)
    fs.mkdirSync(dest)
    const unpack=String.raw`
      $ErrorActionPreference='Stop'
      Add-Type -AssemblyName System.IO.Compression.FileSystem
      $zip=[IO.Compression.ZipFile]::OpenRead($env:ARCHIVE)
      try {
        $allowed=$env:ALLOWED.Split(',')
        if ($zip.Entries.Count -ne $allowed.Count) { throw 'unexpected file count' }
        foreach ($entry in $zip.Entries) {
          if ($allowed -cnotcontains $entry.FullName -or $entry.Length -gt 4194304) { throw 'unexpected file' }
          $file=[IO.Path]::Combine($env:DEST,$entry.FullName)
          [IO.Compression.ZipFileExtensions]::ExtractToFile($entry,$file,$false)
        }
      } finally { $zip.Dispose() }
    `
    const ps=path.join(env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe')
    const result=run(ps,['-NoLogo','-NonInteractive','-NoProfile','-Command',unpack],folder,
      {ARCHIVE:archive,DEST:dest,ALLOWED:[...files,'README.md','adpulse-api.json','v4-validate.mjs'].join(',')})
    check(result.status===0,'ZIP allowlist or extraction failure')
    check(isDeepStrictEqual(readJson(path.join(dest,'adpulse-api.json')),spec),'OpenAPI differs from live API')
    cli(kind,['v4-validate.mjs'])
    if(kind==='commerce') cli(kind,['adpulse-shop.mjs','--validate','product.json'])
    pass('SHA256 '+digest(raw))
  }
}

// Origins are synthetic metadata. Nothing here follows a creative, click or product URL.
async function register(admin,kind) {
  const publisher=kind==='PUBLISHER'
  const site=(publisher?'pb':'cm')+randomBytes(5).toString('hex')
  const origin='https://'+site+'.example.org'
  const {key,sandboxKey,site:created}=await admin('console/partner',{site,origin,kind,name:'AB '+site})
  check(created===site && key && sandboxKey && key!==sandboxKey,'expected distinct partner keys')
  const slot=publisher?site.toUpperCase()+'_FEED':undefined
  function config(environment,trusted=true) {
    return {ECO_SITE:site,ECO_ORIGIN:origin,ECO_API:api,ECO_ENV:environment,
      ECO_KEY:environment==='live'?key:sandboxKey,...(slot?{ECO_SLOT:slot}:{}),
      ...(trusted?{NODE_EXTRA_CA_CERTS:path.relative(path.join(folder,publisher?'publisher':'commerce'),pem)}:{})}
  }
  async function send(action,environment,data={},status=200,credential) {
    const headers={'X-Site':site,'X-Key':credential??(environment==='live'?key:sandboxKey)}
    const r=await request('api/v3/'+action,{body:{environment,slot,...data},headers,status})
    if(status===200) {
      check(/^[0-9a-f]{16}$/.test(r.headers['x-trace-id']),'missing API trace')
      return r.json()
    }
  }
  return {site,origin,slot,config,send}
}

async function eventFlow(packet,send,live=false) {
  const eventToken=packet.eventToken
  check(/^[0-9a-f]{64}$/.test(eventToken),'expected event token')
  const event=type=>({type,eventToken,eventId:randomUUID()})
  const display=event('DISPLAY')
  const result=await send(display)
  check(result.accepted && !result.duplicate && result.charged===false,'first display')
  const replay=await send(display)
  check(replay.accepted && replay.duplicate && replay.charged===false,'display deduplication')
  await sleep(1300)
  const view=await send(event('VIEWABLE'))
  check(view.accepted && !view.duplicate && view.charged===false,'viewability')
  const click=event('CLICK')
  const first=await send(click)
  check(first.accepted && !first.duplicate && first.charged===live,'click billing')
  const retry=await send(click)
  check(retry.accepted && retry.duplicate && retry.charged===false,'duplicate click billing')
}
function sample(requestId,packet) {
  check(packet.requestId===requestId && packet.creative.image===A+'/ads/sandbox.svg' && !packet.clickUrl,
    'expected sandbox-only creative')
}
async function bridge(p) {
  stage='bridge CORS, unregistered origin and identity rejection'
  const {origin,site,slot}=p
  const route='bridge/sandbox'
  const options=(Origin,status)=>request(route,{method:'OPTIONS',headers:{Origin,
    'Access-Control-Request-Method':'POST','Access-Control-Request-Headers':'Content-Type'},status})
  function checkHeaders(headers) {
    check(headers['access-control-allow-origin']===origin && !headers['access-control-allow-credentials'],'sandbox CORS')
  }
  const allowed=await options(origin,204)
  checkHeaders(allowed.headers)
  check(allowed.headers['access-control-allow-methods']==='POST','missing CORS methods')
  const unknown='https://unknown-'+site+'.example.org'
  const rejected=await options(unknown,403)
  check(!rejected.headers['access-control-allow-origin'],'unexpected CORS grant')
  const post=async (fields,status=200,Origin=origin)=>{
    const r=await request(route,{body:{site,slot,...fields},headers:{Origin},status})
    if(status===200) {
      checkHeaders(r.headers)
      check(/^[0-9a-f]{16}$/.test(r.headers['x-trace-id']),'missing bridge trace')
      return r.json()
    }
  }
  const req={requestId:randomUUID(),context:{category:'audio'}}
  await post(req,403,unknown)
  await post({...req,subject:'a'.repeat(64)},400)
  pass()
  stage='embedded sandbox creative, display, viewability, click and retries'
  const packet=await post(req)
  sample(req.requestId,packet)
  const svg=await request('sandbox.svg')
  check(svg.raw.includes('<svg'),'sandbox artwork missing')
  await eventFlow(packet,post)
  pass('no charge')
}

async function publisher(admin,advertiser,cfg) {
  stage='admin provisioning for a third-party publisher'
  const p=await register(admin,'PUBLISHER'), {site,slot,send,config}=p
  pass(site)
  const recon=async()=> (await admin('console/reconcile?days=7&site='+site)).rows
  await bridge(p)
  const args=['adpulse-connect.mjs','--check']
  stage='publisher CLI without A certificate'
  cli('publisher',args,config('sandbox',false),/检查证书信任和地址/,1)
  pass('TLS rejected')
  stage='publisher wrong key and sandbox/live key separation'
  await send('check','live',{},403,randomBytes(32).toString('hex'))
  cli('publisher',args,{...config('sandbox'),ECO_ENV:'live'},/HTTP 403/,1)
  pass('403')
  stage='publisher CLI sandbox check, creative and events'
  cli('publisher',args,config('sandbox'),/检查通过/)
  const req={requestId:randomUUID(),context:{category:'audio'}}
  const packet=await send('ad-requests','sandbox',req)
  sample(req.requestId,packet)
  check((await send('ad-requests','sandbox',req)).eventToken===packet.eventToken,'sandbox idempotency')
  await eventFlow(packet,data=>send('ad-events','sandbox',data))
  check((await recon()).length===0,'sandbox reached live reconciliation')
  pass('zero live rows')

  stage='publisher live CLI check and CPC campaign approval'
  cli('publisher',args,config('live'),/检查通过/)
  const title='AB 无线耳机 '+site, image='/mall/images/prod-2-headphone.jpg'
  const plan=await advertiser('console/create',{title,image,productId:2,category:'audio',policy:'BROAD',
    mode:'CPC',budget:900,daily:20,price:0.3,media:site,requestId:randomUUID()})
  check(plan.id,'campaign not created')
  await admin('console/review',{id:plan.id,status:'APPROVED'})
  pass()
  stage='publisher live fill, B landing address and A mirrored thumbnail'
  const live={requestId:randomUUID(),context:{category:'audio'}}
  const ad=await send('ad-requests','live',live)
  check(ad.creative.title===title && ad.requestId,'expected dedicated campaign')
  check(new URL(ad.clickUrl).origin===cfg.origins.mall,'unexpected click destination')
  check(ad.creative.image===A+'/ads'+image,'unexpected creative mirror')
  const thumb=await request(image.slice(1))
  check(thumb.raw.length>0 && thumb.raw.equals(fs.readFileSync(path.join(adsRoot,'images',path.basename(image)))),'thumbnail mismatch')
  const duplicate=await send('ad-requests','live',live)
  check(duplicate.requestId===ad.requestId && duplicate.eventToken===ad.eventToken,'live request deduplication')
  pass()
  stage='publisher live events, deduplication and reconciliation'
  await eventFlow(ad,data=>send('ad-events','live',data),true)
  const rows=await recon()
  check(rows.length===1 && rows[0].requestId===ad.requestId && rows[0].campaign===plan.id &&
    rows[0].displayAt && rows[0].viewAt && rows[0].clickAt && rows[0].billState==='BOOKED' && rows[0].ledgerId,
    'expected one booked live click for this campaign')
  pass('1 booked click')
  stage='admin integration receipt history for all three channels'
  const report=await admin('console/connect-status?site='+site)
  check(report.info.site===site && report.slots.some(row=>row.code===slot && row.liveAt && row.sandboxAt),'slot checks')
  // The recent log only contains the last 12 calls. The grouped steps cover all successful operations.
  check(report.logs.some(row=>row.slot===slot && row.channel==='live' && row.operation==='CLICK' &&
    Number(row.statusCode)===200 && /^[0-9a-f]{16}$/.test(row.trace)),'live receipt trace')
  for(const channel of ['embed','sandbox','live']) {
    for(const operation of ['ad-requests','DISPLAY','VIEWABLE','CLICK']) {
      check(report.steps.some(row=>row.slot===slot && row.channel===channel && row.operation===operation),
        'missing '+channel+' '+operation)
    }
  }
  pass('embed / sandbox / live')
}

async function commerce(admin) {
  stage='admin provisioning for a third-party shop'
  const shop=await register(admin,'ADVERTISER')
  const {site,origin,send,config}=shop
  pass(site)
  stage='shop CLI without A certificate'
  const args=['adpulse-shop.mjs','--check']
  cli('commerce',args,config('sandbox',false),/证书信任/,1)
  pass('TLS rejected')
  stage='shop CLI sandbox and live checks, credential separation'
  cli('commerce',args,config('sandbox'),/检查通过/)
  await send('check','live',{},403,randomBytes(32).toString('hex'))
  await send('check','live',{},403,config('sandbox').ECO_KEY)
  cli('commerce',args,config('live'),/检查通过/)
  pass('wrong keys rejected with 403')
  stage='shop CLI product validation and live sync'
  const product={sku:'AUDIO-101',title:'演示无线耳机',category:'audio',revision:2,available:true,
    landing:origin+'/items/101'}
  const file='sample.json'
  fs.writeFileSync(path.join(folder,'commerce',file),JSON.stringify(product))
  cli('commerce',['adpulse-shop.mjs','--validate',file],{},/商品字段格式通过/)
  cli('commerce',['adpulse-shop.mjs','--sync',file],config('live'),/同步成功，版本 2/)
  const same=await send('products','live',product)
  check(same.sku===product.sku && Number(same.item.revision)===2,'idempotent SKU re-sync')
  pass()
  stage='shop lower revision, conflicting revision and wrong landing origin'
  await send('products','live',{...product,revision:1},409)
  await send('products','live',{...product,title:'同版冲突'},409)
  await send('products','live',{...product,revision:3,landing:'https://other.example.org/items/101'},400)
  pass('409 / 409 / 400')
  stage='shop catalog readback and newer revision'
  async function catalog(expected) {
    const {items}=await send('catalog','live')
    const [row]=items
    check(items.length===1 && row.sku===expected.sku && row.productId===same.item.productId &&
      row.landing===expected.landing && row.category===expected.category && row.title===expected.title &&
      Number(row.revision)===expected.revision && Number(row.available)===Number(expected.available),
      'catalog mismatch')
  }
  await catalog(product)
  const next={...product,revision:3,title:'升级版无线耳机'}
  await send('products','live',next)
  await catalog(next)
  pass('one SKU, revisions 2 and 3')
}

async function main() {
  const cfg=prepare()
  stage='untrusted HTTPS client'
  let code
  try { await request('health',{trusted:false}) } catch(e) { code=e.code }
  check(['DEPTH_ZERO_SELF_SIGNED_CERT','SELF_SIGNED_CERT_IN_CHAIN','UNABLE_TO_VERIFY_LEAF_SIGNATURE',
    'UNABLE_TO_GET_ISSUER_CERT_LOCALLY'].includes(code),'expected certificate rejection')
  pass(code)
  stage='trusted A certificate, local V4 and database'
  const health=(await request('health')).json()
  check(health.site==='ads' && health.version==='4.0' && health.database==='ok','A health mismatch')
  pass()
  stage='A Connect contract'
  await kits()
  stage='rehearsal accounts and site routing'
  const state=readJson(path.join(adsRoot,'private/state.json'))
  check(state.site==='ads' && state.installed && isDeepStrictEqual(cfg,state.config),'unexpected installed state')
  async function login(username) {
    const client=consoleClient()
    const password=state.accounts.find(a=>a.user===username)?.password
    check(password,'missing rehearsal account')
    const user=await client('login',{username,password,remember:false,auto:false})
    check(user.username===username,'unexpected login')
    return client
  }
  const admin=await login('admin'),advertiser=await login('advertiser')
  const dashboard=await admin('console/dashboard')
  check(isDeepStrictEqual(dashboard.siteOrigins,{ads:A,...cfg.origins}),'unexpected admin routes')
  pass()
  await publisher(admin,advertiser,cfg)
  await commerce(admin)
  stage='local Windows A/B partner acceptance'
  pass(path.basename(folder)+'/results.json')
}
try { await main() } catch(e) {
  // Never include raw HTTP bodies, CLI output, command lines, environment, cookies or stacks.
  const reason=e instanceof TestFailure ? e.message :
    typeof e.code==='string' && /^[A-Z_0-9]{2,60}$/.test(e.code) ? e.code : 'unexpected data or process failure'
  record('FAIL',reason)
  process.exitCode=1
}
