import {commerce} from '../examples/v3-commerce.mjs'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {randomUUID} from 'node:crypto'
import fs from 'node:fs'
import {setTimeout as wait} from 'node:timers/promises'

export async function operations({test,admin,merchant,client,api,ev,req,browser,origin,base,password,username,sql,runId,randomRef,out,publisher,plan}){
 const site='extmarket',sku='Blue-10:'+runId,root='http://localhost:18321'
 const sample={title:'雾蓝耳机 '+runId,image:'data:image/jpeg;base64,'+fs.readFileSync('mall/frontend/dist/images/prod-2-headphone.jpg').toString('base64'),media:'labblog',mode:'CPC',price:'0.25',budget:'20',daily:'10',requestId:randomUUID()}
 const item={title:sample.title,available:true,category:'audio',revision:2,landing:root+'/items/blue'}
 let shop,campaign,proof,secondShop
 const server=createServer((r,res)=>{res.writeHead(r.url==='/items/blue'?200:404,{'Content-Type':'text/plain'});res.end('Blue headphones')})
 const access=enabled=>admin('console/commerce-access',{site,enabled})
 const ad=()=>api('ad-requests',req(randomUUID()))
 const click=async a=>{
  await api('ad-events',ev('DISPLAY',a.eventToken))
  return api('ad-events',ev('CLICK',a.eventToken))
 }
 await test('店铺 · 归属隔离、停用、重新送审与审核版本',async()=>{
   const store='漫游音响'
   await merchant('console/store',{name:store,note:'城市体验店'})
   const shops=(await merchant('console/dashboard')).shops
   assert.ok(shops.length>=2)
   const id=shops.find(s=>s.name===store).id
   await merchant('console/store',{id:-1,enabled:false},403)
   const other=client()
   const name='other'+runId
   await other('console/merchant',{username:name,password,name:'另一家店',contact:'qa@example.org',kind:'PERSONAL'})
   await other('login',{username:name,password})
   await other('console/store',{id,enabled:false},403)
   const landing='https://shop12345.taobao.com/'
   for(const [url,type] of [[landing,'STORE'],['https://mall.jd.com/index-12345.html','STORE'],['https://pro.jd.com/mall/active/Test123/index.html','EVENT']])
     assert.equal((await merchant('console/preview',{landing:url})).destinationType,type)
   await merchant('console/preview',{landing:landing+'?redirect=example'},400)
   const fields={...sample,store,storeId:id,landing,category:'audio',declaration:true,previousId:plan.id}
   await other('console/create',fields,403)
   const c=await merchant('console/create',fields)
   await admin('console/review',{id:c.id,status:'APPROVED'})
   await admin('console/recheck',{id:c.id,reason:'店铺经营信息已核实'})
   await merchant('console/store',{id,enabled:false})
   await merchant('console/toggle',{id:c.id},400)
   await merchant('console/create',{...fields,requestId:randomUUID()},403)
   await merchant('console/store',{id,enabled:true})
   const data=await merchant('console/dashboard')
   assert.equal(data.plans.find(x=>x.id===c.id).status,'PAUSED')
   assert.equal(data.reviews.filter(x=>x.campaign===c.id&&x.previous_id===plan.id).length,2)
   assert.equal((await other('console/dashboard')).reviews.length,0)
 })
 await test('多店铺 · 手机建档、筛选与修改备注',async()=>{
   const p=await browser.newPage({viewport:{width:390,height:844}})
   p.setDefaultTimeout(9000)
   try{
    await p.goto(origin('ads')+'/ads/')
    await p.locator('input[autocomplete=username]').fill(username)
    await p.locator('input[autocomplete=current-password]').fill(password)
    await p.locator('.sign button.primary').click()
    await p.getByRole('button',{name:'展开菜单',exact:true}).click()
    await p.locator('nav button').filter({hasText:'我的店铺'}).click()
    await p.getByLabel('店铺名称',{exact:true}).fill('海风旗舰店')
    await p.getByText('添加店铺',{exact:true}).click()
    await p.locator('.cards h3').filter({hasText:'海风旗舰店'}).waitFor()
    const field=p.getByLabel('搜索名称或编号')
    await field.fill('海风')
    await p.getByText('编辑备注',{exact:true}).click()
    await p.getByLabel('店铺备注').fill('耳机与配件')
    await p.getByText('保存备注',{exact:true}).click()
    await p.getByText('耳机与配件',{exact:true}).waitFor()
    await field.fill('')
    await p.evaluate(()=>window.scrollTo(0,0))
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=390))
    await p.locator('.toast:visible').last().waitFor({state:'hidden'})
    assert.ok(await p.locator('.ops-summary').evaluate(el=>el.getBoundingClientRect().top<220))
    await p.screenshot({path:out+'/stores.png'})
   }finally{await p.close()}
 })
 try{
  await test('电商 SKU · 正式检查、版本冲突与店铺隔离',async()=>{
    for(let i=0;;i++){
     try{await new Promise((ok,fail)=>{server.once('error',fail);server.listen(18321,'127.0.0.1',ok)});break}
     catch(e){if(i>=20||e.code!=='EADDRINUSE')throw e;await wait(1000)}
    }
    if(!+sql("SELECT COUNT(*) FROM partners WHERE site='extmarket'"))await admin('console/partner',{site,origin:root,kind:'ADVERTISER',name:'雾蓝电器'})
    const {key}=await admin('console/rotate',{site})
    shop=commerce({site,key,base:base('ads')})
    await assert.rejects(shop.product(sku,item),{status:403})
    await admin('console/commerce-access',{site,enabled:true},403)
    await shop.check()
    await admin('console/credit',{site,amount:50})
    const saved=await shop.product(sku,item)
    assert.equal((await shop.product(sku,item)).item.productId,saved.item.productId)
    const secondSite='extbackup',otherOrigin='https://backup.test'
    if(!+sql("SELECT COUNT(*) FROM partners WHERE site='extbackup'"))await admin('console/partner',{site:secondSite,origin:otherOrigin,kind:'ADVERTISER',name:'另一家独立电商'})
    const otherKeys=await admin('console/rotate',{site:secondSite})
    secondShop=commerce({site:secondSite,key:otherKeys.key,base:base('ads')})
    await secondShop.check()
    const otherItem=await secondShop.product(sku,{...item,landing:otherOrigin+'/items/blue'})
    assert.notEqual(otherItem.item.productId,saved.item.productId)
    await admin('console/commerce-access',{site:secondSite,enabled:true})
    await assert.rejects(shop.product(sku,{...item,revision:1}),{status:409})
    assert.notEqual((await shop.product(sku.toLowerCase(),item)).item.productId,saved.item.productId)
    await assert.rejects(shop.campaign('Unknown',sample),{status:400})
    campaign=await shop.campaign(sku,sample)
    await admin('console/review',{id:campaign.id,status:'APPROVED'})
    assert.equal((await ad()).clickUrl,item.landing)
  })
  await test('到站与订单 · 明示同意、真实点击、幂等与跨商品拒绝',async()=>{
   await access(true)
   const a=await ad(),url=new URL(a.clickUrl)
   proof={sku,clickRef:url.searchParams.get('ad_click_id'),sourceSite:url.searchParams.get('from'),consent:true}
   assert.ok(proof.clickRef)
   assert.equal((await shop.arrive(proof)).valid,false)
   assert.ok((await click(a)).charged)
   await assert.rejects(shop.arrive(proof),{status:403})
   const start=await shop.measurement(proof,'start')
   assert.equal((await shop.measurement(proof)).active,false)
   const consentPage=await browser.newPage({viewport:{width:390,height:844}})
   try{
     await consentPage.goto(start.url)
     await consentPage.getByRole('button',{name:'同意统计'}).click({timeout:9000})
     await consentPage.getByText(/已同意本次统计/).waitFor({timeout:9000})
   }finally{await consentPage.close()}
   proof.measurementReceipt=(await shop.measurement(proof)).measurementReceipt
   assert.match(proof.measurementReceipt,/^[a-f0-9]{64}$/)
   await assert.rejects(shop.arrive({...proof,measurementReceipt:randomRef()}),{status:403})
   await assert.rejects(secondShop.arrive(proof),{status:403})
   await assert.rejects(shop.arrive({...proof,consent:false}),{status:403})
   await assert.rejects(shop.arrive({...proof,sourceSite:'news'}),{status:403})
   await assert.rejects(shop.arrive({...proof,sku:sku.toLowerCase()}),{status:403})
   const purchase={...proof,order:randomRef(),cents:18900}
   await assert.rejects(shop.checkout(purchase),{status:403})
   assert.equal((await shop.arrive(proof)).valid,true)
   await assert.rejects(shop.checkout({...purchase,cents:0}),{status:400})
   await assert.rejects(shop.checkout({...purchase,cents:12.5}),{status:400})
   await assert.rejects(secondShop.checkout(purchase),{status:403})
   assert.equal((await shop.checkout(purchase)).repeat,false)
   assert.equal((await shop.checkout(purchase)).repeat,true)
   await assert.rejects(shop.checkout({...purchase,cents:32000}),{status:409})
   const row=(await admin('console/measurement?days=7')).rows.find(x=>x.id===campaign.id)
   assert.equal(+row.cents,18900)
   assert.equal(+row.conversions,1)
   assert.equal((await shop.measurement(proof,'revoke')).active,false)
   await assert.rejects(shop.checkout(purchase),{status:403})
   await assert.rejects(shop.arrive(proof),{status:403})
   await access(false);await access(true)
   await assert.rejects(shop.arrive(proof),{status:403})
  })
  await test('异常计费 · 暂缓、发布商申诉、人工放行与无效事件',async()=>{
   const batch=await Promise.all(Array.from({length:9},ad))
   const results=[]
   for(const a of batch)if((await click(a)).held)results.push(a.requestId)
   assert.ok(results.length>=2)
   const [id,invalid]=results
   const ledger=()=>+sql('SELECT COUNT(*) FROM ledger WHERE request_id IN ('+id+','+invalid+')')
   assert.equal(ledger(),0)
   await merchant('console/traffic',{id,reason:'无权操作'},403)
   await publisher('console/traffic',{id,revision:1,phase:'APPEALED',reason:'站内直播活动'})
   await admin('console/traffic',{id,revision:2,phase:'RELEASED',reason:'已核对实际流量'})
   await admin('console/traffic',{id,phase:'RELEASED',reason:'重复操作'},400)
   await admin('console/traffic',{id:invalid,revision:1,phase:'INVALID',reason:'异常重复点击'})
   assert.equal(ledger(),1)
  })
  await test('聚量复核台 · 电商授权状态、申诉结论与手机布局',async()=>{
   const p=await browser.newPage({viewport:{width:1440,height:930}})
   p.setDefaultTimeout(11000)
   try{
    await p.goto(origin('ads')+'/ads/')
    await p.locator('input[autocomplete=username]').fill('admin')
    await p.locator('input[autocomplete=current-password]').fill(password)
    await p.locator('.sign button.primary').click()
    await p.locator('nav button').filter({hasText:'投放复核'}).click()
    await p.getByLabel('搜索名称或编号').fill(site)
    await p.locator('.ops').getByText('撤销回传',{exact:true}).waitFor()
    await p.locator('.ops').getByText(/雾蓝耳机/).first().waitFor()
    const selected=p.locator('nav button.active')
    await selected.hover()
    await p.waitForTimeout(350)
    assert.ok(await selected.evaluate(el=>getComputedStyle(el).color!==getComputedStyle(el).backgroundColor))
    await p.screenshot({path:out+'/recheck.png'})
    await p.locator('nav button').filter({hasText:'流量复核'}).click()
    await p.locator('.ops').getByText(/已核对实际流量/).waitFor()
    await p.setViewportSize({width:390,height:844})
    await p.waitForTimeout(300)
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=390))
    await p.screenshot({path:out+'/traffic.png'})
   }finally{await p.close()}
  })
  await test('外链复核 · 到期自动排除、人工续期与下架',async()=>{
   sql('UPDATE campaigns SET review_until=NOW()-INTERVAL 1 DAY WHERE id='+campaign.id)
   assert.notEqual((await ad()).creative.title,sample.title)
   await admin('console/recheck',{id:campaign.id,reason:'已确认商品仍在售'})
   assert.equal((await ad()).creative.title,sample.title)
   await shop.product(sku,{...item,available:false,revision:3})
   assert.notEqual((await ad()).creative.title,sample.title)
  })
 }finally{server.close()}
}
