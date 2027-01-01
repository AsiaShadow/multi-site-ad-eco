// These scenarios are limited to the fresh, disposable loopback installations
// created by windows-first-visit.mjs. Nothing here points at a deployed site.
import assert from 'node:assert/strict'
import path from 'node:path'
import fs from 'node:fs'
import {demoPassword} from './windows/demo-users.mjs'
import {qaClient} from './v4-connect.mjs'
import {setTimeout as sleep} from 'node:timers/promises'

const mall='https://127.0.0.1:18444/mall/'
const news='https://127.0.0.1:18445/news/'
const reels='https://127.0.0.1:18446/reels/#/watch/1?fromStart=1'
const modeName=allow=>allow?'cookie':'blocked'
function record(proof,name,summary){
 fs.writeFileSync(path.join(proof,name+'.json'),JSON.stringify(summary,null,2))
}
async function capture(p,proof,name,width){
 if(width)await p.setViewportSize({width,height:width<600?844:970})
 await sleep(350)
 assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'horizontal overflow '+name)
 await p.screenshot({path:path.join(proof,name+'.png'),animations:'disabled'})
}

export async function testOnce({p,base,proof,admin,blog,publisher,automatic}){
 const sibling=new URL(blog).hostname==='127.0.0.1'
 const browser=p.context(),mode=sibling?'sibling':modeName(automatic)
 const own=await browser.newPage()
 const log=[],history=[]
 browser.on('response',r=>{
   const {pathname}=new URL(r.url())
   if(/recommend|web\/|web-config|ad-requests/.test(pathname))log.push([pathname,r.status()])
 })
 const live=async()=> (await admin('console/interests',{action:'list',mode:'live',channel:'AUTO'})).rows.map(r=>r.id)
 const recent=async id=>{
   const saved=own.waitForResponse(r=>r.url().endsWith('/local/recommend')&&r.request().postDataJSON()?.action==='recent')
   await own.goto(mall+'#/product/'+id)
   await own.locator('.prod-name').filter({hasText:id===2?'QuietMax':'Alpha'}).waitFor()
   assert.equal((await saved).status(),200)
 }
 const panel=async()=>{
   await own.bringToFront()
   await own.locator('[data-auto-entry]:visible').first().click()
   await own.locator('#autoPanel').waitFor()
 }
 const show=async(site,slot,url,expected,name)=>{
   await p.bringToFront()
   await p.goto('about:blank')
   await p.goto(url)
   const box=p.locator('.adpulse-ad[data-slot="'+slot+'"]')
   await box.scrollIntoViewIfNeeded()
   await box.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}))
   const frame=box.frameLocator('iframe')
   await frame.locator('#ad[href]').waitFor()
   const reason=await frame.locator('#reason').innerText(),title=await frame.locator('strong').innerText()
   history.push({name,site,slot,title,reason})
   if(expected){
     assert.match(reason,/已授权的商品浏览/)
     // Creative copy can differ from the catalogue title. Check the actual product target without clicking.
     const landing=new URL(await frame.locator('#ad').getAttribute('href'))
     assert.equal(landing.origin+landing.pathname,mall)
     assert.equal(landing.hash.split('?')[0],'#/product/'+expected)
   }else assert.doesNotMatch(reason,/已授权/)
   if(name)await capture(p,proof,'once-'+mode+'-'+name)
   console.log('PASS',mode,site,name,title,reason)
 }
 try{
   browser.setDefaultTimeout(15000)
   await own.setViewportSize({width:1366,height:940})
   await p.setViewportSize({width:1440,height:950})
   assert.equal((await live()).length,0,'unexpected automatic audience on fresh install')
   await own.goto(mall)
   await panel()
   const targets=own.locator('#autoTargets input')
   await targets.first().waitFor()
   for(const site of ['news','reels',publisher]){
     const check=own.locator('#autoTargets input[value="'+site+'"]')
     assert.equal(await check.isChecked(),false)
     await check.check()
   }
   await capture(own,proof,'once-'+mode+'-consent')
   await own.locator('#autoConsent').click()
   await own.locator('#autoStatus').filter({hasText:/已授权\s*3\s*站/}).waitFor()
   assert((await browser.cookies(mall)).some(c=>c.name==='mall_auto_choice'&&c.httpOnly&&c.secure&&c.sameSite==='Strict'))
   await capture(own,proof,'once-'+mode+'-active',390)
   await own.getByRole('button',{name:'完成',exact:true}).first().click()
   await own.setViewportSize({width:1366,height:930})
   await recent(2)
   assert((await live()).includes('AUTO:mall:news:audio'))
   await show(publisher,publisher.toUpperCase()+'_FEED',blog,(automatic||sibling)?2:null,sibling?'partner':'independent')
   // A and B use separate ports in this test. Drop the hub's cookies as well so
   // no automatic audience can be recovered by the ad origin on the B sites.
   await browser.clearCookies({name:/^__Host-adchoice-/})
   assert(!(await browser.cookies(base)).some(c=>/adchoice/.test(c.name)))
   await show('news','NEWS_FEED',news,2,'news')
   await show('reels','REELS_CARD',reels,2,'reels')
   await own.bringToFront()
   await recent(3)
   await capture(own,proof,'once-'+mode+'-camera')
   await show('news','NEWS_BOTTOM',news+'#/article/1',3,'change')
   const native=await p.evaluate(()=>window.Eco.request('NEWS_BOTTOM','sports'))
   assert.equal(native?.matchType,'LINKED_PRODUCT')
   assert.equal(native.url.split('?')[0],mall+'#/product/3')
   assert((await live()).includes('AUTO:mall:news:camera'))
   assert(!(await live()).includes('AUTO:mall:news:audio'))
   assert(log.some(([url,status])=>url==='/mall/recommend-ticket'&&status===200))
   assert.equal(browser.pages().length,2)
   assert.equal(log.filter(([u])=>u.includes('/web/click')).length,0)
   await panel()
   await own.locator('#autoActive [data-revoke=news]').click()
   await own.locator('#autoStatus').filter({hasText:/已授权\s*2\s*站/}).waitFor()
   assert(!(await live()).includes('AUTO:mall:news:camera'))
   await show('news','NEWS_FEED',news,null,'revoked')
   const generic=await p.evaluate(()=>window.Eco.request('NEWS_BOTTOM','sports'))
   assert(generic&&!['LINKED_PRODUCT','LINKED_CATEGORY'].includes(generic.matchType))
   await show('reels','REELS_CARD',reels,3,'retained')
   await own.bringToFront()
   await own.locator('#autoReset').click()
   await own.locator('#autoTargets input[value="reels"]').waitFor()
   assert.equal((await live()).length,0)
   await show('reels','REELS_CARD',reels,null,'reset')
   assert.equal(browser.pages().length,2)
   record(proof,'once-'+mode,{mode,history,log})
   console.log('PASS',mode,'single shop consent, changing item, no ad interaction, live aggregate, native and web, independent and full revocation')
 }catch(e){
    console.log(JSON.stringify([history,log.slice(-17)]))
    for(const [page,label] of [[own,'own'],[p,'pub']])await page.screenshot({path:path.join(proof,'once-failed-'+label+'.png'),timeout:3000}).catch(()=>{})
    // A failed run must not leave a grant associated with this disposable browser.
    await own.evaluate(async url=>{if(location.origin===new URL(url).origin)await fetch('/mall/api/local/recommend',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'reset'})})},mall).catch(()=>{})
    throw e
 }
}


