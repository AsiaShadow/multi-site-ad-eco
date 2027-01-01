import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import path from 'node:path'

// Each site creates its own local account. No production database or shared identity.
export async function privacyAcceptance({base,password,sql,browser,out}){
 const url=new URL(base)
 assert.ok(['localhost','127.0.0.1'].includes(url.hostname),'隐私专项仅限本机 QA')
 const domain=url.origin, run=randomUUID().replaceAll('-','').slice(0,14)
 const ctx=await browser.newContext({viewport:{width:390,height:844}})
 const names={}
 const call=async(site,route,data,code=200)=>{
   const r=await ctx.request.fetch(domain+'/'+site+'/api/'+route,{method:data===undefined?'GET':'POST',data})
   const answer=await r.json()
   const reason=r.status()===code?'':String(answer?.error||'').replace(/[a-f0-9]{24,}/gi,'[隐去]').slice(0,96)
   assert.equal(r.status(),code,site+' '+route+' '+(data?.action||'')+' '+reason)
   return answer
 }
 const pref=(site,action,values={},code=200)=>call(site,'local/privacy',action?{action,expectedAccount:names[site],...values}:undefined,code)
 try{
   for(const s of ['mall','news','reels']){
     names[s]='v4'+s+run
     await call(s,'register',{username:names[s],password})
     const p=await pref(s)
     assert.equal(p.measurement,false)
     assert.equal(p.interest,false)
     assert.equal(p.linked,false)
   }
   await pref('mall','measurement',{value:true,expectedAccount:names.news},403)
   const on=await pref('mall','measurement',{value:true})
   assert.equal(on.measurement,true)
   assert.ok(!JSON.stringify(on).includes('measurementReceipt'))
   assert.equal(on.linked,false)
   assert.equal((await pref('news','interest',{value:true})).interest,true)
   assert.equal((await pref('news','interest',{value:false})).interest,false)
   const connect=async()=>{
     const {ticket}=await pref('news','start',{source:'mall'})
     const p=await pref('mall','connect',{target:'news',identityTicket:ticket})
     assert.equal(p.items.length,1)
     assert.equal(p.items[0].notice,'V4.0-01')
     return p.items[0].id
   }
   const grant=await connect()
   const signal={type:'VIEW',eventId:randomUUID(),productId:2}
   assert.equal((await call('mall','behaviors',signal)).accepted,1)
   assert.equal((await pref('reels')).linked,false)
   assert.equal((await pref('news')).items[0].id,grant)
   for(const s of ['mall','news','reels']){
     const page=await ctx.newPage()
     page.setDefaultTimeout(9000)
     try{
       await page.goto(domain+'/'+s+'/')
       await page.waitForFunction(()=>typeof window.ecoTicket==='function')
       await page.evaluate(()=>window.dispatchEvent(new Event('open-privacy')))
       const dialog=page.locator('dialog[open]').filter({has:page.locator('#body')})
       await dialog.locator('#body').waitFor()
       assert.ok(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1))
       if(out)await page.screenshot({path:path.join(out,'privacy-'+s+'.png')})
       await dialog.locator('#close').click()
     }finally{await page.close()}
   }
   const cleared=await pref('news','clear',{id:grant})
   assert.equal(cleared.linked,true)
   assert.ok(cleared.tasks.some(t=>t.action==='clear'&&t.done))
   assert.equal((await call('mall','behaviors',signal)).accepted,0)
   const revoked=await pref('mall','revoke',{id:grant})
   assert.equal(revoked.linked,false)
   assert.equal(revoked.measurement,true)
   assert.equal((await pref('news')).linked,false)
   const next=await connect()
   assert.notEqual(next,grant)
   assert.equal((await call('mall','behaviors',signal)).accepted,0)
   assert.equal(String(sql('SELECT COUNT(*) FROM behaviors WHERE uid IN ('+Number(grant)+','+Number(next)+')')),'0')
   const erase=await call('mall','local/history',{action:'clear'})
   assert.equal(erase.pending,false)
   assert.ok((await pref('mall')).tasks.some(t=>t.action==='erase'&&t.done))
   assert.equal((await pref('mall','revokeAll')).linked,false)
   const off=await pref('mall','measurement',{value:false})
   assert.equal(off.measurement,false)
   assert.equal(off.pending,false)
   assert.ok(!JSON.stringify(off).includes('measurementReceipt'))
   await call('ads','privacy-health?site=mall',undefined,403)
   await call('ads','login',{username:'admin',password})
   const totals=await call('ads','privacy-health?site=mall')
   assert.ok(totals.grantsCount>=2&&totals.revoked>=2&&totals.erased>=1)
   assert.deepEqual(Object.keys(totals).sort(),['batch','erased','grantsCount','revoked'])
   return '三站独立账号、指定接收方、转化分权、撤回后重放、回执和 390px 隐私面板'
 }finally{await ctx.close()}
}

