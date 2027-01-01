// Loopback-only defensive acceptance. Use only temporary identities in the dedicated QA database.
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {randomUUID} from 'node:crypto'
import {setTimeout as sleep} from 'node:timers/promises'
import {qaClient,listenUnusedOrigin} from './v4-connect.mjs'
export async function webAcceptance({base,password,sql,browser,out}){
 assert.equal(base,'http://localhost:18281/ads')
 assert.equal(sql('SELECT DATABASE()'),'eco_qa_ads')
 const name='pw'+randomUUID().replaceAll('-','').slice(0,8),site=name,slot=name.toUpperCase()+'_FEED'
 const two=name.toUpperCase()+'_NEXT'
 const panel='<!doctype html><meta charset=utf-8><title>静态网页</title><main style="max-width:680px;margin:auto"><h1>本周摄影笔记</h1><div style="height:1550px"></div><div id="slot" class="adpulse-ad" data-category="camera" data-site="'+site+'" data-slot="'+two+'"></div></main><script src="'+base+'/sdk.js"></script>'
 const server=createServer((r,s)=>{s.setHeader('Content-Type','text/html;charset=utf-8');s.end(panel)})
 const host=await listenUnusedOrigin(server,sql),hub=new URL(base).origin
 const user=qaClient(base),admin=qaClient(base),buyer=qaClient(base)
 const send=(path,body,origin=path==='open'?host:hub,headers={})=>fetch(base+'/web/'+path,{
    method:'POST',headers:{'Content-Type':'application/json',Origin:origin,...headers},body:JSON.stringify({site,slot,...body})})
 const ok=async res=>{assert.equal(res.status,200);assert(!res.headers.has('set-cookie'));return res.json()}
 const issue=async(category='sports')=> (await ok(await send('open',{category}))).pass
 const fill=async(category='sports')=>{const ad=await ok(await send('fill',{pass:await issue(category)}));assert(!ad.token&&!ad.requestId&&!ad.payer&&!ad.uid);return ad.event}
 const push=(event,type,more={})=>send('event',{type,event,...more})
 const count=table=>+sql("SELECT COUNT(*) FROM "+table+" WHERE site='"+site+"'")
 const credited=()=>count('ledger')
 const p=await browser.newPage({viewport:{width:720,height:720}})
 p.setDefaultTimeout(12000)
 try{
   await admin('login',{username:'admin',password})
   const applied=await user('console/onboard',{username:name,password,name:'周末摄影札记',site,origin:host,mediaType:'摄影博客',creativeFormat:'STANDARD',note:'本地隔离验收'})
   assert.equal((await send('open',{})).status,403)
   await admin('console/site-review',{id:applied.id,status:'APPROVED',verified:true})
   await user('login',{username:name,password})
   await user('console/slot',{site,code:two,label:'正文末尾'})
   await buyer('login',{username:'advertiser',password})
   for(const [category,mode,productId,asset] of [['sports','CPC',1,'1-shoe'],['camera','VCPM',3,'3-camera']]){
    const c=await buyer('console/create',{title:'QA 受控广告 · '+category,image:'/mall/images/prod-'+asset+'.jpg',policy:'BROAD',media:site,category,mode,productId,budget:50,daily:10,price:mode==='CPC'?.30:10,requestId:randomUUID()})
    await admin('console/review',{id:c.id,status:'APPROVED'})
   }
   const denied=await send('open',{},'https://unregistered.example')
   assert.equal(denied.status,403);assert(!denied.headers.has('access-control-allow-origin'))
   assert.equal((await send('open',{slot:'NEWS_FEED'})).status,403)
   for(const name of ['visitor','user','choice','productId','code','challenge','event','token','environment','key','subject','interest','ticket','price','revenue','url']){
     assert.equal((await send('open',{[name]:'not-allowed'})).status,400)
   }
   assert.equal((await send('open',{category:'not-in-catalog'})).status,400)
   assert.equal((await send('open',{category:'x'.repeat(2100)})).status,413)
   assert.equal(count('requests'),0)
   const frame=await fetch(base+'/web/frame?site='+site+'&slot='+slot)
   assert.match(frame.headers.get('content-security-policy'),new RegExp('frame-ancestors '+host+'$'))
   assert(!frame.headers.has('set-cookie'))
   const pass=await issue()
   assert.equal((await send('fill',{pass},host)).status,403)
   assert.equal((await send('fill',{pass,slot:two})).status,403)
   assert.equal((await send('fill',{pass},hub,{'User-Agent':'different-client'})).status,403)
   const parallel=await Promise.all(Array.from({length:6},()=>send('fill',{pass})))
   assert.equal(parallel.filter(r=>r.status===200).length,1)
   assert.equal(parallel.filter(r=>r.status===409).length,5)
   const a=await ok(parallel.find(r=>r.status===200))
   assert.equal(count('requests'),1)
   assert.equal((await push(a.event,'CLICK')).status,400)
   assert.equal((await push(a.event,'DISPLAY',{slot:two})).status,403)
   assert.equal((await push(a.event,'DISPLAY',{price:66})).status,400)
   assert.equal((await push(pass,'DISPLAY')).status,403)
   assert.equal((await push(a.event,'DISPLAY')).status,200)
   assert.equal((await push(a.event,'VIEWABLE')).status,400)
   await sleep(1160)
   assert.equal((await push(a.event,'VIEWABLE')).status,200)
   const clicks=await Promise.all(Array.from({length:12},()=>push(a.event,'CLICK')))
   assert(clicks.every(r=>r.status===200))
   assert.equal(credited(),1)
   const credit=()=>sql("SELECT balance FROM members WHERE site='"+site+"'")
   assert.equal(credit(),'240000')

   const rapid=await fill()
   await ok(await push(rapid,'DISPLAY'))
   await ok(await push(rapid,'CLICK'))
   assert.equal(credited(),1)
   assert.equal(count('traffic_cases'),1)
   const third=await fill()
   await ok(await push(third,'DISPLAY'))
   await sleep(470)
   await ok(await push(third,'CLICK'))
   assert.equal(credited(),1)
   assert.equal(count('traffic_cases'),2)
   assert.equal(sql("SELECT COUNT(*) FROM traffic_cases WHERE site='"+site+"' AND phase='HELD' AND reason LIKE '%60 秒%'"),'1')
   const held=Number(sql("SELECT MIN(request_id) FROM traffic_cases WHERE site='"+site+"'"))
   await admin('console/traffic',{id:held,requestId:held,site,phase:'INVALID',revision:1,reason:'复核后确认访问过快'})
   assert.equal(credit(),'240000')
   assert.equal(await ok(await push(rapid,'CLICK')).then(x=>x.accepted),true)
   assert.equal(credited(),1)
   const paused=await fill()
   await ok(await push(paused,'DISPLAY'))
   await user('console/slot',{site,code:slot})
   assert.equal((await push(paused,'CLICK')).status,403)
   assert.equal((await send('open',{})).status,403)
   await user('console/slot',{site,code:slot})
   const toggle=async channel=>admin('console/site-policy',{site,channel,revision:Number(sql("SELECT revision FROM site_policy WHERE site='"+site+"'"))})
   await toggle('PAUSED')
   assert.equal((await push(paused,'CLICK')).status,403)
   assert.equal((await send('open',{})).status,403)
   await toggle('DUAL')
   sql("UPDATE web_sessions SET expires=NOW(3)-INTERVAL 1 SECOND WHERE site='"+site+"'")
   assert.equal((await push(paused,'CLICK')).status,403)
   const request=await issue()
   sql("UPDATE web_sessions SET expires=NOW(3)-INTERVAL 1 SECOND WHERE site='"+site+"'")
   assert.equal((await send('fill',{pass:request})).status,403)
   const burst=await Promise.all(Array.from({length:17},(_,i)=>send('open',{},host,{'X-Forwarded-For':'192.0.2.'+(1+i)})))
   assert(burst.some(r=>r.status===429&&r.headers.get('retry-after')==='60'))
   assert(burst.every(r=>r.status===200||r.status===429))
   assert.equal(count('web_sessions'),12)
   assert.equal(credit(),'240000')
   const wait=state=>p.waitForFunction(value=>document.querySelector('#slot').dataset.adpulseState===value,state)
   // Browsers can suspend image decoding for a display:none cross-origin frame.
   // Observe the real decoder to ensure the card is shown first, without faking an exposure.
   await p.addInitScript(()=>{
     if(location.pathname!=='/ads/web/frame')return
     const native=HTMLImageElement.prototype.decode
     window.qaDecoded=[]
     HTMLImageElement.prototype.decode=function(){
       window.qaDecoded.push({width:innerWidth,height:innerHeight,rect:this.getBoundingClientRect().width})
       return native.call(this)
     }
   })
   await p.goto(host)
   await wait('rendered')
   await sleep(1500)
   assert.equal(credited(),1)
   const el=p.locator('#slot')
   const frameImage=p.frameLocator('#slot iframe').locator('#ad img')
   assert.deepEqual(await frameImage.evaluate(()=>window.qaDecoded),[],'屏外和隐藏状态不应等待图片解码')
   await el.scrollIntoViewIfNeeded()
   await wait('display')
   const decoded=await frameImage.evaluate(()=>window.qaDecoded)
   assert.ok(decoded.length>0&&decoded.every(x=>x.width>0&&x.height>0&&x.rect>0),'只允许已布局的可见广告解码并上报')
   await p.evaluate(()=>scrollTo(0,0))
   await sleep(1500)
   assert.equal(credited(),1,'滚出视口后取消可见计时')
   await el.scrollIntoViewIfNeeded()
   await wait('viewable')
   assert.equal(credited(),2)
   assert.equal(credit(),'248000')
   await p.screenshot({path:out+'/web-visible.png'})
   // Temporarily withhold the advertiser serving capability only on the isolated test database.
   const modes=sql("SELECT id FROM campaigns WHERE status='APPROVED' AND media IN ('all','"+site+"')").split(/\s+/).map(Number)
   assert(modes.length&&modes.every(n=>Number.isSafeInteger(n)&&n>0))
   const ids=modes.join(',')
   try{
     sql("UPDATE campaigns SET status='PAUSED' WHERE id IN ("+ids+")")
     await p.reload()
     await wait('empty')
     assert.equal(await el.locator('iframe').count(),0)
     assert.equal(credited(),2)
   }finally{sql("UPDATE campaigns SET status='APPROVED' WHERE status='PAUSED' AND id IN ("+ids+")")}
   await p.route('**/mall/images/*',r=>r.abort())
   await p.reload()
   await wait('failed')
   assert.equal(await el.locator('iframe').count(),0)
   assert.equal(credited(),2)
   assert.equal(sql("SELECT COUNT(*) FROM requests WHERE site='"+site+"' AND (uid IS NOT NULL OR freq_key IS NOT NULL)"),'0')
   assert.equal(sql("SELECT COUNT(*) FROM ledger l JOIN traffic_cases t ON t.request_id=l.request_id WHERE l.site='"+site+"'"),'0')
   assert.equal(sql("SELECT COUNT(*) FROM partners WHERE site='"+site+"' AND checked_at IS NOT NULL"),'0')
   return '审核前、错误来源、越权广告位、额外身份字段、超长请求、过期与跨渠道回执均拦截。6 次并发兑换只生成 1 次请求，12 次并发点击仅记 1 笔。过快和重复点击暂缓，判无效后仍不记账。加载、画面可见、图片解码后才上报。滚出视口重计时间，停站、停位、限频、无填充、素材异常通过。'
 }finally{
   await p.close()
   server.closeAllConnections()
   server.close()
 }
}
