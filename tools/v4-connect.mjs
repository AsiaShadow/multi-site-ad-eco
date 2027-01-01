import assert from 'node:assert/strict'
import {createHash,randomUUID} from 'node:crypto'
import {createServer} from 'node:http'
import {createServer as createSecureServer} from 'node:https'
import fs from 'node:fs'
import path from 'node:path'
import {pathToFileURL} from 'node:url'
import {spawnSync} from 'node:child_process'
import {once} from 'node:events'
import {setTimeout as sleep} from 'node:timers/promises'

export {client as qaClient}
function client(base){
 let cookie=''
 return async(pathname,body,expected=200,headers={})=>{
  const r=await fetch(base+'/api/'+pathname,{method:body?'POST':'GET',headers:{'Content-Type':'application/json',Cookie:cookie,...headers},body:body?JSON.stringify(body):undefined})
  for(const h of r.headers.getSetCookie())if(/^(?:SESSION_ads|JSESSIONID)=/.test(h))cookie=h.split(';')[0]
  const data=await r.json().catch(()=>({}))
  assert([expected].flat().includes(r.status),pathname+' 期望 '+expected+' 实际 '+r.status+' '+String(data.error||'').slice(0,85))
  return data
 }
}
export async function download(base,kind,dir){
 const [manifest,r]=await Promise.all([fetch(base+'/connect/SHA256SUMS.txt').then(a=>a.text()),fetch(base+'/connect/'+kind+'.zip')])
 assert.equal(r.status,200)
 const bytes=new Uint8Array(await r.arrayBuffer())
 const digest=createHash('sha256').update(bytes).digest('hex')
 assert(manifest.includes(digest+'  '+kind+'.zip'))
 const archive=path.join(dir,kind+'.zip')
 fs.writeFileSync(archive,bytes)
 assert.equal(createHash('sha256').update(fs.readFileSync(archive)).digest('hex'),digest)
 const result=spawnSync(process.env.ECO_PYTHON||'python',['-B','-c',[
  'from zipfile import ZipFile','import sys, pathlib',
  'z=ZipFile(sys.argv[1])','assert z.testzip() is None',
  'assert len(z.namelist()) == 7 and all(pathlib.Path(x).name==x and not x.startswith(".") for x in z.namelist())',
  'z.extractall(sys.argv[2])'
 ].join('\n'),archive,path.join(dir,kind)],{windowsHide:true,encoding:'utf8'})
 assert.equal(result.status,0,result.stderr)
 const folder=path.join(dir,kind)
 for(const args of [['v4-validate.mjs'],...(kind==='commerce'?[['adpulse-shop.mjs','--validate','product.json']]:[])]){
  const r=spawnSync(process.execPath,args,{cwd:folder,encoding:'utf8',windowsHide:true})
  assert.equal(r.status,0,r.stderr)
 }
 assert.deepEqual(JSON.parse(fs.readFileSync(path.join(folder,'adpulse-api.json'))),await fetch(base+'/api/v3/adpulse-api.json').then(r=>r.json()))
 return folder
}
const fits=async page=>assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1&&(!document.querySelector('.dialog')||document.querySelector('.dialog').scrollWidth<=document.querySelector('.dialog').clientWidth+1)),'页面或对话框溢出')
// The persistent QA database outlives OS-assigned test ports. Avoid reusing an approved origin.
export async function listenUnusedOrigin(server,sql,secure=false){
 const scheme=secure?'https':'http'
 const reserved=new Set(sql("SELECT origin FROM claimed_origins WHERE origin LIKE '"+scheme+"://localhost:%'").split(/\r?\n/))
 for(let n=0;n<24;n++){
   server.listen(0,'127.0.0.1');await once(server,'listening')
   const origin=scheme+'://localhost:'+server.address().port
   if(!reserved.has(origin))return origin
   const closed=once(server,'close');server.close();await closed
 }
 throw Error('无法为本轮测试分配尚未登记的本机地址')
}
export async function connectAcceptance({base,password,browser,sql,out,deployed}){
 assert.equal(base,deployed?'https://127.0.0.1:18443/ads':'http://localhost:18281/ads')
 assert.equal(sql('SELECT DATABASE()'),deployed?'eco_v4_ads':'eco_qa_ads')
 let root=deployed?.publisher
 if(!deployed){
   const dir=fs.mkdtempSync(path.resolve('.runtime','unpacked-kit-'))
   root=await download(base,'publisher',dir)
   await download(base,'commerce',dir)
 }
 const progress=deployed?.progress||(()=>{})
 const {createPublisher,previewPage}=await import(pathToFileURL(path.join(root,'adpulse-connect.mjs')).href)
 const admin=client(base),guest=client(base),owner=client(base)
 const name='reader_'+randomUUID().replaceAll('-','').slice(0,10)
 let challenge='',tag='',adapter,preview
 const createSite=deployed?handler=>createSecureServer(deployed.tls,handler):createServer
 const server=createSite((req,res)=>{
   if(req.url==='/adpulse'&&adapter)return adapter(req,res)
   if(req.url==='/.well-known/adpulse.txt'){res.writeHead(200,{'Content-Type':'text/plain'});return res.end(challenge)}
   if(req.url==='/'&&tag){
    res.writeHead(200,{'Content-Type':'text/html;charset=utf-8'})
    return res.end(preview||('<!doctype html><html lang="zh-CN"><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><title>城市手记</title><style>body{margin:0;padding:18px 16px;color:#182d31;background:#fffdfa;font:14px/1.65 system-ui}header{font-size:12px;font-weight:600;color:#34756d;letter-spacing:.12em;border-bottom:1px solid #e7e3de;padding-bottom:9px}h1{font-size:24px;margin:14px 0 9px}p{margin:0 0 16px;color:#4b6268}.adpulse-ad+.adpulse-ad{margin-top:14px}</style><header>城市手记　/　周末专题</header><h1>沿着河岸，记录城市的清晨</h1><p>从滨水步道到街角相机店，分享本周的跑步与拍摄路线。</p><script>window.states=[];document.addEventListener("adpulse:state",e=>states.push(e.detail))</script>'+tag))
   }
   res.writeHead(404);res.end()
 })
 const origin=await listenUnusedOrigin(server,sql,!!deployed)
 const p=await browser.newPage({viewport:{width:1440,height:980},acceptDownloads:true}),errors=[]
 p.setDefaultTimeout(13000)
 p.on('pageerror',e=>errors.push(e.name+' '+e.message.slice(0,100)))
 const adPage=await browser.newPage({viewport:{width:390,height:844}})
 adPage.setDefaultTimeout(9000)
 let showSafe=false
 const sniff=[],timeline=[]
 const asset=req=>new URL(req.url()).pathname.slice(0,95)
 adPage.on('response',r=>timeline.push([asset(r),r.status(),Date.now()]))
 adPage.on('requestfinished',r=>timeline.push([asset(r),'done',Date.now()]))
 adPage.on('requestfailed',r=>timeline.push([asset(r),r.failure()?.errorText||'network failed',Date.now()]))
 adPage.on('pageerror',e=>timeline.push(['script',e.name,e.message.slice(0,65).replace(/[a-z0-9]{25,}/gi,'…')]))
 adPage.on('response',r=>{if(r.request().method()==='POST')sniff.push([new URL(r.url()).pathname,r.status()])})
 try{
   await p.goto(base+'/connect/')
   await p.getByText('审核通过，复制代码即可投放').waitFor()
   await p.locator('#tag-form [name=site]').fill('publictest')
   await p.locator('#tag-form [name=slot]').fill('DEMO_A，DEMO_B,DEMO_A')
   await p.getByText('生成正式投放代码',{exact:true}).click()
   assert.equal((await p.locator('#tag').textContent()).split('\n').length,3)
   await p.locator('#tag-form [name=slot]').fill('')
   await p.locator('#tag-form [name=site]').fill('')
   await fits(p)
   await p.screenshot({path:out+'/partner-guide.png',fullPage:true})
   await p.setViewportSize({width:390,height:844})
   for(const role of ['merchant','commerce','publisher']){
     await p.locator('[data-tab='+role+']').click()
     await p.locator('[data-panel='+role+']').waitFor()
     await fits(p)
     if(role==='commerce')await p.screenshot({path:out+'/partner-guide-mobile.png',fullPage:true})
   }
   await p.locator('[data-panel=publisher] .primary').click()
   const form=p.locator('form.site-form')
   await form.waitFor()
   await fits(p)
   await form.getByLabel('机构账号').fill(name)
   await form.getByLabel('登录密码').fill(password)
   await form.getByLabel('网站地址').fill(origin)
   await form.getByLabel('站点名称').fill('独立城市手记')
   let site=await form.getByLabel('站点代号').inputValue()
   assert.match(site,/^[a-z][a-z0-9_]{1,11}$/)
   if(+sql("SELECT COUNT(*) FROM members WHERE site='"+site+"'")){
     site='qa'+randomUUID().replaceAll('-','').slice(0,8)
     await form.getByLabel('站点代号').fill(site)
   }
   const slot=site.toUpperCase()+'_FEED'
   await form.getByLabel('运营说明').fill('社区博客的正文末尾，用于课程接入测试。')
   const response=p.waitForResponse(r=>r.url().endsWith('/console/onboard'))
   await form.getByRole('button',{name:'提交站点申请'}).click()
   const reply=await response
   const applied=await reply.json()
   assert.equal(reply.status(),200,'入驻 '+origin+' / '+site+' '+String(applied.error||'').slice(0,64))
   assert(applied.id&&applied.receipt&&applied.challenge)
   const [file]=await Promise.all([p.waitForEvent('download'),p.getByRole('button',{name:'下载验证文件'}).click()])
   challenge=fs.readFileSync(await file.path(),'utf8')
   assert(challenge===applied.challenge&&!challenge.includes(applied.receipt))
   assert.equal(await fetch(origin+'/.well-known/adpulse.txt').then(r=>r.text()),challenge)
   await guest('console/site-track',{receipt:challenge},404)
   await admin('login',{username:'admin',password})
   await admin('console/site-review',{id:applied.id,status:'APPROVED'},400)
   await admin('console/site-review',{id:applied.id,status:'APPROVED',verified:true})
   progress('公开申请、下载与放置验证文件、管理员核对后通过，缺少核对时拒绝')
   await p.getByRole('button',{name:'刷新进度',exact:true}).click()
   await p.getByText(/站点已开通/).waitFor()
   await p.keyboard.press('Escape')
   await p.setViewportSize({width:1440,height:980})
   await p.locator('input[autocomplete=username]').fill(name)
   await p.locator('input[autocomplete=current-password]').fill(password)
   await p.locator('.sign button.primary').click()
   await p.locator('nav').getByText('站点管理',{exact:true}).click()
   await p.getByRole('button',{name:'接入广告',exact:true}).click()
   const widget=p.getByRole('region',{name:'发布商广告接入'})
   await widget.locator('.code pre').waitFor()
   const actual=()=>sql("SELECT COUNT(*) FROM ledger WHERE site='"+site+"'")
   assert.equal(actual(),'0')
   await owner('login',{username:name,password})
   if(deployed){
     // Before a second slot, custom targeting, test campaigns or credentials exist, the
     // unmodified snippet must receive an actual launch creative. Keep it below the fold
     // so the later CPC/vCPM checks start with an empty ledger.
     const first=await widget.locator('.code pre').innerText()
     assert.equal(first.split('\n').length,2)
     assert.ok(first.includes(base+'/sdk.js')&&first.includes(slot)&&!first.includes('data-category'))
     const demo=await browser.newPage({viewport:{width:390,height:844}})
     try{
       tag='<div style="height:1400px"></div>'+first
       await demo.goto(origin)
       await demo.waitForFunction(()=>window.states.some(e=>e.state==='rendered'),undefined,{timeout:12000})
       const frame=demo.frameLocator('.adpulse-ad iframe')
       assert((await frame.locator('#ad strong').innerText()).length>2)
       assert(await frame.locator('#ad img').evaluate(i=>i.complete&&i.naturalWidth>0))
       assert.equal(await demo.evaluate(()=>window.states.some(e=>['display','viewable'].includes(e.state))),false)
       assert.equal(actual(),'0')
       progress('审核后使用默认两行代码，未新增专属计划即可加载预置素材，屏外未产生展示和费用')
     }finally{await demo.close();tag=''}
   }
   const second=site.toUpperCase()+'_SIDE'
   await widget.getByText('管理广告位',{exact:true}).click()
   await p.getByRole('button',{name:'新增广告位',exact:true}).click()
   const edit=p.getByRole('dialog',{name:'新增广告位'})
   await edit.getByPlaceholder('例如 频道首屏').fill('专栏尾部')
   await edit.getByPlaceholder('例如 NEWS_HOME').fill(second)
   await edit.getByLabel('素材版式').selectOption('VERTICAL')
   const created=p.waitForResponse(r=>r.url().endsWith('/console/slot'))
   await edit.getByRole('button',{name:'保存',exact:true}).click()
   assert.equal((await created).status(),200)
   await p.getByText(second,{exact:true}).first().waitFor()
   await p.locator('nav').getByText('站点管理',{exact:true}).click()
   await p.getByRole('button',{name:'接入广告',exact:true}).click()
   await widget.locator('.code pre').waitFor()
   await widget.getByRole('button',{name:'全选已启用'}).click()
   await widget.getByText('1 个 SDK + 2 个广告位',{exact:true}).waitFor()
   const web=await widget.locator('.code pre').innerText()
   // Isolated clipboard sink so QA never changes the desktop clipboard.
   await p.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async s=>{window.qaCopy=s}}}))
   await widget.getByRole('button',{name:'复制投放代码',exact:true}).click()
   await widget.getByText('已复制',{exact:true}).waitFor()
   assert.equal(await p.evaluate(()=>window.qaCopy),web)
   assert.equal(web.split('\n').length,3)
   assert.equal((web.match(/sdk\.js/g)||[]).length,1)
   assert(web.includes(base+'/sdk.js')&&web.includes(slot)&&web.includes(second)&&!/(endpoint|key|token|pass=)/i.test(web))
   await fits(p);showSafe=true
   await p.screenshot({path:out+'/web-install.png'})
   await p.setViewportSize({width:390,height:844})
   await fits(p)
   await p.screenshot({path:out+'/web-install-mobile.png'})
   await p.setViewportSize({width:1440,height:980})
   const buyer=client(base)
   await buyer('login',{username:'advertiser',password})
   for(const [item,category,mode,title,image] of [[1,'sports','CPC','跑团招募 · 迎接下一个清晨','prod-1-shoe'],[3,'camera','VCPM','记录城市微光 · 轻装出发','prod-3-camera']]){
     const campaign=await buyer('console/create',{policy:'BROAD',title,image:'/mall/images/'+image+'.jpg',productId:item,category,mode,budget:900,daily:20,price:mode==='CPC'?.30:10,media:site,requestId:randomUUID()})
     await admin('console/review',{id:campaign.id,status:'APPROVED'})
   }
   assert.equal((await owner('console/connect-status?site='+site)).info.issuedAt,null)
   const html=web.replace('data-slot="'+slot+'"','data-slot="'+slot+'" data-category="sports"')
     .replace('data-slot="'+second+'"','data-slot="'+second+'" data-category="camera"')
   tag=html
   const cdp=await adPage.context().newCDPSession(adPage)
   await cdp.send('Network.enable')
   await cdp.send('Network.setCookieControls',{enableThirdPartyCookieRestriction:true,disableThirdPartyCookieMetadata:true,disableThirdPartyCookieHeuristics:true})
   const webState=async (s,state)=>adPage.waitForFunction(([slot,status])=>window.states.some(d=>d.slot===slot&&d.state===status),[s,state],{timeout:10500})
   await adPage.goto(origin)
   try{
    await Promise.all([webState(slot,'viewable'),webState(second,'viewable')])
   }catch{
     await adPage.screenshot({path:out+'/web-problem.png'})
     const detail=await Promise.all(adPage.frames().map(f=>f.evaluate(()=>{
       const img=document.querySelector('#ad img')
       return {url:location.pathname,visible:document.visibilityState,ready:document.readyState,img:img&&[img.complete,img.naturalWidth,!!img.src],hidden:document.querySelector('#ad')?.hidden,frames:[...document.querySelectorAll('iframe')].map(el=>[el.style.display,el.clientWidth,el.clientHeight])}
     }).catch(()=>null)))
     console.error('Web QA events',JSON.stringify(timeline),JSON.stringify(detail))
     throw Error('极简广告未可见 '+JSON.stringify(sniff)+' '+JSON.stringify(await adPage.evaluate(()=>window.states)))
   }
   await fits(adPage)
   assert.equal(await adPage.locator('.adpulse-ad iframe').count(),2)
   assert.equal(await adPage.locator('script[src$="sdk.js"]').count(),1)
   assert.equal(await adPage.evaluate(()=>Array.from(document.querySelectorAll('iframe')).every(f=>!f.contentDocument)),true)
   assert(!/(pass|key|token|event|ticket|user|receipt)/i.test(await adPage.evaluate(()=>JSON.stringify(window.states))))
   assert.equal(actual(),'1','仅 vCPM 可见曝光记账')
   const unit=s=>adPage.frameLocator('[data-slot="'+s+'"] iframe')
   const anchorWeb=unit(slot).getByRole('link',{name:/查看详情/})
   assert((await anchorWeb.innerText()).includes('跑团招募'))
   assert((await unit(second).getByRole('link').innerText()).includes('城市微光'))
   await adPage.screenshot({path:out+'/web-publisher-mobile.png'})
   await anchorWeb.evaluate(a=>a.click())
   await sleep(150)
   assert.equal(actual(),'1','脚本点击不得记账')
   const [webTab]=await Promise.all([adPage.waitForEvent('popup'),anchorWeb.click()])
   try{
    try{await webTab.waitForURL(u=>u.pathname.startsWith('/mall/'),{timeout:9000,waitUntil:'commit'})}
    catch{throw Error('点击跳转失败 '+JSON.stringify(sniff)+' '+JSON.stringify(await adPage.evaluate(()=>window.states.map(s=>s.state))))}
    assert(await webTab.evaluate(()=>!window.opener))
   }finally{await webTab.close()}
   await webState(slot,'click')
   assert.equal(actual(),'2','网页展示、点击应各记一笔')
   await adPage.evaluate(src=>{
     const s=document.createElement('script');s.src=src;document.head.append(s)
     const copy=document.querySelector('.adpulse-ad').cloneNode(false)
     copy.dataset.slot='UNASSIGNED';document.body.append(copy)
   },base+'/sdk.js')
   await adPage.waitForSelector('[data-slot=UNASSIGNED][data-adpulse-state=failed], [data-slot=UNASSIGNED][data-adpulse-state=blocked]',{state:'attached'})
   assert.equal(await adPage.locator('.adpulse-ad iframe').count(),2)
   assert.equal(sniff.filter(([path])=>path==='/ads/web/fill').length,2)
   await unit(second).getByRole('button',{name:'关闭广告'}).click()
   await webState(second,'closed')
   assert.equal(await adPage.locator('.adpulse-ad iframe').count(),1)
   const stats=await owner('console/developer?site='+site+'&days=1')
   assert.equal(stats.rows.reduce((n,s)=>n+Number(s.income),0),248000)
   assert(!stats.slots.some(s=>s.liveAt))
   const list=await owner('console/developer?site='+site+'&days=1&slot='+slot+'&receipts=1&channel=web')
   assert(list.logs.some(x=>x.operation==='CLICK')&&list.logs.every(x=>x.channel==='web'))
   await widget.getByText('刷新进度',{exact:true}).click()
   await widget.getByText(/已收到网页展示/).waitFor()
   await p.screenshot({path:out+'/web-receipts.png'})
   progress('纯静态网页、禁第三方 Cookie、一个 SDK 两种版式、脚本点击过滤、CPC 与 vCPM 各结算一次，发布商模拟收入 0.248 元')
   const webCount=Number(actual())
   await widget.getByRole('button',{name:'网页预览',exact:true}).click()
   tag=await widget.locator('.code pre').innerText()
   assert(tag.includes(site)&&tag.includes(slot)&&tag.includes(base+'/adpulse.js')&&!tag.includes('endpoint')&&!tag.includes('key'))
   await fits(p);showSafe=true
   await p.screenshot({path:out+'/publisher-preview.png'})
   const ledger=()=>String(Number(actual())-webCount)
   assert.equal(ledger(),'0')
   const sample=async()=>{
    await adPage.goto(origin)
    try{await adPage.getByRole('button',{name:'测试点击'}).click({timeout:8000})}
    catch{throw Error('第三方样站没有收到可点击广告，状态码 '+JSON.stringify(sniff))}
    await adPage.getByText('点击已回传',{exact:true}).waitFor()
    await sleep(1500)
    await fits(adPage)
   }
   await sample()
   await adPage.screenshot({path:out+'/widget-mobile.png'})
   assert((await adPage.evaluate(()=>window.states.map(s=>s.state))).includes('viewable'),'广告可见回执未到达')
   await widget.getByText('刷新进度',{exact:true}).click()
   await widget.getByText(/网页预览通过/).waitFor()
   progress('发布商登录与网页预览，独立站点收到可见展示及点击回执')
   await widget.getByRole('button',{name:'深度接入',exact:true}).click()
   const [envFile]=await Promise.all([p.waitForEvent('download'),widget.getByRole('button',{name:/下载配置/}).click()])
   const env=fs.readFileSync(await envFile.path(),'utf8')
   assert(env.includes('ECO_ORIGIN='+origin)&&env.includes('ECO_SLOT='+slot)&&/ECO_KEY=\r?\n/.test(env))
   tag=await widget.locator('.code pre').innerText()
   assert(tag.includes('data-endpoint="/adpulse"'))
   await p.setViewportSize({width:390,height:844})
   await fits(p)
   await p.screenshot({path:out+'/publisher-launch-mobile.png'})
   const connect='console/connect-status?site='+site
   await guest(connect,undefined,401)
   await owner('console/connect-status?site=news',undefined,403)
   const auth=await owner('console/rotate',{site})
   const config={ECO_API:base+'/api',ECO_SITE:site,ECO_SLOT:slot,ECO_ORIGIN:origin,ECO_KEY:auth.sandboxKey}
   adapter=createPublisher(config);await adapter.check()
   preview=previewPage(adapter)
   await sample()
   assert.equal(ledger(),'0')
   assert(!preview.includes(auth.sandboxKey))
   const send=(fields,source=origin)=>fetch(origin+'/adpulse',{method:'POST',headers:{Origin:source,'Content-Type':'application/json'},body:JSON.stringify({site,slot,...fields})})
   const req={requestId:randomUUID()}
   assert.equal((await send(req,'https://other.example')).status,403)
   assert.equal((await send({...req,slot:'OTHER'})).status,403)
   for(const field of ['visitor','subject','environment','ticket','key','contact'])assert.equal((await send({...req,[field]:'invalid'})).status,400)
   assert.equal((await send({type:'CLICK',eventToken:'unknown',eventId:randomUUID()})).status,403)
   const packet=await (await send(req)).json()
   assert.equal(packet.preview,true)
   assert.match(packet.eventToken,/^[0-9a-f-]{36}$/)
   assert.equal((await send({type:'CLICK',eventToken:packet.eventToken,eventId:randomUUID()})).status,409)
   const ev={type:'DISPLAY',eventToken:packet.eventToken,eventId:randomUUID()}
   assert((await (await send(ev)).json()).accepted)
   assert((await (await send(ev)).json()).duplicate)

   progress('沙箱账单为零，站点与广告位限制、重复展示和点击顺序校验通过')
   const advertiser=client(base)
   await advertiser('login',{username:'advertiser',password})
   const c=await advertiser('console/create',{policy:'BROAD',title:'城市手记独享 · 今日户外',image:'/mall/images/prod-2-headphone.jpg',productId:2,category:'audio',mode:'CPC',budget:900,daily:20,price:.3,media:site,requestId:randomUUID()})
   await admin('console/review',{id:c.id,status:'APPROVED'})
   await assert.rejects(createPublisher({...config,ECO_ENV:'live'}).check(),{status:403})
   adapter=createPublisher({...config,ECO_ENV:'live',ECO_KEY:auth.key})
   const [verified]=await adapter.check()
   assert.equal(verified.data.slot,slot)
   assert.throws(()=>previewPage(adapter))
   preview=''
   await adPage.goto(origin)
   const anchor=adPage.getByRole('link',{name:/查看详情/})
   try{await anchor.waitFor()}catch{throw Error('样站正式广告未显示 '+JSON.stringify(sniff)+' '+JSON.stringify(await adPage.evaluate(()=>window.states)))}
   assert(new URL(await anchor.getAttribute('href')).hostname==='localhost')
   assert.equal(await adPage.locator('aside').getByText(/聚量演示/).count(),0)
   await adPage.getByRole('button',{name:'为什么看到此广告'}).click()
   await adPage.getByText(/此组件不读取/).waitFor()
   await sleep(1350)
   const click=adPage.waitForResponse(r=>r.request().method()==='POST'&&r.url()===origin+'/adpulse'&&r.request().postDataJSON()?.type==='CLICK')
   const landing=await anchor.getAttribute('href')
   let confirmSent=false,early=false
   await adPage.route(origin+'/adpulse',async route=>{
     if(route.request().postDataJSON()?.type!=='CLICK')return route.continue()
     await sleep(400)
     const res=await route.fetch()
     confirmSent=true
     await route.fulfill({response:res})
   })
   adPage.context().on('request',req=>{
     if(req.isNavigationRequest()&&req.url().startsWith(landing.split('#')[0])&&!confirmSent)early=true
   })
   const [clicked,detail]=await Promise.all([click,adPage.waitForEvent('popup'),anchor.click()])
   await detail.waitForURL(u=>u.href.startsWith(landing.split('#')[0]),{timeout:10000,waitUntil:'commit'})
   assert(confirmSent&&!early,'商城应在点击确认后打开')
   assert(await detail.evaluate(()=>!window.opener))
   await detail.close()
   assert.equal(clicked.status(),200)
   const trace=clicked.headers()['x-trace-id']
   const status=await owner(connect+'&slot='+slot+'&trace='+trace)
   assert(status.steps.some(s=>s.channel==='live'&&s.operation==='DISPLAY'))
   assert.equal(status.logs.length,1);assert.equal(status.logs[0].operation,'CLICK')
   assert(!JSON.stringify(status).includes(auth.key)&&!JSON.stringify(status).includes(auth.sandboxKey))
   assert.equal(ledger(),'1')
   progress('正式计划创建和审核、第三方展示与点击、打开商城、按回执查询、仅一笔模拟扣费')
   await adPage.getByRole('button',{name:'关闭广告'}).click()
   assert.equal(await adPage.locator('aside').count(),0)
   await widget.getByText('刷新进度',{exact:true}).click()
   await widget.getByText(/已收到正式展示/).waitFor()
   await widget.getByText('排查问题 · 查找接口回执').click()
   await widget.getByLabel('查找接口回执').fill(trace)
   await widget.getByLabel('查找接口回执').press('Enter')
   await widget.getByText(trace,{exact:true}).waitFor()
   await fits(p)
   await owner('console/rotate',{site})
   assert.equal((await send({requestId:randomUUID()})).status,403)
   assert.equal(ledger(),'1')
   assert.deepEqual(errors,[])
   progress('查找接口回执、关闭广告、轮换凭证和旧凭证失效')
   return '独立博客以公开页面注册、核验文件、获批。禁用第三方 Cookie 和未生成密钥的情况下，单条 SDK 同屏展示横竖两个广告，CPC 与 vCPM 各结算一次，分成 0.248 元。运行双工具包，验证网页预览、沙箱、深度接入、追踪、凭证轮换与权限隔离。'
 }catch(e){
   if(showSafe)await p.screenshot({path:out+'/connect-trouble.png'}).catch(()=>{})
   throw e
 }finally{await p.close();await adPage.context().close();server.closeAllConnections();server.close()}
}
