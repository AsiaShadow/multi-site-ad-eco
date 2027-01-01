// All addresses are fixed loopback endpoints. No certificate bypass flags or system-wide CA edits.
import {firefox} from 'playwright-core'
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import https from 'node:https'
import {once} from 'node:events'
import {randomBytes,X509Certificate} from 'node:crypto'
import {demoPassword} from './windows/demo-users.mjs'
import {qaClient} from './v4-connect.mjs'
import {testOnce,testCenter,testSession} from './windows-once.mjs'
import {setTimeout as delay} from 'node:timers/promises'
const lab=path.resolve(process.argv[2])
assert(path.dirname(lab)===path.resolve('.runtime')&&/^ws-ab-tls[0-9]+$/.test(path.basename(lab)))
const run=process.argv[3]||'visit'
const root=path.join(lab,'publisher-qa')
const proof=path.join(lab,'proof')
const tmp=fs.mkdtempSync(path.join(root,'browser-'))
const fb=firefox.executablePath()
assert(path.resolve(fb).startsWith(path.resolve('.runtime/firefox-test')+path.sep))
const policy=path.join(path.dirname(fb),'distribution/policies.json')
assert(!fs.existsSync(policy),'Existing policy, use a clean Playwright test runtime')
fs.mkdirSync(path.dirname(policy),{recursive:true})
let html='<h1>Publisher TLS ok</h1>',challenge=''
const base='https://127.0.0.1:18443/ads'
const server=https.createServer({cert:fs.readFileSync(path.join(root,'publisher.crt')),key:fs.readFileSync(path.join(root,'publisher.key'))},(req,res)=>{
 res.setHeader('Cache-Control','no-store')
 if(req.url==='/.well-known/adpulse.txt')return res.end(challenge)
 res.setHeader('Content-Type','text/html;charset=UTF-8')
 res.end(html)
})
server.listen(0,'127.0.0.1')
await once(server,'listening')
const blog=(run==='sibling'?'https://127.0.0.1:':'https://localhost:')+server.address().port
let browser,adminClient,publisher,placement
const matchRun=run.startsWith('match')
async function launch(withAds,automatic=false) {
 const roots=[path.join(root,'publisher-root.crt')]
 if(withAds)roots.push(path.resolve('.runtime/acme-fixture/root.crt'))
 for(const r of roots)assert(new X509Certificate(fs.readFileSync(r)).ca)
 const pol={policies:{Certificates:{Install:roots,ImportEnterpriseRoots:false},DisableTelemetry:true,DisableFirefoxStudies:true}}
 fs.writeFileSync(policy,JSON.stringify(pol),{flag:'wx'})
 const profile=fs.mkdtempSync(path.join(tmp,'empty-'))
 assert.deepEqual(fs.readdirSync(profile),[])
 try{
  browser=await firefox.launchPersistentContext(profile,{headless:true,viewport:{width:1100,height:768},
    ignoreHTTPSErrors:false,locale:'zh-CN',timeout:75000,
    firefoxUserPrefs:{'network.cookie.cookieBehavior':automatic?0:1,'network.proxy.type':0,'security.enterprise_roots.enabled':false,'network.http.speculative-parallel-limit':0,'network.dns.disablePrefetch':true}})
  assert.deepEqual(await browser.cookies(),[])
  const p=browser.pages()[0]||await browser.newPage()
  const reqs=[],events=[],errors=[]
  p.on('pageerror',err=>errors.push(String(err).slice(0,140)))
  p.on('request',r=>reqs.push(new URL(r.url()).pathname))
  p.on('response',r=>{if(r.url().startsWith(base))events.push([new URL(r.url()).pathname,r.status()])})
  p.on('requestfailed',r=>errors.push([new URL(r.url()).pathname,r.failure()?.errorText]))
  if(run==='session')return await testSession({p,base})
  if(run==='center')return await testCenter({p,base,proof})
  if(run==='once'||run==='sibling')return await testOnce({p,base,proof,admin:adminClient,blog,publisher,automatic})
  if(run==='portal'||run==='builtin'){
    p.setDefaultTimeout(18000)
    if(run==='builtin'){
      await p.setViewportSize({width:1440,height:950})
      for(const [site,url,slot] of [['news','18445/news/','NEWS_FEED'],['news','18445/news/#/article/1','NEWS_BOTTOM'],['reels','18446/reels/#/watch/1?fromStart=1','REELS_CARD']]){
        await p.goto('https://127.0.0.1:'+url)
        const where='.adpulse-ad[data-site="'+site+'"][data-slot="'+slot+'"]'
        await p.locator(where+' iframe').waitFor({state:'visible'})
        await p.locator(where).scrollIntoViewIfNeeded()
        const f=p.frameLocator(where+' iframe')
        await f.locator('#choice').waitFor({state:'visible'})
        await f.locator('#ad[href]').waitFor()
        assert.equal(await p.locator('script[src="'+base+'/sdk.js"]').count(),1)
        assert.equal(await p.locator(where).count(),1)
        await p.screenshot({path:path.join(proof,'guest-'+slot+'.png')})
        console.log('PASS guest SDK placement',site,slot,'with consent UI, one script, one placement')
      }
    }
    await p.goto(base+'/')
    await p.locator('.sign input[autocomplete=username]').fill('news')
    await p.locator('.sign input[type=password]').fill(demoPassword)
    await p.locator('.sign button.primary').click()
    await p.locator('nav').getByText('站点管理',{exact:true}).click()
    await p.getByRole('button',{name:'接入广告',exact:true}).click()
    await p.getByRole('button',{name:'极简投放',exact:true}).waitFor()
    await p.getByRole('button',{name:'全选已启用'}).click()
    const snippet=await p.locator('.dialog pre').first().innerText()
    assert.equal(snippet.split('sdk.js').length,2)
    assert(snippet.includes('NEWS_FEED')&&snippet.includes('NEWS_BOTTOM')&&!snippet.includes('key='))
    await p.screenshot({path:path.join(proof,run+'-portal.png')})
    console.log('PASS Windows news publisher UI, site center to code generator, 2 slots, no server key')
    return
  }
  if(withAds&&matchRun){
    await verifyMatch(p,automatic)
    return
  }
  await p.goto(blog,{timeout:25000})
  assert.equal(p.url(),blog+'/')
  assert((await p.locator('h1').innerText()).length>0)
  assert.equal(reqs[0],'/')
  if(run==='check'){console.log('PASS Firefox temporary issuer policy and HTTPS publisher');return}
  await p.waitForFunction(()=>window.broken||window.signals.includes('viewable'),undefined,{timeout:24000})
    .catch(async()=>{
      await p.screenshot({path:path.join(proof,'firefox-issue.png')})
      const frames=await Promise.all(p.frames().map(f=>f.evaluate(async()=>{
        const el=document.querySelector('iframe,#ad')
        const io=el&&await Promise.race([new Promise(r=>new IntersectionObserver(([e])=>r([e.isIntersecting,e.intersectionRatio,e.isVisible])).observe(el)),new Promise(r=>setTimeout(()=>r(null),900))])
        return {status:window.signals,hidden:document.hidden,box:el?.getBoundingClientRect().toJSON(),io,img:document.querySelector('img')?.naturalWidth}
      })))
      throw Error(JSON.stringify({errors,events,reqs,frames}))
    })
  const data=await p.evaluate(()=>({broken:window.broken,signals:window.signals}))
  assert.equal(reqs[1],'/ads/sdk.js')
  if(!withAds){
    assert(data.broken&&!data.signals.length&&!reqs.includes('/ads/web/open'))
    assert(errors.some(([url,err])=>url.endsWith('/sdk.js')&&/UNKNOWN_ISSUER|BAD_CERT|SEC_ERROR|SSL/.test(err)))
    console.log('PASS no trusted ad issuer, new Firefox profile: SDK fails and no fill, impression or click request',errors[0][1])
  }else{
    assert(!data.broken)
    for(const state of ['rendered','display','viewable'])assert(data.signals.includes(state))
    for(const url of ['sdk.js','web/open','web/frame','web/fill','web/event'])assert(events.some(([uri,status])=>uri==='/ads/'+url&&status===200),url)
    assert(!reqs.includes('/ads/')&&!reqs.some(n=>n.includes('login')))
    assert.equal((await browser.cookies(base)).length,0)
    const frame=p.frameLocator('.adpulse-ad iframe')
    await frame.locator('#ad').waitFor({state:'visible'})
    assert(await frame.locator('img').evaluate(i=>i.complete&&i.naturalWidth>0))
    await p.screenshot({path:path.join(proof,'first-'+run+'.png')})
    await p.setViewportSize({width:390,height:800})
    await delay(350)
    await p.screenshot({path:path.join(proof,'first-mobile-'+run+'.png')})
    const title=await frame.locator('strong').innerText()
    const landing=await frame.locator('#ad').getAttribute('href')
    assert(landing?.startsWith('https://127.0.0.1:18444/mall/'),'Only follow test Mall links')
    const [popup]=await Promise.all([browser.waitForEvent('page',{timeout:14000}),frame.locator('#ad').click()])
    await popup.waitForURL(url=>url.href.startsWith('https://127.0.0.1:18444/mall/'),{timeout:20000})
    await popup.locator('.prod-name').first().waitFor({timeout:20000})
    assert.equal(events.filter(([uri,status])=>uri==='/ads/web/event'&&status===200).length,3)
    data.signals=await p.evaluate(()=>window.signals)
    assert(data.signals.includes('click'))
    await popup.close()
    console.log('PASS click confirmed and HTTPS Mall opened in separate tab, verified with the same empty profile')
    fs.writeFileSync(path.join(proof,'first-'+run+'.json'),JSON.stringify({browser:await p.evaluate(()=>navigator.userAgent),blog,emptyProfile:true,thirdPartyCookies:false,ignoreHTTPSErrors:false,issuerOnly:true,title,events,signals:data.signals},null,2))
    console.log('PASS new Firefox profile, first navigation to independent publisher; no ads history, cookies, leaf import or exception; third-party cookies disabled')
    console.log('PASS',title,events.map(([u,s])=>u+'='+s).join(' '),data.signals.join(','))
  }
 }finally{await browser?.close();browser=null;fs.unlinkSync(policy)}
}
async function verifyMatch(p,automatic){
 const mall='https://127.0.0.1:18444/mall/'
 const own=await browser.newPage()
 const mode=automatic?'cookie':'blocked'
 const counts=[]
 browser.on('response',r=>{
   const url=new URL(r.url())
   if(/recommend|web\//.test(url.pathname))counts.push([url.pathname,r.status()])
 })
 browser.on('pageerror',e=>console.log('pageerror',e.message.slice(0,128)))
 const saved=name=>path.join(proof,run+'-'+mode+'-'+name+'.png')
 const frame=p.frameLocator('.adpulse-ad iframe')
 const waitCard=async expected=>{
   await frame.locator('#choice').filter({hasText:expected}).waitFor({timeout:12000})
   await frame.locator('#ad[href]').waitFor({timeout:12000})
 }
 const open=async()=>{
   const [w]=await Promise.all([browser.waitForEvent('page',{timeout:9000}),frame.locator('#choice').click()])
   await w.locator('#ok').waitFor({timeout:8500})
   assert.match(await w.locator('#item').innerText(),/QuietMax/)
   assert.equal(await w.locator('#origin').innerText(),blog)
   return w
 }
 try{
   const recent=own.waitForResponse(r=>r.url().endsWith('/local/recommend'),{timeout:15000})
   await own.goto(mall+'#/product/2')
   await own.locator('.prod-name').filter({hasText:'QuietMax'}).waitFor({timeout:12000})
   assert.equal((await recent).status(),200)
   assert.equal(await own.evaluate(async site=>(await fetch('/mall/api/local/recommend',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({site,action:'grant',productId:3,challenge:'0'.repeat(64),host:location.origin})})).status,publisher),400)
   if(automatic){
     await own.locator('[data-auto-entry]:visible').first().click()
     await own.locator('#autoMore > summary').click()
     const [w]=await Promise.all([browser.waitForEvent('page'),own.getByText('合作网站商品推荐').click()])
     await w.locator('#ok').waitFor({timeout:9000})
     await w.selectOption('#site',publisher)
     await w.click('#ok')
     await w.locator('#note').filter({hasText:'已授权'}).waitFor({timeout:8500})
     await w.close()
     assert((await browser.cookies(base)).some(c=>c.name==='__Host-adchoice-'+publisher&&c.httpOnly&&c.secure))
   }
   await p.bringToFront()
   await p.goto(blog)
   if(!automatic){
     await waitCard('商品推荐')
     assert.doesNotMatch(await frame.locator('#reason').innerText(),/授权/)
     const cancel=await open()
     await cancel.click('#cancel')
     await p.bringToFront()
     assert(!counts.some(([url])=>url.endsWith('/redeem')))
     const w=await open()
     await w.locator('main').screenshot({path:saved('confirm')})
     const redeemed=p.waitForResponse(r=>r.url().endsWith('/web/redeem'),{timeout:11000})
     await w.click('#ok')
     const result=await redeemed
     assert.equal(result.status(),200)
     const request=result.request().postDataJSON()
     const replay=await fetch(base+'/web/redeem',{method:'POST',headers:{Origin:new URL(base).origin,'Content-Type':'application/json'},body:JSON.stringify(request)})
     assert.equal(replay.status,403)
     if(!w.isClosed())await w.close()
     await p.bringToFront()
     assert(!(await browser.cookies(base)).some(c=>c.name.includes('adchoice')))
   }
   await waitCard('撤回推荐')
   const title=await frame.locator('strong').innerText()
   const reason=await frame.locator('#reason').innerText()
   assert.match(title,/QuietMax/)
   assert.match(reason,/已授权的商品浏览/)
   await p.screenshot({path:saved('matched')})
   if(!automatic){
     const key=await p.evaluate(site=>sessionStorage.getItem('adpulse.choice.https://127.0.0.1:18443.'+site),publisher)
     assert.match(key,/^[0-9a-f]{64}$/)
     const news=await adminClient('console/connect-status?site=news')
     const unit=news.slots.find(x=>x.enabled)
     assert(news.info.recommend&&unit)
     const call=async(route,origin,data)=>fetch(base+'/web/'+route,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({site:'news',slot:unit.code,...data})})
     assert.equal((await call('open',blog,{})).status,403)
     const pass=await call('open',news.info.origin,{}).then(r=>r.json())
     assert(pass.pass)
     const cross=await call('fill',new URL(base).origin,{pass:pass.pass,choice:key}).then(r=>r.json())
     assert.equal(cross.authorized,false)
     await p.reload()
     await waitCard('撤回推荐')
     assert.match(await frame.locator('#reason').innerText(),/已授权的商品浏览/)
     console.log('PASS blocked cookies, refusal, one-use grant, exact match after reload and no replay on built-in news')
     await frame.locator('#choice').click()
   }else{
     await own.goto(mall+'recommend.html')
     await own.locator('article button').click({timeout:9000})
     await own.locator('#note').filter({hasText:'已撤回'}).waitFor()
     await p.bringToFront();await p.reload()
   }
   await waitCard('商品推荐')
   assert.doesNotMatch(await frame.locator('#reason').innerText(),/已授权/)
   await p.screenshot({path:saved('revoked')})
   if(!automatic){
     const w=await open()
     await w.click('#ok')
     await p.bringToFront()
     await waitCard('撤回推荐')
     await adminClient('console/partner-privacy',{site:publisher,enabled:false})
     await p.reload()
     await frame.locator('#ad[href]').waitFor({timeout:12000})
     assert.equal(await frame.locator('#choice').count(),0)
     assert.doesNotMatch(await frame.locator('#reason').innerText(),/已授权/)
     await adminClient('console/partner-privacy',{site:publisher,enabled:true})
     await p.reload()
     await waitCard('商品推荐')
     assert.doesNotMatch(await frame.locator('#reason').innerText(),/已授权/)
     console.log('PASS product substitution rejected and admin permission reset does not restore old authorization')
   }
   console.log('PASS',mode,title,reason,'then revoked and served generic ad')
   fs.writeFileSync(path.join(proof,run+'-'+mode+'.json'),JSON.stringify({mode,title,reason,revoked:true,counts},null,2))
 }catch(e){
   console.log('HTTP history',JSON.stringify(counts))
   for(const page of browser.pages()){
     console.log('state',new URL(page.url()).pathname,await page.locator('#note').allTextContents().catch(()=>[]))
     await page.screenshot({path:saved('failed-'+browser.pages().indexOf(page))}).catch(()=>{})
   }
   throw e
 }
}
try{
 if(['builtin','portal','center','session'].includes(run))await launch(true)
 else if(run==='check'){await launch(false)}
 else{
  const config=JSON.parse(fs.readFileSync(path.join(lab,'A/ads/config.json')))
  assert(config.publicOrigin+'/ads'===base && config.origins.mall==='https://127.0.0.1:18444')
  const site='play'+randomBytes(3).toString('hex')
  const guest=qaClient(base),admin=qaClient(base)
  const data=await guest('console/onboard',{username:'blog_'+site,password:randomBytes(14).toString('hex'),site,origin:blog,name:'行摄周记',mediaType:'OTHER',creativeFormat:'STANDARD',note:'独立发布商的首次访问演练'})
  challenge=data.challenge
  assert(challenge&&await fetch(blog+'/.well-known/adpulse.txt').then(r=>r.text())===challenge)
  await admin('login',{username:'admin',password:demoPassword})
  await admin('console/site-review',{id:data.id,status:'APPROVED',verified:true})
  const slot=site.toUpperCase()+'_FEED'
  console.log('PASS independent HTTPS origin, public application, file and approval; no publisher keys or login in visitor page')
  html=`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>行摄周记</title>
  <style>*{box-sizing:border-box}body{margin:0;background:#faf9f6;color:#202e31;font:16px/1.85 system-ui}main{max-width:820px;margin:auto;padding:25px 20px}header{font-size:14px;letter-spacing:3px;color:#306557;font-weight:700;padding-bottom:12px;border-bottom:1px solid #bccbc7}h1{margin:18px 0 8px;line-height:1.42;font-size:clamp(24px,4vw,40px)}p{margin:12px 0 20px}small{color:#577270}h2{font-size:21px;margin:25px 0 8px}</style>
  <main><header>行摄周记　/　城市慢行</header><h1>日出之前，沿江走一段路</h1><small>周末路线 · 4 分钟阅读</small>
  <p>从老码头出发，在桥头拐进滨水步道。清晨的雾还没散，第一班渡轮正从对岸缓缓驶来。</p>
  <script>window.signals=[];window.broken=false;document.addEventListener('adpulse:state',e=>signals.push(e.detail.state))</script>
  <script async src="${base}/sdk.js" onerror="window.broken=true"></script>
  <div class="adpulse-ad" data-site="${site}" data-slot="${slot}"></div>
  <h2>把相机留在肩上</h2><p>等骑行的人穿过长廊，让斜照进来的光把影子拉长。快门按下时，水面刚好泛起一圈涟漪。</p></main></html>`
  if(matchRun||run==='once'||run==='sibling'){
    adminClient=admin;publisher=site;placement=slot
    await admin('console/partner-privacy',{site,enabled:true})
    const state=await admin('console/connect-status?site='+site)
    assert(state.info.webReady&&state.info.recommend&&!state.info.checkedAt)
    await launch(true)
    if(run!=='sibling')await launch(true,true)
  }else{
    await launch(false)
    await launch(true)
  }
 }
}finally{server.close();server.closeAllConnections()}