export async function testSession({p,base}){
 assert.equal(base,'https://127.0.0.1:18443/ads')
 const browser=p.context()
 const admin=qaClient(base)
 await admin('login',{username:'admin',password:demoPassword})
 const live=async()=> (await admin('console/interests',{action:'list',mode:'live',channel:'AUTO'})).rows.map(r=>r.id)
 assert.deepEqual(await live(),[])
 await p.goto(mall)
 const call=async (route,data)=>p.evaluate(async({route,data})=>{
    const r=await fetch('/mall/api/'+route,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)})
    if(!r.ok)throw Error(route+' returned '+r.status)
    if(route!=='login'&&route!=='logout')return r.json()
 },{route,data})
 const recommend=(action,body={})=>call('local/recommend',{action,...body})
 const authorize=async()=>{
    await recommend('recent',{productId:2})
    const {item,targets}=await recommend('options')
    assert.equal(item.id,2)
    const {site,origin}=targets.find(x=>x.site==='news')
    await recommend('auto',{targets:[{site,host:origin}],productId:2})
    assert.deepEqual(await live(),['AUTO:mall:news:audio'])
 }
 const clear=async()=>{
   assert.equal((await browser.cookies(mall)).some(c=>c.name==='mall_auto_choice'),false)
   assert.deepEqual((await recommend('options')).automatic,[])
   assert.deepEqual(await live(),[])
 }
 await authorize()
 await p.reload()
 assert.deepEqual((await recommend('options')).automatic.map(x=>x.site),['news'])
 await call('login',{username:'user',password:demoPassword,remember:false,auto:false})
 await clear()
 await authorize()
 await call('logout',{})
 await clear()
 console.log('PASS single selected site on an existing product, survives page reload, sign-in and sign-out each revoke previous grant and clear live aggregate')
}

