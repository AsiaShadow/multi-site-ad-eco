// 聚量智投 · 发布商接入器。Node.js 22+，零第三方依赖。
// 可将 createPublisher() 的返回值挂到站点的 POST /adpulse（位于 JSON 解析中间件之前）。
// 也可执行 node adpulse-connect.mjs --serve，在本站反向代理 /adpulse 到 127.0.0.1:8787/adpulse。
import {createServer} from 'node:http'
import {createServer as https} from 'node:https'
import {readFileSync} from 'node:fs'
import {randomUUID} from 'node:crypto'
import {pathToFileURL} from 'node:url'

const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i
const plain = x => !!x && typeof x==='object' && !Array.isArray(x)
const only = (x,keys) => plain(x) && Object.keys(x).every(k=>keys.includes(k))
function failure(status,code,trace=''){ return Object.assign(new Error(code),{status,trace}) }
function valid(ok,message){if(!ok)throw failure(400,message)}
function address(value,suffix=''){
  let url
  try{url=new URL(value)}catch{throw failure(400,'请检查 ECO_API 及 ECO_ORIGIN')}
  valid(url.origin+suffix===value.replace(/\/$/,'') && (url.protocol==='https:'||
    url.protocol==='http:'&&['localhost','127.0.0.1'].includes(url.hostname)),'需要 HTTPS 完整地址，本机调试可使用 http://localhost')
  return url.origin+suffix
}
export function createPublisher(config=process.env){
  const {ECO_SITE:site,ECO_SLOT,ECO_KEY:key,ECO_ENV:environment='sandbox'}=config
  const api=address(config.ECO_API,'/ads/api'), origin=address(config.ECO_ORIGIN)
  const slots=new Set((ECO_SLOT||'').split(',').map(s=>s.trim()))
  valid(/^[a-z][a-z0-9_]{1,11}$/.test(site||'') && slots.size<=50 &&
    [...slots].every(x=>/^[A-Z0-9_]{3,32}$/.test(x)),'请配置 ECO_SITE 与 ECO_SLOT，多个广告位用逗号隔开')
  valid(['live','sandbox'].includes(environment)&&key&&!/\s/.test(key),'请配置 ECO_ENV 和对应环境的 ECO_KEY')
  const sandbox=environment==='sandbox'
  const sessions=new Map(),checks=new Map()
  let inflight=0,credit=120,last=Date.now()
  async function relay(operation,slot,data={}){
    let response
    try{
      response=await fetch(api+'/v3/'+operation,{method:'POST',redirect:'error',signal:AbortSignal.timeout(4000),
        headers:{'X-Site':site,'X-Key':key,'Content-Type':'application/json'},
        body:JSON.stringify({...data,environment,slot})})
    }catch(e){
      throw failure(502, /CERT|SELF_SIGNED|ISSUER/.test(e.cause?.code||'')?'检查证书信任和地址':'检查投放平台地址和网络')
    }
    const trace=response.headers.get('X-Trace-Id')||''
    if(response.status===204&&operation==='ad-requests')return {data:null,trace}
    if(!response.ok)throw failure([400,403,409,429].includes(response.status)?response.status:502,operation+' HTTP '+response.status,trace)
    return {data:await response.json(),trace}
  }
  // One successful check per slot per process. Revocation and rotation are also enforced upstream on each call.
  async function check(slot){
    valid(slots.has(slot),'没有配置该广告位')
    if(!checks.has(slot))checks.set(slot,relay('check',slot).catch(e=>{checks.delete(slot);throw e}))
    return checks.get(slot)
  }
  const purge=()=>{
    for(const [id,s] of sessions)if(s.until<=Date.now())sessions.delete(id)
  }
  async function processMessage(m){
    if(!plain(m)||m.site!==site||!slots.has(m.slot))throw failure(403,'站点或广告位不匹配')
    const slot=m.slot
    purge()
    if('type' in m){
      valid(only(m,['site','slot','eventToken','type','eventId']) && ['DISPLAY','VIEWABLE','CLICK'].includes(m.type)
        && typeof m.eventId==='string'&&uuid.test(m.eventId)&&typeof m.eventToken==='string','事件格式错误')
      const s=sessions.get(m.eventToken)
      if(!s||s.slot!==slot)throw failure(403,'回执无效或已过期')
      if(m.type!=='DISPLAY'&&!s.display)throw failure(409,'请先确认展示')
      const {data,trace}=await relay('ad-events',slot,{eventToken:s.token,type:m.type,eventId:m.eventId})
      if(data.accepted&&m.type==='DISPLAY')s.display=true
      return {data:{accepted:!!data.accepted,held:!!data.held,duplicate:!!data.duplicate},trace}
    }
    valid(only(m,['site','slot','requestId','context']) && typeof m.requestId==='string'&&uuid.test(m.requestId)
      && (!('context' in m)||only(m.context,['category'])&&['audio','camera','sports','outdoor'].includes(m.context.category)),'只支持请求号与页面分类')
    await check(slot)
    const {data,trace}=await relay('ad-requests',slot,{requestId:m.requestId,context:m.context})
    if(!data)return {data,trace}
    if(!data.eventToken||!data.creative?.image)throw failure(502,'响应不完整',trace)
    if(sessions.size>=5000)throw failure(429,'请稍后重试')
    const id=randomUUID(),until=Math.min(Date.parse(data.expiresAt),Date.now()+(sandbox?300000:900000))
    if(!Number.isFinite(until)||until<=Date.now())throw failure(409,'回执已到期，请核对服务器时间',trace)
    sessions.set(id,{token:data.eventToken,until,slot,display:false})
    // Older single-origin installations return local paths. Never resolve a network-path reference.
    const fromPlatform=s=>typeof s==='string'&&/^\/(?:ads\/)?mall\//.test(s)?new URL(api).origin+s:s
    return {trace,data:{creative:{title:data.creative.title,image:fromPlatform(data.creative.image)},advertiser:data.advertiser,
      reason:data.reason,clickUrl:sandbox?undefined:fromPlatform(data.clickUrl),eventToken:id,preview:sandbox}}
  }
  async function handle(req,res){
    res.setHeader('Content-Type','application/json; charset=utf-8')
    res.setHeader('Cache-Control','no-store')
    res.setHeader('X-Content-Type-Options','nosniff')
    function finish(status,data,trace){
      if(trace&&/^[a-f0-9-]{1,64}$/i.test(trace))res.setHeader('X-Trace-Id',trace)
      res.writeHead(status)
      res.end(data==null?undefined:JSON.stringify(data))
    }
    if(req.method!=='POST'||req.url!=='/adpulse')return finish(404,{error:'route'})
    if(req.headers.origin!==origin||req.headers['sec-fetch-site']&&req.headers['sec-fetch-site']!=='same-origin')return finish(403,{error:'origin'})
    if(!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']||''))return finish(415,{error:'json'})
    const now=Date.now()
    credit=Math.min(120,credit+Math.max(0,now-last)*0.05)
    last=now
    if(inflight>=32||credit<1)return finish(429,{error:'busy'})
    credit--;inflight++
    try{
      let raw=''
      req.setEncoding('utf8')
      for await(const chunk of req){
        raw+=chunk
        if(raw.length>4096)return finish(413,{error:'size'})
      }
      let payload
      try{payload=JSON.parse(raw)}catch{return finish(400,{error:'json'})}
      const {data,trace}=await processMessage(payload)
      finish(data?200:204,data,trace)
    }catch(e){finish(e.status||502,{error:e.status?e.message:'服务暂不可用'},e.trace)}
    finally{inflight--}
  }
  return Object.assign(handle,{check:()=>Promise.all([...slots].map(check)),site,slots,origin,api,sandbox})
}

export function previewPage(p){
  valid(p.sandbox,'预览页只允许沙箱环境，正式环境须使用自己的网页')
  const slot=[...p.slots][0]
  return `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
  <title>山野周刊 · 发布商联调</title>
  <style>body{margin:6vh auto;padding:0 5%;max-width:720px;color:#193934;font:16px/1.75 system-ui;background:#faf9f4}
  header{display:flex;align-items:center;justify-content:space-between;border-bottom:2px solid;padding-bottom:16px}strong{letter-spacing:3px;font-size:22px}small{color:#40665e}h1{line-height:1.3;font-size:clamp(32px,6vw,48px)}output{display:block;font-size:14px;margin:18px 0}</style>
  <header><strong>山野周刊</strong><small>独立网站 · 沙箱预览</small></header>
  <h1>周末，去山里听一场雨</h1><p>沿着山脊铺开地垫，风从松林穿过。你听见的第一声雨，落在了帐篷的哪一边？</p>
  <output aria-live="polite">等待广告加载… 如果页面长时间没有变化，请检查脚本地址和证书信任。</output>
  <script>document.addEventListener('adpulse:state',e=>{const d=e.detail;const t={displayed:'已展示',viewable:'已可见',clicked:'已回传测试点击',closed:'已关闭',empty:'暂无填充',rejected:'请核对站点和广告位',unavailable:'请检查配置与网络',unconfirmed:'回执未确认'};const el=document.querySelector('output');if(el.textContent.startsWith('等待'))el.textContent='';el.textContent+=' '+(t[d.state]||d.state)+' '+(d.trace||'')})</script>
  <script async src="${p.api.slice(0,-4)}/adpulse.js" data-site="${p.site}" data-slot="${slot}" data-category="outdoor" data-endpoint="/adpulse"></script></html>`
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  try{
    const p=createPublisher()
    for(const r of await p.check())console.log('检查通过',p.site,r.data.slot,r.trace||'')
    if(process.argv.includes('--serve')){
      const port=Number(process.env.PORT||8787)
      valid(Number.isInteger(port)&&port>0&&port<65536,'端口格式错误')
      const app=(req,res)=>{
        if(req.method==='GET'&&req.url==='/'&&p.sandbox&&process.argv.includes('--preview')){
          res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'})
          return res.end(previewPage(p))
        }
        p(req,res)
      }
      const server=process.env.ECO_CERT?https({cert:readFileSync(process.env.ECO_CERT),key:readFileSync(process.env.ECO_TLS_KEY)},app):createServer(app)
      server.requestTimeout=10000
      server.on('error',()=>{console.error('无法监听本机端口，请确认端口可用');process.exitCode=1})
      server.listen(port,'127.0.0.1',()=>console.log('接入器已就绪 • 回环端口',port,'•',p.sandbox?'沙箱，不计费':'正式，仅提供 /adpulse'))
    }
  }catch(e){console.error(e.status?e.message:'启动失败，请检查配置文件',e.trace||'');process.exitCode=1}
}
