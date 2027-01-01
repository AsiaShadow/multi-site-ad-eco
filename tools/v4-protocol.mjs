import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import path from 'node:path'
import {contract,validate} from '../examples/v4-validate.mjs'
const fresh=()=>randomUUID().replaceAll('-','')
const credential=()=>fresh()+fresh()
const checkQA=(base,sql)=>{assert.equal(base,'http://localhost:18281/ads');assert.equal(sql('SELECT DATABASE()'),'eco_qa_ads')}
async function request(base,site,key,route,body,code=200,method='POST'){
 const r=await fetch(base+'/api/'+route,{method,headers:{'Content-Type':'application/json','X-Site':site,'X-Key':key},body:typeof body==='string'?body:JSON.stringify(body)})
 const result=await r.json().catch(()=>({}))
 assert.ok([code].flat().includes(r.status),[route,r.status,code,result.error].join(' '))
 assert.ok(r.headers.get('X-Trace-Id'),route+' 缺少追踪号')
 return result
}
async function administrator(base,password,browser){
 const ctx=await browser.newContext({viewport:{width:1440,height:960}})
 async function call(action,data){
   const res=await ctx.request.fetch(base+'/api/'+action,{method:data?'POST':'GET',data})
   const value=await res.json()
   assert.equal(res.status(),200,action+' '+(value.error||''));return value
 }
 await call('login',{username:'admin',password})
 return {call,ctx}
}
export async function protocolAcceptance({base,keys,sql}){
 checkQA(base,sql)
 const spec=await fetch(base+'/api/v3/adpulse-api.json').then(r=>r.json())
 assert.equal(spec.openapi,'3.1.0')
 assert.deepEqual(await fetch(base+'/api/v3/openapi.json').then(r=>r.json()),spec,'旧版接口规范链接仍应可用')
 assert.deepEqual(spec,contract())
 for(const [route,entry] of Object.entries(spec.paths))assert(validate(route.slice(1),entry.post.requestBody.content['application/json'].example,spec))
 for(const op of ['products','category-mappings','catalog','list','check','behaviors','ad-events','ad-requests','erase','consents','identity','orders']){
   const schema=spec.paths['/'+op].post.requestBody.content['application/json'].schema
   assert.equal(schema.additionalProperties,false)
   assert.ok(schema.required.includes('environment'))
 }
 const run=fresh(), eventId='test'+run, marker='qa'+run+'@example.org'
 const subject=credential(),ref=credential()
 const newsIdentity=(args)=>request(base,'news',keys.news.key,'v3/identity',{subject:ref,environment:'live',...args})
 const start=await newsIdentity({action:'start',source:'mall'})
 await request(base,'mall',keys.mall.key,'v3/identity',{action:'connect',environment:'live',ticket:start.ticket,target:'news',subject})
 const msg={subject,type:'VIEW',productId:2,category:'audio',eventId,occurred:Date.now()}
 const hub=(path,m,code)=>request(base,'mall',keys.mall.key,path,m,code)
 for(const version of ['hub','v2','v3']){
   const b=version==='v3'?{...msg,environment:'live'}:msg
   for(const mix of [{contact:marker},{category:marker},{category:{value:'audio',email:marker}},{eventId:'13800001234'},{occurred:'12345'},{type:'PAYMENT'}]){
     assert.throws(()=>validate('behaviors',{...b,environment:'live',...mix},spec),e=>/^D0[1-6]$/.test(e.rule))
     const v=await hub(version+'/behaviors',{...b,...mix},400)
     assert.ok(!JSON.stringify(v).includes(marker))
     if(mix.contact)assert.match(v.error,/D01/)
   }
   assert(validate('behaviors',{...b,environment:'live'},spec))
   await hub(version+'/behaviors',{...b},200)
   await hub(version+'/behaviors',{...b,productId:3},409)
   await request(base,'news',keys.news.key,version+'/behaviors',b,403)
   const ad={slot:'NEWS_FEED',requestId:fresh(),context:{category:'sports',note:marker},...(version==='v3'?{environment:'live'}:{})}
   await request(base,'news',keys.news.key,version+'/ad-requests',ad,400)
 }
 // T08. Count valid viewable receipts, not just requests. Verify the same campaign
 // stops appearing to this authorized account after three viewable impressions.
 const news=(route,data)=>request(base,'news',keys.news.key,'v3/'+route,{environment:'live',slot:'NEWS_FEED',...data})
 const fetchAd=()=>news('ad-requests',{requestId:fresh(),subject:ref,context:{category:'sports'}})
 const campaign=ad=>{assert(Number.isSafeInteger(ad.requestId));return sql('SELECT campaign FROM requests WHERE id='+ad.requestId)}
 let first
 for(let i=0;i<3;i++){
   const ad=await fetchAd()
   assert.match(ad.reason,/已授权的商品浏览兴趣/)
   const id=campaign(ad)
   if(!i)first=id
   assert.equal(id,first)
   const event=type=>news('ad-events',{type,eventToken:ad.eventToken,eventId:fresh()})
   await event('DISPLAY')
   await new Promise(done=>setTimeout(done,1100))
   assert.equal((await event('VIEWABLE')).held,false)
 }
 assert.notEqual(campaign(await fetchAd()),first,'同媒体同计划三次有效可见后未排除')
 await newsIdentity({action:'revokeAll'})
 const ignored=await hub('hub/behaviors',{...msg,eventId:'noGrant'+run},200)
 assert.equal(ignored.phase,'NO_GRANT')
 await hub('v3/catalog',{environment:'sandbox'},403)
 await hub('v3/products',{environment:'live',productId:11,sku:'S11',title:'样例',landing:'https://example.org/item',category:'sports',revision:1,available:true},400)
 await hub('v3/catalog','{"environment":"live","environment":"sandbox"}',400)
 const old=await request(base,'mall',keys.mall.key,'v2/products',undefined,200,'GET')
 assert.deepEqual(await hub('v3/catalog',{environment:'live'}),old)
 const plans=await request(base,'mall',keys.mall.key,'v2/campaigns',undefined,200,'GET')
 const modern=await hub('v3/list',{environment:'live'})
 assert.deepEqual(modern.map(p=>p.id),plans.map(p=>p.id))
 assert.equal(sql("SELECT COUNT(*) FROM outbox WHERE CAST(message AS CHAR) LIKE '%"+run+"%'","mall"),"0")
 assert.equal(sql("SELECT COUNT(*) FROM integration_log WHERE CONCAT_WS('|',trace,site,slot,channel,operation) LIKE '%"+run+"%'"),"0")
 assert.equal(sql("SELECT COUNT(*) FROM audit_log WHERE detail LIKE '%"+run+"%'"),"0")
 return 'T01 / T04 / T08 · 三次可见频控、3 个入口，权限、结构、额外字段、嵌套数据、重复键、目录与计划查询'
}
export async function migrationAcceptance({base,sql,browser,password,out}){
 checkQA(base,sql)
 const {call,ctx}=await administrator(base,password,browser)
 try{
 const site='gr'+fresh().slice(0,8),slot=site.toUpperCase()+'_FEED'
 const {key,sandboxKey}=await call('console/partner',{site,name:'灰度验证 '+site,kind:'PUBLISHER',origin:'https://'+site+'.example.org'})
 const live=(route,m,code)=>request(base,site,key,'v3/'+route,{environment:'live',...m},code)
 const old=(m,code)=>request(base,site,key,'hub/ad-requests',m,code)
 const allow=async(channel,extra={})=>{
    const revision=Number(sql("SELECT revision FROM site_policy WHERE site='"+site+"'"))
    await call('console/site-policy',{site,revision,channel,...extra})
 }
 await live('check',{slot})
 const snapshot=()=>sql("SELECT COUNT(*),COALESCE(SUM(amount),0),COALESCE(SUM(income+fee),0) FROM ledger")
 const before=snapshot()
 const id=fresh(), payload={slot,requestId:id,context:{category:'sports'}}
 const a=await live('ad-requests',payload)
 const b=await old(payload)
 assert.equal(a.creative.title,b.title);assert.equal(a.reason,b.reason)
 const send=(type,code=200)=>live('ad-events',{type,eventToken:a.eventToken,eventId:fresh(),slot},code)
 await allow('COMPAT')
 await live('ad-requests',{...payload,requestId:fresh()},403)
 await send('DISPLAY')
 await send('DISPLAY')
 await allow('V3_ONLY')
 await old({slot},403)
 await live('ad-requests',{...payload,requestId:fresh()})
 await allow('DUAL',{serving:false})
 await old({slot},403)
 await live('ad-requests',{...payload,requestId:fresh()},403)
 await allow('DUAL',{serving:true})
 await allow('PAUSED')
 await old({slot},403)
 await live('ad-requests',payload,403)
 await allow('DUAL')
 await request(base,site,sandboxKey,'v3/ad-requests',{...payload,environment:'sandbox'})
 assert.equal(snapshot(),before)
 const page=await ctx.newPage()
 await page.goto(base+'/')
 await page.locator('nav button').filter({hasText:'站点管理'}).first().click({timeout:10000})
 await page.getByRole('button',{name:'已接入站点',exact:true}).click()
 const surface=page.getByTestId('site-policy')
 await surface.getByLabel('搜索接入站点').fill(site)
 await surface.locator('.site-list button').first().click()
 await surface.locator('.detail h3').filter({hasText:site}).waitFor({timeout:6000})
 for(const width of [1440,390]){
    await page.setViewportSize({width,height:930})
    await page.waitForTimeout(250)
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
    await page.screenshot({path:path.join(out,'policy-'+width+'.png')})
 }
 assert(Number(sql("SELECT COUNT(*) FROM policy_history WHERE site='"+site+"'"))>=6)
 return 'T08 · 新旧匹配原因、同款候选、切换、在途展示、能力关闭、暂停、恢复与零账差'
 }finally{await ctx.close()}
}
export async function mediaAcceptance({base,sql,browser,out}){
 checkQA(base,sql)
 for(const [site,route] of [['news','/news/'],['reels','/reels/#/watch/1?fromStart=1']]){
  const context=await browser.newContext()
  try{
   const page=await context.newPage()
   page.setDefaultTimeout(8500)
   const clicks=[]
   page.on('request',r=>{if(r.url().endsWith('/ad-events')&&r.postDataJSON()?.type==='CLICK')clicks.push(r.url())})
   for(const width of [1440,768,390]){
    await page.setViewportSize({width,height:950})
    await page.goto(new URL(route,base).href)
    const card=page.getByTestId('ad-card').first()
    try{
     await card.waitFor()
     const toggle=card.getByTestId('ad-why-toggle')
     await toggle.scrollIntoViewIfNeeded()
     await toggle.press('Enter')
     await card.getByTestId('ad-why-panel').waitFor()
     await page.waitForTimeout(200)
     assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'广告面板超出屏幕')
     await card.screenshot({path:path.join(out,site+'-reason-'+width+'.png'),animations:'disabled'})
     await card.getByTestId('ad-why-close').click()
     await card.getByTestId('ad-why-panel').waitFor({state:'hidden'})
     await card.getByTestId('ad-dismiss').click()
     await card.waitFor({state:'hidden'})
     assert.equal(context.pages().length,1)
     assert.equal(clicks.length,0,'解释或关闭不应发出广告点击')
    }catch(e){await page.screenshot({path:path.join(out,site+'-problem-'+width+'.png')});throw e}
   }
  }finally{await context.close()}
 }
 return '新闻信息流与视频播放页分别验证 390、768、1440 像素。打开说明、收起和关闭未发起广告点击或新窗口。'
}
