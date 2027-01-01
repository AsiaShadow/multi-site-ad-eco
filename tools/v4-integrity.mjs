import assert from 'node:assert/strict'
import {randomBytes,randomUUID} from 'node:crypto'
import {setTimeout as sleep} from 'node:timers/promises'
import fs from 'node:fs'

// This scenario creates its own partner identities, products and grants on an isolated QA installation.
export async function integrityAcceptance({base,password,sql,browser,out}){
  assert(['127.0.0.1','localhost'].includes(new URL(base).hostname))
  assert(/^eco_(qa|v[34]lab[a-z0-9]*)_ads$/.test(String(sql('SELECT DATABASE()')).trim()))
  const nonce=()=>randomBytes(32).toString('hex')
  const tag=nonce().slice(0,7)
  let cookie=''
  async function send(route,body,status=200,headers={}){
    const auth=route==='login'||route.startsWith('console/')
    const res=await fetch(base+'/api/'+route,{method:body?'POST':'GET',
      headers:{'Content-Type':'application/json',...(auth?{Cookie:cookie}:{}),...headers},body:JSON.stringify(body)})
    if(auth)for(const item of res.headers.getSetCookie())if(/^(?:SESSION_ads|JSESSIONID)=/.test(item))cookie=item.split(';')[0]
    const result=await res.json().catch(()=>({}))
    assert.equal(res.status,status,route+' expected '+status+' got '+res.status+' '+String(result.error||'').slice(0,100))
    return result
  }
  await send('login',{username:'admin',password})
  async function partner(prefix,kind){
    const site=prefix+tag,origin='https://'+site+'.example.org'
    const issued=await send('console/partner',{site,kind,origin,name:'质量验证 '+site})
    const slot=kind==='PUBLISHER'?site.toUpperCase()+'_FEED':undefined
    const call=(route,body={},status=200,sandbox=false)=>send('v3/'+route,
      {environment:sandbox?'sandbox':'live',...body},status,{'X-Site':site,'X-Key':sandbox?issued.sandboxKey:issued.key})
    await call('check',{slot})
    await send('console/partner-privacy',{site,enabled:true})
    return {site,slot,call,origin}
  }
  const a=await partner('ia','ADVERTISER'),b=await partner('ib','ADVERTISER')
  const p=await partner('ip','PUBLISHER'),q=await partner('iq','PUBLISHER')
  const subject=nonce(),sku='QA-BLUE-'+tag
  const product=(shop,available,revision)=>shop.call('products',{sku,available,revision,title:'随身耳机',category:'audio',landing:shop.origin+'/item/blue'})
  await product(a,true,1);await product(b,true,1)
  async function consent(shop,media){
    const {ticket}=await media.call('identity',{action:'start',source:shop.site,subject:nonce()})
    const cmd={subject,ticket,action:'connect',target:media.site}
    const state=await shop.call('identity',cmd)
    assert(state.linked)
    await shop.call('identity',cmd,403)
  }
  await consent(a,p);await consent(a,q);await consent(b,p)
  const event={subject,sku,type:'VIEW',category:'audio',occurred:Date.now(),receipt:nonce(),eventId:randomUUID()}
  const copies=await Promise.all(Array.from({length:20},()=>a.call('behaviors',event)))
  assert.equal(copies.filter(x=>x.accepted===1).length,1,'a single action must have one source fact')
  assert.equal(copies.filter(x=>x.duplicate).length,19)
  const fact=copies.find(x=>x.accepted)
  assert.match(fact.eventRef,/^[0-9a-f]{64}$/)
  const projections=()=>Number(sql("SELECT COUNT(*) FROM behaviors b JOIN pair_grants g ON b.uid=g.id WHERE g.source_site='"+a.site+"'"))
  assert.equal(projections(),2)
  assert.equal(+sql("SELECT COUNT(*) FROM signal_evidence WHERE site='"+a.site+"'"),1)
  await a.call('behaviors',{...event,type:'FAVORITE'},409)
  assert.equal((await b.call('behaviors',event)).accepted,1)
  await a.call('behaviors',{...event,eventId:randomUUID(),category:'camera'},400)
  const evidence={eventRef:fact.eventRef,receipt:event.receipt,sku,type:event.type,occurred:event.occurred}
  assert.equal((await a.call('signal-proof',evidence)).phase,'CORROBORATED')
  assert.equal((await a.call('signal-proof',{...evidence,receipt:nonce()})).phase,'HELD')
  assert.equal(projections(),0,'disputed evidence must stop scoring across both grants')
  assert.equal((await a.call('behaviors',event)).held,true)
  for(let n=0;n<2;n++){
    const held=await a.call('behaviors',{...event,eventId:randomUUID(),type:'ADD_CART'})
    assert.equal(held.rule,'RECEIPT_REUSE')
  }
  assert.equal((await a.call('behaviors',{...event,eventId:randomUUID(),receipt:nonce()})).rule,'LIMITED')
  const dashboard=()=>send('console/dashboard')
  const summary=(await dashboard()).integrity
  const gate=summary.limits.find(x=>x.site===a.site&&x.capability==='SIGNALS')
  assert(gate&&summary.totals.held>=4)
  assert(!JSON.stringify(summary).includes(subject)&&!JSON.stringify(summary).includes(event.receipt))
  const repair={site:a.site,capability:'SIGNALS',revision:gate.revision,verified:true}
  await send('console/signal-reset',repair,400)
  await sleep(1100)
  await a.call('check')
  await send('console/signal-reset',repair)
  await send('console/signal-reset',repair,409)
  assert.equal(projections(),0)
  await product(a,false,2)
  await a.call('behaviors',{...event,eventId:randomUUID(),receipt:nonce()},400)

  const slot=p.slot,requestId=randomUUID()
  const sandbox=await p.call('ad-requests',{slot,requestId},200,true)
  assert.equal((await p.call('ad-requests',{slot,requestId},200,true)).eventToken,sandbox.eventToken)
  const ad=await p.call('ad-requests',{slot,requestId})
  assert.notEqual(ad.eventToken,sandbox.eventToken)
  const id=randomUUID(),display={slot,eventId:id,eventToken:ad.eventToken,type:'DISPLAY'}
  const preview={...display,eventToken:sandbox.eventToken}
  await p.call('ad-events',preview,200,true)
  await p.call('ad-events',{...preview,type:'CLICK'},409,true)
  await p.call('ad-events',{...display,type:'CLICK'},400)
  await q.call('ad-events',{...display,slot:q.slot},403)
  await p.call('ad-events',{...display,slot:q.slot},403)
  await p.call('ad-events',{...display,eventToken:nonce()},403)
  // Prove that request age alone does not satisfy the one second viewability gate.
  await sleep(1100)
  await p.call('ad-events',display)
  await p.call('ad-events',{...display,type:'CLICK'},409)
  const view={...display,type:'VIEWABLE',eventId:randomUUID()}
  await p.call('ad-events',view,400)
  await sleep(1100)
  await p.call('ad-events',view)
  const click={...display,type:'CLICK',eventId:randomUUID()}
  const replies=await Promise.all(Array.from({length:10},()=>p.call('ad-events',click)))
  assert.equal(replies.filter(x=>x.duplicate).length,9)
  const req=Number(ad.requestId)
  assert(Number.isSafeInteger(req))
  assert.equal(+sql("SELECT COUNT(*) FROM events WHERE request_id="+req),3)
  assert.equal(+sql("SELECT COUNT(*) FROM ledger WHERE request_id="+req),1)
  if(browser){
    const page=await browser.newPage({viewport:{width:1440,height:960}})
    try{
      const [name,value]=cookie.split('=')
      await page.context().addCookies([{name,value,url:base+'/'}])
      await page.goto(base+'/')
      await page.locator('nav button').filter({hasText:'流量复核'}).first().click({timeout:12000})
      await page.getByLabel('数据核验概览').waitFor({timeout:9000})
      await page.getByLabel('搜索名称或编号').fill(a.site)
      await page.getByText('与源站操作记录不符',{exact:true}).first().waitFor({timeout:6000})
      if(out){fs.mkdirSync(out,{recursive:true});await page.screenshot({path:out+'/integrity-wide.png'})}
      await page.setViewportSize({width:390,height:844})
      await page.waitForTimeout(320)
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=390))
      if(out)await page.screenshot({path:out+'/integrity-mobile.png'})
    }finally{await page.close()}
  }
  return 'T06/T07 · 20 并发、双授权、同 SKU 隔离、回执核对与限权、失效凭证、展示时序、十次点击与单笔结算'
}