export async function testCenter({p,base,proof}){
 assert.equal(base,'https://127.0.0.1:18443/ads')
 const admin=qaClient(base),publisher=qaClient(base)
 await admin('login',{username:'admin',password:demoPassword})
 await publisher('login',{username:'news',password:demoPassword})
 const endpoint='console/interests'
 const demo=(changes={},code=200)=>admin(endpoint,{action:'list',mode:'demo',...changes},code)
 const live=async()=> (await admin(endpoint,{action:'list',mode:'live'})).summary
 const previous=await live()
 await publisher(endpoint,{action:'list',mode:'demo'},403)
 await publisher(endpoint,{action:'list',mode:'live'},403)
 await admin(endpoint,{action:'CLEAR_ALL',mode:'live',confirm:true},403)
 await demo({action:'CLEAR_ALL'},400)
 const original=await demo({action:'RESET_ALL',confirm:true})
 assert.equal(original.total,1500)
 assert.equal(original.detail.match.reason,'LINKED_PRODUCT')
 assert.equal(original.detail.match.productId,2)
 assert.equal(original.pages,150)
 const cases=[]
 for(const id of [1,2,3,4,5,6,7,8,9]){
   const {detail}=await demo({id})
   cases.push([detail.scenario,detail.state,detail.match.reason,detail.match.productId])
 }
 assert.deepEqual(cases.map(row=>row[2]),['LINKED_PRODUCT','LINKED_CATEGORY','LINKED_PRODUCT','LINKED_CATEGORY','CONTEXT','LINKED_PRODUCT','CONTEXT','NO_FILL','CONTEXT'])
 assert.notEqual(cases[3][3],2)
 assert.equal((await demo({id:1,route:'BLOCKED'})).detail.match.reason,'CONTEXT')
 assert.equal((await demo({id:1,route:'COOKIE'})).detail.match.reason,'LINKED_PRODUCT')
 assert.equal((await demo({page:150})).rows.length,10)
 assert.equal((await demo({state:'REVOKED'})).total,80)
 assert.equal((await demo({keyword:'同款重访'})).total,1)
 let d=original.detail
 const change=async(action,productId=2)=>d=(await demo({action,id:1,revision:d.revision,productId})).detail
 const rev=d.revision
 await change('CLEAR')
 await demo({action:'GRANT',id:1,revision:rev},409)
 assert.equal(d.score,0)
 await change('GRANT')
 let prev=0
 for(const action of ['VIEW','VIEW','FAVORITE','CART']){
    await change(action)
    assert(d.score>prev)
    prev=d.score
 }
 assert.equal(d.match.productId,2)
 await change('PURCHASE')
 assert.notEqual(d.match.productId,2)
 assert(d.excluded.includes(2))
 await change('REVOKE')
 assert.equal(d.events.length,0)
 await demo({action:'VIEW',id:1,revision:d.revision,productId:2},400)
 await change('RESET')
 assert.equal((await demo({action:'CLEAR_ALL',confirm:true})).total,0)
 assert.equal((await demo({action:'RESET_ALL',confirm:true})).total,1500)
 assert.deepEqual(previous,await live())
 console.log('PASS demo 1500 profiles, 9 scenes, 3 routes, search, filter, paging, scoring, exclusion, permissions, stale writes, clear/reset and live separation')
 p.setDefaultTimeout(15000)
 const item=x=>p.getByTestId(x)
 const busy=()=>p.locator('[data-testid="demo-center"][aria-busy="false"]').waitFor()
 const click=async key=>{await item('demo-'+key).click();await busy()}
 try{
   await p.setViewportSize({width:1536,height:1000})
   await p.goto(base+'/')
   await p.locator('.sign input[autocomplete=username]').fill('admin')
   await p.locator('.sign input[type=password]').fill(demoPassword)
   await p.locator('.sign button.primary').click()
   await p.locator('nav').getByText('兴趣档案',{exact:true}).click()
   await item('profile-id-1').waitFor()
   await item('profile-detail').waitFor()
   await capture(p,proof,'center-interests')
   await item('profile-live').click()
   await p.locator('[data-testid="interest-center"][aria-busy="false"]').waitFor()
   assert.equal(await item('demo-revoke').count(),0)
   await item('profile-demo').click()
   await item('profile-id-1').waitFor()
   await p.locator('nav').getByText('演示中心',{exact:true}).click()
   await item('demo-center').waitFor()
   await click('preset-1')
   await item('demo-match').waitFor()
   await capture(p,proof,'center-lab')
   await item('demo-route').selectOption('BLOCKED')
   await busy()
   assert.match(await item('demo-match').innerText(),/凭据|普通|主题|语境/)
   await capture(p,proof,'center-blocked')
   await item('demo-route').selectOption('SAME_SITE')
   await busy()
   await click('clear')
   await click('grant')
   await item('demo-product').selectOption('2')
   for(const key of ['view','favorite','cart','reels'])await click(key)
   assert(Number(await item('profile-score').innerText())>0)
   await capture(p,proof,'center-cart')
   await click('purchase')
   await item('demo-excluded').waitFor()
   await capture(p,proof,'center-purchase')
   await click('revoke')
   await item('demo-grant').waitFor()
   await click('reset')
   await capture(p,proof,'center-mobile',390)
   assert.deepEqual(previous,await live())
   record(proof,'center-data',{summary:original.summary,cases})
   console.log('PASS demo center and interests UI, mobile, switching live/demo, enrollment, cart, purchase, revoke and restore')
 }catch(e){
   await p.screenshot({path:path.join(proof,'center-failed.png'),timeout:3000}).catch(()=>{})
   throw e
 }finally{await demo({action:'RESET_ALL',confirm:true})}
}
