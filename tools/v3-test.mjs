import {commerce} from '../examples/v3-commerce.mjs'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {prefix,roleCheck,bindStore,stopRole,partition,dir,base,launch,proxy,flags,origin,password,sql,close} from './v3-lab.mjs'
import {chromium} from 'playwright-core'
import {edgePath} from './infra.mjs'
import {randomUUID} from 'node:crypto'
import fs from 'node:fs'
import assert from 'node:assert/strict'
import {setTimeout as wait} from 'node:timers/promises'
const results=[],out='test-results/v3-'+Date.now()
fs.mkdirSync(out,{recursive:true})
console.log(out)
let browser
async function test(name,fn){
 try{const info=await fn();results.push({name,ok:true,info:info||''});console.log('PASS',name,info||'')}
 catch(e){const info=e.message.slice(0,220).replace(/[a-f0-9]{30,}/ig,'…');results.push({name,ok:false,info});console.log('FAIL',name,info,e.stack.split('\n').find(x=>x.includes('ops-test.mjs')||x.includes('v3-test.mjs')));process.exitCode=1}
}
function client(){
 let cookie=''
 return async (path,body,headers={},status=200)=>{
   if(typeof headers==='number'){status=headers;headers={}}
   const res=await fetch(base('ads')+'/api/'+path,{method:body?'POST':'GET',headers:{Cookie:cookie,'Content-Type':'application/json',...headers},body:JSON.stringify(body)})
   for(const s of res.headers.getSetCookie())if(s.startsWith('SESSION_ads='))cookie=s.split(';')[0]
   if(res.status!==status)throw Error(path+' '+res.status+' expect '+status+' '+(await res.text()).slice(0,110))
   return res.status===200?res.json():null
 }
}
const admin=client(),merchant=client(),site='labblog',slot='LABBLOG_FEED',runId=randomUUID().replaceAll('-','').slice(0,10)
let key,sandboxKey,ad,plan
const api=(route,body,code=200,k=key)=>client()('v3/'+route,{slot,environment:k===sandboxKey?'sandbox':'live',...body},{'X-Key':k,'X-Site':site},code)
const req=(requestId=runId)=>({requestId,context:{category:'audio'}})
const ev=(type,token=ad.eventToken,eventId=randomUUID())=>({eventToken:token,type,eventId})
try{
 await launch('ads')
 await proxy()
 await admin('login',{username:'admin',password})
 await test('A 独立启动 · 不共享商城库',async()=>{
  assert.equal((await fetch(base('ads')+'/health').then(r=>r.json())).database,'ok')
  assert.throws(()=>sql('SELECT COUNT(*) FROM '+prefix+'mall.products','ads','ads'),/denied/)
  assert.equal(sql('SELECT 1','ads','ads'),'1')
 })
 await test('外站注册、换钥、错误广告位与沙箱零扣费',async()=>{
   if(!Number(sql("SELECT COUNT(*) FROM partners WHERE site='labblog'")))await admin('console/partner',{site,kind:'PUBLISHER',origin:origin('blog'),name:'周末手记',mediaType:'博客'})
   const old=await admin('console/rotate',{site})
   ;({key,sandboxKey}=await admin('console/rotate',{site}))
   await api('check',{},403,old.key)
   await api('check',{slot:'NEWS_FEED'},400)
   await api('check',{environment:'sandbox'},403)
   await api('ad-requests',req(),403)
   await api('check',{})
   const count=sql('SELECT COUNT(*) FROM ledger')
   const mock=await api('ad-requests',req(),200,sandboxKey)
   assert.equal((await api('ad-events',ev('DISPLAY',mock.eventToken),200,sandboxKey)).charged,false)
   assert.equal(sql('SELECT COUNT(*) FROM ledger'),count)
 })
 const username='store'+runId,landing='https://item.taobao.com/item.htm?id=789012345'
 await test('个人开户 · 无站点 · 链接规范化与伪装拦截',async()=>{
   const account=await merchant('console/merchant',{username,password,name:'海岸声音',contact:'shop@example.org',kind:'PERSONAL'})
   assert(!Number(sql("SELECT COUNT(*) FROM partners WHERE site='"+account.site+"'")))
   await merchant('login',{username,password})
   assert.equal((await merchant('console/dashboard')).merchant.kind,'PERSONAL')
   for(const url of [landing+'&id=4',landing.replace('.com/','.com.example.org/'),landing+'&next=test',landing.replace('https','http')])
      await merchant('console/preview',{landing:url},400)
   assert.equal((await merchant('console/preview',{landing:landing+'&spm=share'})).landing,landing)
   assert.equal((await merchant('console/preview',{landing:'https://www.amazon.com/dp/B08N5WRWNW'})).externalId,'B08N5WRWNW')
 })
 await test('个人外链计划 · 先审后投 · 博客按音频语境展示',async()=>{
    sql("UPDATE campaigns SET status='PAUSED',reason='实验归档' WHERE media='labblog' AND status='APPROVED'")
    const image='data:image/jpeg;base64,'+fs.readFileSync('mall/frontend/dist/images/prod-2-headphone.jpg').toString('base64')
    const draft={image,landing,productId:1,store:'海岸声音',title:'海盐蓝耳机 '+runId,category:'audio',media:site,mode:'CPC',price:'0.50',budget:'0.50',daily:'0.50',requestId:runId}
    await merchant('console/create',draft,400)
    plan=await merchant('console/create',{...draft,declaration:true})
    assert.equal(plan.status,'PENDING')
    const repeat=await merchant('console/create',{...draft,declaration:true})
    assert.equal(repeat.id,plan.id)
    await merchant('console/create',{...draft,title:'修改标题后不可复用旧请求',declaration:true},409)
    assert.notEqual((await api('ad-requests',req('pre'+runId))).creative.title,draft.title)
    await admin('console/review',{id:plan.id,status:'APPROVED'})
    ad=await api('ad-requests',req())
    assert.equal(ad.creative.title,draft.title)
    assert.equal(ad.clickUrl,landing)
    assert.equal((await api('ad-requests',req())).requestId,ad.requestId)
    await api('ad-requests',{requestId:runId,context:{category:'camera'}},409)
    return '#'+ad.requestId+' · '+ad.reason
 })
 await test('外部报表 · 按计划申请、人工核验、按日去重与撤回',async()=>{
   const referenceNo='lab-'+runId,id=plan.id
   const access=(who,operation,code=200)=>who('console/report-access',{id,operation,referenceNo,verified:true},{},code)
   await access(merchant,'request')
   await access(merchant,'approve',403)
   const {secret}=await access(admin,'approve')
   assert.ok(secret?.length===64)
   const date=sql('SELECT CURRENT_DATE')
   const upload=(patch={},status=200)=>client()('v3/provider-report',{campaign:id,date,referenceNo,orders:3,...patch},{'X-Report-Key':secret},status)
   try{
     await upload({campaign:id+1},403)
     await upload({referenceNo:'another'},403)
     await upload({email:'unwanted'},400)
     assert.equal((await upload()).repeat,false)
     assert.equal((await upload()).repeat,true)
     await upload({orders:1.5},400)
     await upload({orders:2},409)
     const rows=(await merchant('console/measurement?days=7')).rows
     assert.ok(rows.every(x=>x.advertiser===rows[0].advertiser&&!x.secret))
     const n=rows.find(x=>x.id===id)
     assert.equal(Number(n.orders),3)
     assert.equal(n.daily.find(p=>p.dt===date).orders,3)
     assert.equal(n.daily.filter(p=>p.orders!=null).length,1)
     assert.equal(n.arrivals,0)
   }finally{await access(merchant,'revoke')}
   await upload({},403)
   await merchant('console/report-access',{id,referenceNo:'other-shop',operation:'request'},409)
   return '实验适配器 · 授权失效后拒收 · 未连接真实电商'
 })
 await test('点击顺序、并发重复、预算边界和分账',async()=>{
   await api('ad-events',ev('CLICK'),400)
   const second=await api('ad-requests',req('second'+runId))
   for(const a of [ad,second])await api('ad-events',ev('DISPLAY',a.eventToken))
   const replies=await Promise.all(Array.from({length:8},(_,i)=>api('ad-events',ev('CLICK',i%2?ad.eventToken:second.eventToken))))
   assert.equal(replies.filter(r=>r.charged).length,1)
   assert.equal(sql('SELECT COUNT(*),SUM(amount),SUM(amount-income-fee) FROM ledger WHERE campaign='+Number(plan.id)),'1\t500000\t0')
   return '8 次并发 · 扣款 ¥0.50 · 差额 ¥0.00'
 })
 browser=await chromium.launch({executablePath:edgePath(),args:flags,headless:true})
 await test('冻结子站、解冻与前端联调隔离',async()=>{
    await admin('console/member',{site,status:'FROZEN'})
    try{await api('ad-requests',req('freeze'+runId),403)}
    finally{await admin('console/member',{site,status:'ACTIVE'})}
    await api('check',{})
 })
 await test('无后端博客 · HTTPS 嵌入和沙箱回执',async()=>{
    const p=await browser.newPage({viewport:{width:390,height:844}})
    await p.goto(origin('blog'))
    await p.locator('aside').waitFor({timeout:6000})
    await p.screenshot({path:out+'/blog.png'})
    const response=p.waitForResponse(r=>r.url().endsWith('/bridge/sandbox')&&r.request().method()==='POST'&&r.request().postDataJSON().type==='CLICK',{timeout:5000})
    await p.getByText('测试点击',{exact:true}).click()
    assert.equal((await response).status(),200)
    await p.close()
 })
 await test('Python 标准库 · HTTPS 沙箱检查、取广告、回传与追踪号',async()=>{
    const previous=sql('SELECT COUNT(*) FROM ledger')
    const {stdout,stderr}=await promisify(execFile)(process.env.ECO_PYTHON||'python',['-B','examples/v3_publisher.py'],{
      windowsHide:true,timeout:24000,
      env:{...process.env,ECO_ENV:'sandbox',ECO_SITE:site,ECO_SLOT:slot,ECO_API:origin('ads')+'/ads/api',
        ECO_KEY:sandboxKey,ECO_CA_FILE:dir+'/hosts-r3.pem',ECO_TEST_LOOPBACK:'1'}})
    const result=JSON.parse(stdout)
    assert.ok(result.filled&&result.receipt.accepted&&!result.receipt.charged)
    assert.equal(sql('SELECT COUNT(*) FROM ledger'),previous)
    const trace=stderr.match(/check 200 ([0-9a-f]{16})/)?.[1]
    assert.ok(trace)
    const info=await admin('console/developer?site='+site+'&days=1')
    assert.ok(info.logs.some(x=>x.trace===trace&&x.channel==='sandbox'))
    assert.ok(info.slots.find(x=>x.code===slot)?.sandboxAt)
    return '服务端沙箱 · '+trace+' · 账本不变'
 })
 const publisher=client(),publisherName='editor'+runId
 await test('发布商按站授权 · 成员只看本站，回执无密钥与访客标识',async()=>{
   await publisher('console/enroll',{username:publisherName,password,site,note:'独立站联调'})
   const item=(await admin('console/dashboard')).applications.find(x=>x.username===publisherName)
   assert.ok(item)
   await admin('console/application',{id:item.id,status:'APPROVED'})
   await publisher('login',{username:publisherName,password})
   await publisher('console/developer?site=news',undefined,403)
   await merchant('console/developer?site='+site,undefined,403)
   const info=await publisher('console/developer?site='+site+'&days=7')
   assert.equal(info.info.site,site)
   assert.equal(info.canManage,false)
   assert.ok(info.logs.some(x=>x.channel==='embed')&&info.logs.some(x=>x.channel==='live'))
   const body=JSON.stringify(info)
   assert.ok(!body.includes(key)&&!body.includes(sandboxKey)&&!body.match(/"visitor"|"cookie"|"eventToken"|"browser"|"fingerprint"/i))
   const income=info.rows.reduce((a,r)=>a+Number(r.income),0)
   assert.equal(income,Number(sql("SELECT COALESCE(SUM(l.income),0) FROM ledger l JOIN requests r ON r.id=l.request_id WHERE r.site='labblog' AND r.created>=CURDATE()-INTERVAL 6 DAY")))
   return '按广告位收入汇总与流水一致'
 })
 await test('分站回执 · 超过 80 条仍可追踪、游标无重叠、站点权限和异常筛选',async()=>{
    const query='console/developer?site='+site+'&days=7&receipts=1&slot='+slot
    const first=await publisher(query)
    assert.ok(first.logs.length)
    const target=first.logs[0].trace
    for(let i=0;i<81;i++)await api('check',{},200,sandboxKey)
    const latest=await publisher(query)
    assert.equal(latest.logs.length,20)
    assert.ok(latest.next)
    const second=await publisher(query+'&before='+latest.next)
    assert.ok(second.logs.length>0&&second.logs.every(x=>!latest.logs.some(y=>y.trace===x.trace)))
    const match=await publisher(query+'&trace='+target.toUpperCase())
    assert.equal(match.logs.length,1)
    assert.equal(match.logs[0].trace,target)
    await publisher(query+'&trace=nothex',undefined,400)
    await publisher(query.replace(slot,'NEWS_FEED'),undefined,400)
    await publisher(query.replace('site='+site,'site=news'),undefined,403)
    await api('check',{environment:'sandbox'},403)
    const bad=await publisher(query+'&channel=live&issues=1')
    assert.ok(bad.logs.length&&bad.logs.every(x=>x.channel==='live'&&(x.statusCode===204||x.statusCode>=400)))
    assert.ok(!JSON.stringify(bad).includes(key))
 })
 await test('异常回执 · 分站授权、处理记录、并发冲突与重开',async()=>{
   const q='console/developer?site='+site+'&days=7&receipts=1&slot='+slot+'&issues=1'
   const trace=(await publisher(q)).logs[0].trace
   const body={site,trace,phase:'WORKING',memo:'已核对环境，等待复测',revision:0}
   await merchant('console/incident',body,403)
   await publisher('console/incident',{...body,site:'news'},403)
   await publisher('console/incident',body)
   await admin('console/incident',body,409)
   await admin('console/incident',{...body,phase:'DONE',revision:1,memo:'已完成检查'})
   const filtered=await publisher(q+'&progress=DONE&trace='+trace)
   assert.equal(filtered.logs[0].updates.length,2)
   assert.equal((await publisher(q+'&progress=OPEN&trace='+trace)).logs.length,0)
   await publisher('console/incident',{...body,phase:'REOPENED',revision:2})
   assert.equal((await publisher(q+'&progress=OPEN&trace='+trace)).logs[0].updates.length,3)
 })
 await test('开发者中心 · 手机布局、示例代码、异常回执与 CSV',async()=>{
   const p=await browser.newPage({viewport:{width:1440,height:920},acceptDownloads:true})
   p.setDefaultTimeout(15000)
   try{
     await p.goto(origin('ads')+'/ads/')
     await p.locator('input[autocomplete=username]').fill(publisherName)
     await p.locator('input[autocomplete=current-password]').fill(password)
     await p.locator('.sign button.primary').click()
     await p.locator('nav button').filter({hasText:'开发者中心'}).click()
     const desk=p.locator('.devdesk')
     await desk.locator('.metrics').waitFor()
     await desk.getByText('嵌入标签',{exact:true}).click()
     const embed=await desk.locator('pre').innerText()
     assert.ok(embed.includes(origin('ads'))&&embed.includes(slot)&&!embed.includes(key))
     await desk.getByText('仅异常与无填充',{exact:true}).click()
     await desk.locator('.warn').first().waitFor()
     const trace=await desk.locator('.entry code').first().innerText()
     await desk.getByLabel('回执追踪号').fill(trace)
     await desk.getByLabel('回执追踪号').press('Enter')
     await desk.getByText('已加载 1 条 · '+trace,{exact:true}).waitFor()
     assert.equal(await desk.locator('.entry').count(),1)
     await desk.locator('.signal-board').scrollIntoViewIfNeeded()
     await p.screenshot({path:out+'/outcomes.png'})
     await desk.locator('.logs').scrollIntoViewIfNeeded()
     await p.screenshot({path:out+'/developer.png'})
     await p.setViewportSize({width:390,height:844})
     await desk.getByLabel('计费方式').selectOption('CPC')
     const [download]=await Promise.all([p.waitForEvent('download'),desk.getByText('下载明细',{exact:true}).click()])
     const csv=fs.readFileSync(await download.path(),'utf8')
     assert.ok(csv.includes(slot)&&csv.includes('CPC')&&!csv.includes('VCPM'))
     assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=390))
     await p.evaluate(()=>window.scrollTo(0,0))
     assert.equal(await desk.locator('.summary h2').evaluate(e=>getComputedStyle(e).color),'rgb(255, 255, 255)')
     await p.screenshot({path:out+'/compact.png'})
     await desk.locator('.issue>button').first().click()
     await desk.getByLabel('处理说明').fill('核对广告位与凭证环境')
     await desk.getByText('标记已处理',{exact:true}).click()
     await desk.getByText(/已处理 · 处理异常/).first().click()
     await desk.locator('.issue-note').filter({hasText:'核对广告位与凭证环境'}).waitFor()
     await desk.locator('.issue-note').first().scrollIntoViewIfNeeded()
     assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=390))
     await p.screenshot({path:out+'/incident.png'})
   }catch(e){await p.screenshot({path:dir+'/error-developer.png'});throw e}
   finally{await p.close()}
 })
 await test('换钥清除双环境检查 · 凭证与广告位必须重新匹配',async()=>{
    const old=sandboxKey
    ;({key,sandboxKey}=await admin('console/rotate',{site}))
    await api('check',{environment:'sandbox'},403,old)
    const info=await publisher('console/developer?site='+site+'&days=1')
    assert.ok(info.slots.every(x=>!x.sandboxAt&&!x.liveAt))
    await api('ad-requests',req(),403)
    await api('check',{},200,sandboxKey)
    await api('ad-requests',req(),403)
    await api('check',{})
 })
 await test('390px 开户、草稿恢复、送审与驳回重提',async()=>{
   const p=await browser.newPage({viewport:{width:390,height:844}})
   p.setDefaultTimeout(12000)
   try{
    await p.goto(origin('ads')+'/ads/')
    await p.locator('.merchant-entry').click()
    const inputs=p.locator('.merchant-reg input:not([type=checkbox])')
    for(const [i,val] of ['山野好物','test@example.org','demo'+runId,password].entries())await inputs.nth(i).fill(val)
    await p.locator('.merchant-reg input[type=checkbox]').check()
    await p.locator('.merchant-reg button[type=submit]').click()
    await p.getByText('快速新建外链推广',{exact:true}).click()
    const form=p.locator('.nocode-form')
    await form.getByText('淘宝',{exact:true}).first().click()
    await form.getByPlaceholder('填写实际经营或代理的店铺名').fill('山野好物')
    await form.getByPlaceholder(/轻量降噪/).fill('山野好物 · 耳机')
    await form.getByText('保存草稿',{exact:true}).click()
    await form.locator('.auto-saved-note').filter({hasText:'推广草稿已保存'}).waitFor()
    assert.equal(await p.locator('.toast:visible').filter({hasText:'草稿'}).count(),0)
    // Simulate a full browser profile after a successful save. Restore the
    // page-local native method before leaving this step.
    await p.evaluate(()=>{window.__saveStorageMethod=Storage.prototype.setItem;Storage.prototype.setItem=function(){throw new DOMException('Storage full','QuotaExceededError')}})
    try {
      await form.getByText('保存草稿',{exact:true}).click()
      await form.locator('.auto-saved-note').filter({hasText:'本次未保存'}).waitFor()
    } finally {
      await p.evaluate(()=>{Storage.prototype.setItem=window.__saveStorageMethod;delete window.__saveStorageMethod})
    }
    for(let i=0;i<2;i++){
      await p.keyboard.press('Escape')
      await form.waitFor({state:'hidden'})
      await p.getByText('快速新建外链推广',{exact:true}).click()
      await form.getByText('恢复草稿',{exact:true}).click()
      await form.getByRole('status').filter({hasText:'已恢复上次保存的推广草稿'}).waitFor()
      assert.equal(await form.getByPlaceholder(/轻量降噪/).inputValue(),'山野好物 · 耳机')
    }
    await form.locator('input[type=file]').first().setInputFiles('mall/frontend/dist/images/prod-2-headphone.jpg')
    await form.getByText(/用主图制作竖版素材/).click()
    await form.getByLabel('放大比例').fill('125')
    await form.getByText('应用裁切',{exact:true}).waitFor()
    await form.locator('canvas').scrollIntoViewIfNeeded()
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=390))
    await p.screenshot({path:out+'/portrait.png'})
    await form.getByText('应用裁切',{exact:true}).click()
    await form.getByText(/竖版已就绪/).first().waitFor()
    await form.locator('input[type=checkbox]').last().check()
    assert(await p.evaluate(()=>document.documentElement.scrollWidth<=390))
    await form.locator('button[type=submit]').scrollIntoViewIfNeeded()
    await p.screenshot({path:out+'/store.png'})
    // Let the service commit, then replace the first reply with a simulated gateway failure.
    let submitted,committed
    await p.route('**/ads/api/console/create',async route=>{
      submitted=route.request().postDataJSON().requestId
      // The browser resolves the test domain, Node sends the original session to the same loopback backend.
      const cookies=await p.context().cookies(origin('ads')+'/ads/api/console/create')
      const actual=await fetch(base('ads')+'/api/console/create',{method:'POST',headers:{
        'Content-Type':'application/json',Cookie:cookies.map(x=>x.name+'='+x.value).join('; '),Origin:origin('ads')
      },body:route.request().postData()})
      committed=(await actual.json()).id
      await route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:'联调模拟响应中断'})})
    },{times:1})
    await form.locator('button[type=submit]').click()
    await form.locator('p[role=alert]').waitFor()
    assert.ok(submitted&&committed)
    await p.reload()
    await p.getByText('快速新建外链推广',{exact:true}).click()
    await form.getByText('恢复草稿',{exact:true}).click()
    await form.getByRole('status').filter({hasText:'已恢复上次保存的推广草稿'}).waitFor()
    const [r]=await Promise.all([p.waitForResponse(r=>r.url().endsWith('/console/create')),form.locator('button[type=submit]').click()])
    assert.equal(r.request().postDataJSON().requestId,submitted)
    assert.equal(r.status(),200)
    const created=await r.json()
    assert.equal(created.id,committed)
    assert.equal(created.status,'PENDING')
    await form.waitFor({state:'hidden'})
    await admin('console/review',{id:created.id,status:'REJECTED',focus:'title',reason:'请补充具体商品型号'})
    await p.reload()
    await p.getByText('1 条待修改重提',{exact:true}).click()
    await p.getByText('修改重提',{exact:true}).first().click()
    await form.getByText(/请补充具体商品型号/).first().waitFor()
    await form.getByText('定位修改项 · 推广标题',{exact:true}).click()
    assert.ok(await form.locator('#nc-fix-title').evaluate(x=>document.activeElement===x))
    await form.getByPlaceholder(/轻量降噪/).fill('山野好物 · X1 耳机')
    await form.locator('input[type=checkbox]').last().check()
    const [retry]=await Promise.all([p.waitForResponse(r=>r.url().endsWith('/console/create')),form.locator('button[type=submit]').click()])
    assert.equal(retry.status(),200)
    const next=await retry.json()
    assert.notEqual(next.id,created.id)
    assert.equal(next.status,'PENDING')
    await admin('console/review',{id:next.id,status:'APPROVED'})
    await admin('console/review',{id:next.id,status:'PAUSED',reason:'演示完成'})
    return '存储不足提醒 · 响应中断与刷新重试仍为同一计划 · 驳回后更正并重新审核'
   }catch(e){
      await p.screenshot({path:dir+'/error-store.png'})
      throw e
   }finally{await p.close()}
 })
 for(const s of ['mall','news','reels'])await launch(s)
 await test('四台独立 Tomcat · 站点凭据与连通性',async()=>{
   for(const s of ['mall','news','reels'])assert.equal((await fetch(base(s)+'/health').then(r=>r.json())).platform,'ok')
 })
 await test('独立运行包 · 健康状态可机读、端口冲突中止且原服务不受影响',async()=>{
   for(const name of ['ads','mall','news','reels']){
     const before=JSON.parse(roleCheck(name,'health','--json'))
     assert.equal(before.site,name)
     assert.equal(before.ready,true)
     assert.throws(()=>roleCheck(name,'check'),/already occupied/)
     assert.deepEqual(JSON.parse(roleCheck(name,'health','--json')),before)
   }
 })
 await test('外站跨站权限默认拒绝，单独核准后可撤销',async()=>{
   const data={visitor:randomUUID(),action:'status'}
   await api('consents',data,403)
   await admin('console/partner-privacy',{site,enabled:true})
   try{
     const state=await api('consents',data)
     assert.equal(state.active,false)
     const grant={...data,action:'grant',scope:state.scope}
     assert.equal((await api('consents',grant)).active,true)
     const challenge=await api('consents',{...data,action:'challenge'})
     assert.ok(challenge.challenge)
     await api('consents',{...data,action:'revoke'})
     await api('consents',{...data,action:'challenge'},403)
   }finally{await admin('console/partner-privacy',{site,enabled:false})}
 })
 const open=async(ctx,site)=>{
   const page=await ctx.newPage()
   page.setDefaultTimeout(9000)
   await page.goto(origin(site)+'/'+site+'/')
   return page
 }
 const grant=async p=>{
    await p.evaluate(()=>window.dispatchEvent(new Event('open-privacy')))
    const dlg=p.locator('dialog[open]')
    await dlg.locator('#guest').waitFor()
    const message=await dlg.locator('#error').textContent()
    assert.ok(await dlg.locator('#allow').isVisible(),new URL(p.url()).pathname+' · '+(message||await dlg.locator('#note').textContent()))
    for(const input of await dlg.locator('#partners input').all())await input.check()
    await dlg.locator('#allow').click()
    await dlg.getByText('已开启',{exact:true}).waitFor()
    await dlg.locator('#close').click()
 }
 await test('访客授权 · 状态暂不可用时不代为授权，重新查询后由本人选择',async()=>{
    const ctx=await browser.newContext({viewport:{width:390,height:844}})
    try{
      const shop=await open(ctx,'mall')
      await shop.locator('.prod-card').first().waitFor()
      const actions=[]
      await shop.route('**/api/local/browser',async route=>{
        const action=route.request().postDataJSON()?.action
        actions.push(action)
        if(action==='status'&&actions.length===1)return route.fulfill({status:503,json:{error:'offline'}})
        return route.continue()
      })
      await shop.evaluate(()=>window.dispatchEvent(new Event('open-privacy')))
      const dlg=shop.locator('dialog[open]')
      await dlg.locator('#retryGuest').waitFor()
      assert.equal(await dlg.locator('#allow').isVisible(),false)
      assert.match(await dlg.locator('#error').textContent(),/重新查询/)
      await dlg.locator('#retryGuest').click()
      await dlg.locator('#allow').waitFor()
      assert.deepEqual(actions,['status','status'])
      assert.equal(await dlg.locator('#allow').isDisabled(),true)
      assert.equal(await dlg.locator('#partners input:checked').count(),0)
      assert.ok(await dlg.locator('#partners input').count()>0)
      assert.equal(await dlg.locator('#error').textContent(),'')
      await dlg.locator('#close').click()
    }finally{await ctx.close()}
 })
 const ask=p=>p.evaluate(()=>window.Eco.request('NEWS_BOTTOM','camera'))
 const evidence=r=>sql("SELECT CONCAT(evidence,'/',signal_count,'/',fallback) FROM match_diagnostics WHERE request_id="+Number(r.requestId))
 await test('真实跨源博客 · 清单变更不追溯，一次性短票与撤回重放',async()=>{
    const ctx=await browser.newContext()
    try{
      const mall=await open(ctx,'mall')
      await mall.locator('.prod-card').first().waitFor()
      await grant(mall)
      const visit=async id=>{
        const response=mall.waitForResponse(r=>r.url().endsWith('/local/browser')&&r.request().postDataJSON()?.action==='view')
        await mall.goto(origin('mall')+'/mall/#/product/'+id)
        const event=await response
        assert.equal(event.status(),200)
        return event.request().postDataJSON()
      }
      await visit(2)
      await admin('console/partner-privacy',{site,enabled:true})
      const blog=await ctx.newPage()
      await blog.goto(origin('blog'))
      const visitor=randomUUID()
      const consent=action=>api('consents',{action,visitor})
      const state=await consent('status')
      await api('consents',{action:'grant',visitor,scope:state.scope})
      const ticket=async()=>{
        const proof=await consent('challenge')
        return blog.evaluate(async({bridge,challenge})=>{
           const step=p=>fetch(bridge+p,{credentials:'include',method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({challenge})})
           if(!(await step('probe')).ok)return ''
           return (await (await step('prove')).json()).ticket
        },proof)
      }
      const askBlog=async token=>api('ad-requests',{...req(randomUUID()),context:{category:'camera'},visitor,ticket:token})
      const old=await askBlog(await ticket())
      assert.match(evidence(old),/^BROWSER\/0\//)
      await mall.evaluate(()=>window.dispatchEvent(new Event('open-privacy')))
      await mall.locator('dialog[open] #deny').click()
      await mall.getByText('授权已撤回',{exact:false}).waitFor()
      await mall.locator('dialog[open] #close').click()
      await grant(mall)
      const msg=await visit(1)
      const token=await ticket()
      const current=await askBlog(token)
      assert.match(evidence(current),/^BROWSER\/1\//)
      assert.match(current.clickUrl,/product\/1\?/)
      assert.match(evidence(await askBlog(token)),/^NONE\/0\//)
      const late=await ticket()
      await consent('revoke')
      assert.match(evidence(await askBlog(late)),/^NONE\/0\//)
      await mall.evaluate(()=>window.dispatchEvent(new Event('open-privacy')))
      await mall.locator('dialog[open] #deny').click()
      await mall.getByText('授权已撤回',{exact:false}).waitFor()
      assert.equal(await mall.evaluate(m=>fetch('/mall/api/local/browser',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(m)}).then(r=>r.status),msg),403)
      return '旧授权 #'+old.requestId+' · 0 条，新授权 #'+current.requestId+' · 1 条，重放无匹配'
    }finally{await ctx.close();await admin('console/partner-privacy',{site,enabled:false})}
 })
 async function compare(product,policy){
    const ctx=await browser.newContext({viewport:{width:390,height:844}})
    try{
      let probes=0
      ctx.on('response',r=>{if(r.url().includes('/bridge/prove')&&r.ok())probes++})
      if(policy==='blocked'){
        const dev=await ctx.newCDPSession(await ctx.newPage())
        await dev.send('Network.enable')
        await dev.send('Network.setCookieControls',{enableThirdPartyCookieRestriction:true,disableThirdPartyCookieMetadata:true,disableThirdPartyCookieHeuristics:true})
      }
      const shop=await open(ctx,'mall')
      await shop.locator('.prod-card').first().waitFor()
      if(policy==='blocked'){
        const cdp=await ctx.newCDPSession(shop)
        await cdp.send('Network.enable')
        await cdp.send('Network.setCookieControls',{enableThirdPartyCookieRestriction:true,disableThirdPartyCookieMetadata:true,disableThirdPartyCookieHeuristics:true})
        await shop.reload()
        await shop.locator('.prod-card').first().waitFor()
      }
      await grant(shop)
      if(policy==='allow'&&product===2){
        await shop.evaluate(()=>window.dispatchEvent(new Event('open-privacy')))
        await shop.locator('dialog[open] #deny').waitFor()
        await shop.screenshot({path:out+'/consent.png'})
        await shop.locator('dialog[open] #close').click()
      }
      partition(policy==='partitioned')
      await shop.goto(origin('mall')+'/mall/#/product/'+product)
      for(let i=0;i<24&&!probes;i++)await wait(120)
      await wait(600)
      const press=await open(ctx,'news')
      await press.locator('.lead-main').first().waitFor()
      const before=await ask(press)
      assert.equal(before.matchType,'CONTEXT')
      await grant(press)
      const ad=await ask(press)
      assert.ok(ad,'no fill')
      const ev=evidence(ad)
      console.log('Browser',policy,probes,ad.matchType,ev)
      if(policy==='allow'){
        assert.equal(ad.matchType,'LINKED_PRODUCT')
        assert.equal(ad.category,product===2?'audio':'sports')
        assert.ok(ad.url.startsWith(origin('mall')))
        assert.ok(ad.image.startsWith(origin('ads')))
        await shop.evaluate(()=>window.dispatchEvent(new Event('open-privacy')))
        await shop.locator('dialog[open] #deny').click()
        await shop.getByText('授权已撤回',{exact:false}).waitFor()
        assert.equal((await ask(press)).matchType,'CONTEXT')
      }else{
        assert.equal(ad.matchType,'CONTEXT')
        if(policy==='blocked')assert.equal(probes,0)
        else assert.ok((await ctx.cookies()).some(c=>c.name==='__Host-eco'&&c.partitionKey),'Partitioned cookie not observed')
      }
      return '#'+ad.requestId+' · '+ev+' · '+ad.matchType+' · '+ad.category
    }finally{await ctx.close()}
 }
 for(const [id,policy] of [[2,'allow'],[1,'allow'],[1,'blocked'],[2,'partitioned']])await test('三站 · '+policy+' · '+(id===1?'跑鞋':'耳机'),()=>compare(id,policy))
 const callPage=async(page,path,data,status=200)=>{
    const r=await page.evaluate(async({path,data})=>{
      const url='/'+location.pathname.split('/')[1]+'/api/'+path
      const res=await fetch(url,data?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}:{})
      return {status:res.status,body:await res.json().catch(()=>null)}
    },{path,data})
    assert.equal(r.status,status,path+' status '+r.status)
    return r.body
 }
 partition(false)
 const shopSite='labstore',shopBase={site:shopSite,base:base('ads').replace(/\/ads$/,'')}
 const randomRef=()=>randomUUID().replaceAll('-','')+randomUUID().replaceAll('-','')
 const subject=randomRef(),publisherRef=randomRef(),session=randomRef()
 const permission=(enabled,owner=shopSite,code=200)=>admin('console/partner-privacy',{site:owner,enabled},code)
 let shop
 const event=()=>({productId:101,category:'audio',type:'ADD_CART',eventId:randomUUID(),occurred:Date.now()})
 const startExternal=()=>api('identity',{subject:publisherRef,action:'start',source:shopSite})
 await test('第三方电商 · 沙箱不解锁、正式检查无需广告位、目录及独立核准',async()=>{
   if(!Number(sql("SELECT COUNT(*) FROM partners WHERE site='labstore'")))await admin('console/partner',{site:shopSite,origin:origin('store'),kind:'ADVERTISER',name:'远山商行'})
   const keys=await admin('console/rotate',{site:shopSite})
   shop=commerce({...shopBase,key:keys.key})
   const dev=commerce({...shopBase,key:keys.sandboxKey,environment:'sandbox'})
   assert.equal((await dev.check()).kind,'ADVERTISER')
   await permission(true,shopSite,403)
   await assert.rejects(dev.identity(subject),{status:403})
   await client()('v3/check',{slot,environment:'live'},{'X-Key':keys.key,'X-Site':shopSite},400)
   assert.equal((await shop.check()).environment,'live')
   await assert.rejects(shop.identity(subject),{status:403})
   await assert.rejects(shop.consent(randomUUID()),{status:403})
   await assert.rejects(shop.report({subject},event()),{status:403})
   const item={title:'旅行耳机',category:'audio',revision:Date.now(),landing:origin('store')+'/products/101',available:true}
   assert.equal((await shop.product(101,item)).category,'audio')
   await assert.rejects(shop.product(101,{...item,revision:item.revision-1}),{status:409})
   await permission(true)
   await permission(true,site)
   assert.equal((await shop.identity(subject)).peers[site],origin('blog'))
   assert.equal((await shop.report({subject},event())).accepted,0)
 })
 await test('电商接入面板 · 390px、三种语言与真实目录协议',async()=>{
   const p=await browser.newPage({viewport:{width:1440,height:920}})
   p.setDefaultTimeout(13000)
   try{
     await p.goto(origin('ads')+'/ads/')
     await p.locator('input[autocomplete=username]').fill('admin')
     await p.locator('input[autocomplete=current-password]').fill(password)
     await p.locator('.sign button.primary').click()
     await p.locator('nav button').filter({hasText:'会员管理'}).click()
     await p.locator('.list-tools input').first().fill(shopSite)
     await p.getByRole('button',{name:'电商接入',exact:true}).first().click()
     const panel=p.locator('.commerce-access')
     await panel.getByText('商品目录 v2',{exact:true}).click()
     for(const lang of ['cURL','Node.js','Python']){
       await panel.getByText(lang,{exact:true}).click()
       assert.match(await panel.locator('pre').innerText(),/PUT/)
       assert.match(await panel.locator('pre').innerText(),/v2\/products\/101/)
     }
     await panel.getByText('免输码账号',{exact:true}).click()
     assert.match(await panel.locator('pre').innerText(),/subject/)
     await p.screenshot({path:out+'/commerce.png'})
     await p.setViewportSize({width:390,height:844})
     await p.waitForTimeout(350)
     assert.ok(await panel.evaluate(el=>el.getBoundingClientRect().width<=390&&el.scrollWidth<=el.clientWidth+1&&document.documentElement.scrollWidth<=390))
     assert.ok(await panel.locator('.ca-origin').evaluate(el=>el.getBoundingClientRect().height<=parseFloat(getComputedStyle(el).lineHeight)*1.5||el.offsetHeight<=24))
     await panel.evaluate(el=>{for(let node=el;node;node=node.parentElement)node.scrollTop=0})
     await p.waitForTimeout(200)
     await p.screenshot({path:out+'/commerce-mobile.png'})
   }catch(e){await p.screenshot({path:dir+'/error-commerce.png'});throw e}finally{await p.close()}
 })
 await test('外部商城与博客 · 访客双向同意、跨域短票、撤回后清理',async()=>{
   const ctx=await browser.newContext()
   const visitor=randomUUID(),guest=randomUUID()
   try{
     const store=await open(ctx,'store'),blog=await open(ctx,'blog')
     const state=await shop.consent(visitor)
     assert.ok(state.targets.some(t=>t.site===site))
     await shop.consent(visitor,'grant',state.scope)
     const dest=await api('consents',{action:'status',visitor:guest})
     await api('consents',{action:'grant',scope:dest.scope,visitor:guest})
     const proof=async(page,challenge)=>page.evaluate(async({bridge,challenge})=>{
       const step=name=>fetch(bridge+name,{credentials:'include',method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({challenge})})
       if(!(await step('probe')).ok)throw Error('probe')
       return (await (await step('prove')).json()).ticket
     },await challenge)
     const ticket=await proof(store,shop.consent(visitor,'challenge'))
     assert.ok(ticket)
     const payload=event()
     assert.ok((await shop.report({visitor,ticket},payload)).ok)
     await assert.rejects(shop.report({visitor,ticket},payload),{status:403})
     const adProof=async()=>api('ad-requests',{...req(randomUUID()),visitor:guest,ticket:await proof(blog,api('consents',{action:'challenge',visitor:guest}))})
     assert.match(evidence(await adProof()),/^BROWSER\/1\//)
     await shop.consent(visitor,'revoke')
     assert.match(evidence(await adProof()),/^BROWSER\/0\//)
     await api('consents',{action:'revoke',visitor:guest})
     assert.equal(sql("SELECT COUNT(*) FROM source_events WHERE site='labstore'"),'0')
   }finally{await ctx.close()}
 })
 await test('新闻选择外部商城 · 双源弹窗确认、清除兴趣防迟到重放、撤回',async()=>{
    const ctx=await browser.newContext({viewport:{width:390,height:844}})
    try{
      await ctx.addCookies([{name:'lab_session',value:session,url:origin('store'),httpOnly:true,secure:true,sameSite:'Lax'}])
      let ticket
      bindStore(async(req,res)=>{
        assert.ok(req.headers.cookie?.includes('lab_session='+session))
        let state
        if(req.method==='GET')state=await shop.identity(subject)
        else{
          assert.equal(req.method,'POST')
          assert.equal(req.headers.origin,origin('store'))
          let raw=''
          for await(const chunk of req)raw+=chunk
          const body=JSON.parse(raw)
          assert.equal(body.expectedAccount,'旅行者')
          assert.equal(body.action,'connect')
          ticket=body.identityTicket
          state=await shop.identity(subject,'connect',{target:body.target,ticket})
        }
        res.setHeader('Content-Type','application/json')
        res.end(JSON.stringify({...state,accountName:'旅行者'}))
      })
      const press=await open(ctx,'news')
      await callPage(press,'register',{username:'s'+runId,password})
      await press.reload()
      await press.locator('.lead-main').first().waitFor()
      await press.evaluate(()=>window.dispatchEvent(new Event('open-privacy')))
      const dialog=press.locator('dialog[open]')
      await dialog.locator('#source').selectOption(shopSite)
      await press.screenshot({path:out+'/choose-store.png'})
      const [popup]=await Promise.all([press.waitForEvent('popup'),dialog.locator('#connect').click()])
      await popup.locator('#approve').waitFor({timeout:12000})
      assert.equal(new URL(popup.url()).origin,origin('store'))
      assert.equal((await shop.identity(subject)).linked,false)
      await popup.screenshot({path:out+'/store-grant.png'})
      await popup.locator('#approve').click()
      await dialog.getByText('撤回',{exact:true}).waitFor()
      await assert.rejects(shop.identity(subject,'connect',{target:'news',ticket}),{status:403})
      const signal=event()
      assert.equal((await shop.report({subject},signal)).accepted,1)
      const grant=(await shop.identity(subject)).items[0]
      press.once('dialog',d=>d.accept())
      await dialog.getByText('清除共享兴趣',{exact:true}).click()
      await dialog.getByText(/已清除这项授权/).waitFor()
      assert.equal(sql('SELECT COUNT(*) FROM behaviors WHERE uid='+Number(grant.id)),'0')
      assert.equal((await shop.report({subject},{...signal,eventId:randomUUID()})).accepted,0)
      assert.equal((await shop.report({subject},event())).accepted,1)
      await dialog.getByText('撤回',{exact:true}).click()
      await dialog.getByText('当前没有跨站授权',{exact:true}).waitFor()
      assert.equal((await shop.identity(subject)).linked,false)
      assert.equal(sql('SELECT COUNT(*) FROM behaviors WHERE uid='+Number(grant.id)),'0')
    }finally{bindStore(null);await ctx.close()}
 })
 await test('授权绑定来源与目标 · 轮换密钥后不恢复旧授权与待用票',async()=>{
   const {ticket}=await startExternal()
   await assert.rejects(shop.identity(subject,'connect',{target:site,ticket:randomRef()}),{status:403})
   await assert.rejects(shop.identity(subject,'connect',{target:'news',ticket}),{status:403})
   const grant=(await shop.identity(subject,'connect',{target:site,ticket})).items[0]
   const pending=await api('identity',{action:'start',source:shopSite,subject:randomRef()})
   assert.equal((await shop.report({subject},event())).accepted,1)
   const keys=await admin('console/rotate',{site:shopSite})
   await assert.rejects(shop.check(),{status:403})
   shop=commerce({...shopBase,key:keys.key})
   await shop.check()
   await assert.rejects(shop.identity(subject),{status:403})
   await permission(true)
   assert.equal((await shop.identity(subject)).linked,false)
   await assert.rejects(shop.identity(subject,'connect',{target:site,ticket:pending.ticket}),{status:403})
   assert.equal(sql('SELECT COUNT(*) FROM behaviors WHERE uid='+Number(grant.id)),'0')
 })
 await permission(false)
 await permission(false,site)
 const userName='p'+runId
 const credentials={username:userName,password}
 let activeGrant=0
 await test('免输码账户授权 · 两站独立登录与显式同意',async()=>{
    const ctx=await browser.newContext({viewport:{width:390,height:844}})
    try{
      const mall=await open(ctx,'mall'),press=await open(ctx,'news')
      await callPage(mall,'register',credentials)
      await callPage(press,'register',credentials)
      await press.reload()
      await press.locator('.lead-main').first().waitFor()
      assert.equal((await callPage(press,'local/privacy')).linked,false)
      await press.evaluate(()=>window.dispatchEvent(new Event('open-privacy')))
      const dlg=press.locator('dialog[open]')
      const [popup]=await Promise.all([press.waitForEvent('popup'),dlg.locator('#connect').click()])
      await popup.locator('#approve').waitFor({timeout:14000})
      await popup.screenshot({path:out+'/identity.png'})
      const proof=popup.waitForResponse(r=>r.url().endsWith('/api/local/privacy')&&r.request().method()==='POST')
      await popup.locator('#approve').click()
      const confirmed=await proof
      assert.equal(confirmed.status(),200,'授权确认失败 '+confirmed.status())
      const payload=confirmed.request().postDataJSON()
      await callPage(mall,'local/privacy',payload,403)
      await dlg.locator('#list').getByText('撤回',{exact:true}).waitFor()
      const state=await callPage(press,'local/privacy')
      assert.equal(state.linked,true)
      activeGrant=state.items[0].id
      assert.equal((await callPage(mall,'behaviors',{type:'VIEW',productId:2,eventId:randomUUID()})).accepted,1)
    }finally{await ctx.close()}
 })
 await test('第二个浏览器会话 · 授权沿用、同款推荐与跨设备撤回',async()=>{
    assert.ok(activeGrant)
    const second=await browser.newContext()
    try{
      const press=await open(second,'news')
      await callPage(press,'login',credentials)
      const state=await callPage(press,'local/privacy')
      assert.equal(state.items[0].id,activeGrant)
      const seen=await callPage(press,'ad-requests',{slot:'NEWS_BOTTOM',context:'camera'})
      assert.equal(seen.matchType,'LINKED_PRODUCT')
      assert.equal(seen.category,'audio')
      await callPage(press,'local/privacy',{action:'revoke',id:activeGrant})
      assert.equal((await callPage(press,'local/privacy')).linked,false)
      assert.equal(sql('SELECT COUNT(*) FROM behaviors WHERE uid='+Number(activeGrant)),'0')
    }finally{await second.close()}
 })
 await test('授权中心 · 两站授权、错误账号保护、一键撤回及共享兴趣清理',async()=>{
    const ctx=await browser.newContext({viewport:{width:390,height:844}})
    try{
      const mall=await open(ctx,'mall'),news=await open(ctx,'news'),video=await open(ctx,'reels')
      await callPage(mall,'login',credentials)
      await callPage(news,'login',credentials)
      await callPage(video,'register',credentials)
      const account={expectedAccount:credentials.username}
      for(const [target,p] of [['news',news],['reels',video]]){
        const {ticket}=await callPage(p,'local/privacy',{...account,action:'start',source:'mall'})
        await callPage(mall,'local/privacy',{...account,action:'connect',target,identityTicket:ticket})
      }
      await callPage(mall,'behaviors',{type:'VIEW',productId:2,eventId:randomUUID()})
      await callPage(mall,'local/privacy',{action:'revokeAll',expectedAccount:'not-this-account'},403)
      const grants=(await callPage(mall,'local/privacy')).items
      assert.equal(grants.length,2)
      assert.ok(grants.every(g=>g.remainingSeconds>2500000&&!g.target_ref))
      await mall.reload()
      await mall.locator('.prod-card').first().waitFor()
      await mall.evaluate(()=>window.dispatchEvent(new Event('open-privacy')))
      const dialog=mall.locator('dialog[open]')
      await dialog.locator('#scopeSummary').filter({hasText:'生效 2 项'}).waitFor()
      assert.ok(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth))
      await mall.screenshot({path:out+'/scopes.png'})
      mall.once('dialog',d=>d.accept())
      await dialog.locator('#endAll').click()
      await dialog.getByText('当前没有跨站授权').waitFor()
      for(const p of [mall,news,video])assert.equal((await callPage(p,'local/privacy')).linked,false)
      for(const g of grants)assert.equal(sql('SELECT COUNT(*) FROM behaviors WHERE uid='+Number(g.id)),'0')
    }finally{await ctx.close()}
 })
 await test('商城回流 · 商品核验、默认不回传、同意后异步去重',async()=>{
    const ctx=await browser.newContext()
    try{
      const mall=await open(ctx,'mall'),press=await open(ctx,'news')
      await callPage(mall,'login',credentials)
      const seen=await callPage(press,'ad-requests',{slot:'NEWS_FEED',context:'sports'})
      assert.ok(seen.url.startsWith(origin('mall')))
      const u=new URL(seen.url),productId=Number(u.hash.match(/product\/(\d+)/)?.[1])
      const clickRef=new URLSearchParams(u.hash.split('?')[1]).get('ad_click_id')
      assert.ok(productId&&clickRef)
      for(const type of ['DISPLAY','CLICK'])await callPage(press,'ad-events',{type,token:seen.token})
      const arrival=()=>callPage(mall,'local/visits',{sourceSite:'news',productId,clickRef})
      assert.equal((await arrival()).data.recorded,false)
      assert.equal((await callPage(mall,'local/privacy',{action:'measurement',value:true,expectedAccount:credentials.username})).measurement,true)
      assert.equal((await arrival()).data.recorded,true)
      assert.equal((await arrival()).data.recorded,false)
      const checkout=async measure=>{
        const items=(await callPage(mall,'local/cart',{productId,quantity:1})).data.items
        const result=(await callPage(mall,'local/cart/simulate',{items,measure})).data
        assert.equal(result.receipts[0].shared,!!measure)
        assert.equal(result.receipts[0].lines[0].product,productId)
        assert.equal(result.receipts[0].lines[0].price,items[0].subtotalCents)
        return items[0].subtotalCents
      }
      const query='SELECT COALESCE(cents,0) FROM verified_visits WHERE request_id='+Number(seen.requestId)
      await checkout(undefined)
      assert.equal(sql(query),'0')
      const amount=await checkout(true)
      await checkout(true)
      for(let i=0;i<22&&sql(query)==='0';i++)await wait(1000)
      assert.equal(Number(sql(query)),amount)
      assert.equal(Number(sql('SELECT COUNT(*) FROM order_visits WHERE request_id='+Number(seen.requestId),'mall')),1)
      assert.equal((await callPage(mall,'local/privacy',{action:'measurement',value:false,expectedAccount:credentials.username})).measurement,false)
      return '单次回流只计一次 · 模拟结算'
    }finally{await ctx.close()}
 })
 await test('转化追踪 · 管理端明细、手机布局与角色隔离',async()=>{
   await publisher('console/measurement',undefined,403)
   const p=await browser.newPage({viewport:{width:1440,height:920}})
   p.setDefaultTimeout(13000)
   try{
     await p.goto(origin('ads')+'/ads/')
     await p.locator('input[autocomplete=username]').fill('admin')
     await p.locator('input[autocomplete=current-password]').fill(password)
     await p.locator('.sign button.primary').click()
     await p.locator('nav button').filter({hasText:'转化追踪'}).click()
     await p.locator('.measure-kpis').waitFor()
     await p.locator('.plan-heading').first().click()
     assert.ok(await p.evaluate(()=>[...document.querySelectorAll('.measure-row')].every(el=>Math.abs(el.clientWidth-document.querySelector('.measure-top').clientWidth)<4)))
     await p.screenshot({path:out+'/measure.png'})
     await p.setViewportSize({width:390,height:844})
     await p.locator('.measure-desk select').first().selectOption('14')
     await p.locator('.measure-desk[aria-busy=false]').waitFor()
     assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=390))
     await p.screenshot({path:out+'/measure-mobile.png'})
   }catch(e){await p.screenshot({path:dir+'/error-measure.png'});throw e}finally{await p.close()}
 })
 await test('逐日追踪 · 商城汇总核对、外部缺报、键盘切日、CSV 下载',async()=>{
   const p=await browser.newPage({viewport:{width:390,height:844}})
   p.setDefaultTimeout(10000)
   try{
     const {rows}=await admin('console/measurement?days=7')
     const local=rows.find(x=>x.conversions>0&&x.advertiser==='mall')
     assert.ok(local)
     for(const key of ['clicks','conversions','arrivals','cents'])assert.equal(local.daily.reduce((n,d)=>n+d[key],0),Number(local[key]))
     await p.goto(origin('ads')+'/ads/')
     await p.locator('input[autocomplete=username]').fill('admin')
     await p.locator('input[autocomplete=current-password]').fill(password)
     await p.locator('.sign button.primary').click()
     await p.getByRole('button',{name:'展开菜单',exact:true}).click()
     await p.locator('nav button').filter({hasText:'转化追踪'}).click()
     await p.locator('.measure-kpis').waitFor()
     const field=p.getByLabel('搜索转化计划')
     const choose=async id=>{
       await field.fill('#'+id)
       await p.locator('.plan-heading').filter({hasText:new RegExp('#'+id+'(?![0-9])')}).first().click()
       await p.locator('.daily').evaluate(el=>el.scrollIntoView({block:'center'}))
       assert.equal(await p.locator('.daily .bars button').count(),7)
     }
     await choose(local.id)
     await p.screenshot({path:out+'/daily.png'})
     await choose(plan.id)
     await p.locator('.daily .figures').getByText('3',{exact:true}).waitFor()
     await p.locator('.daily .bars button').last().press('ArrowLeft')
     await p.locator('.daily .figures').getByText('未上报').waitFor()
     const [download]=await Promise.all([p.waitForEvent('download'),p.locator('.daily button').filter({hasText:'导出 CSV'}).click()])
     const csv=fs.readFileSync(await download.path(),'utf8').trim().split(/\r?\n/)
     assert.equal(csv.length,8)
     assert.ok(csv.at(-1).endsWith(',3,已上报')&&csv.at(-2).endsWith(',,未上报'))
     assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=390))
     await p.screenshot({path:out+'/source.png'})
   }catch(e){await p.screenshot({path:dir+'/error-daily.png'});throw e}finally{await p.close()}
 })
 await test('计划对比 · 直连口径、合计比率、缺报筛选、导出与切期清空',async()=>{
   const p=await browser.newPage({viewport:{width:390,height:844}})
   p.setDefaultTimeout(10000)
   try{
     const {rows}=await admin('console/measurement?days=7')
     const eligible=rows.filter(x=>x.advertiser==='mall'||Number(x.connected)).sort((a,b)=>b.clicks-a.clicks||a.id-b.id)
     assert.ok(eligible.length>=2)
     await p.goto(origin('ads')+'/ads/')
     await p.locator('input[autocomplete=username]').fill('admin')
     await p.locator('input[autocomplete=current-password]').fill(password)
     await p.locator('.sign button.primary').click()
     await p.getByRole('button',{name:'展开菜单',exact:true}).click()
     await p.locator('nav button').filter({hasText:'转化追踪'}).click()
     const panel=p.locator('.comparison')
     await panel.locator('.opener').click()
     const choices=panel.locator('input[type=checkbox]')
     assert.equal(await choices.count(),eligible.length)
     const selected=eligible.slice(0,2)
     for(let i=0;i<2;i++)await choices.nth(i).check()
     const sum=k=>selected.reduce((a,b)=>a+Number(b[k]),0)
     const rate=(a,b)=>b?(100*a/b).toFixed(1)+'%':'—'
     const arrival=rate(sum('arrivals'),sum('clicks'))
     const conversion=rate(sum('conversions'),sum('arrivals'))
     assert.equal(await panel.locator('.combined').textContent(),'合计到站率 '+arrival+'　到站结算率 '+conversion)
     await panel.getByLabel('查找对比计划').fill('zz-not-found')
     await panel.getByText('清除搜索').click()
     assert.equal(await panel.locator('article').count(),2)
     await panel.evaluate(el=>el.scrollIntoView({block:'center'}))
     await p.screenshot({path:out+'/comparison.png'})
     assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=390))
     const [download]=await Promise.all([p.waitForEvent('download'),panel.getByText('导出对比').click()])
     const csv=fs.readFileSync(await download.path(),'utf8').trim().split(/\r?\n/)
     assert.equal(csv.length,4)
     assert.equal(csv[3],['合计',sum('clicks'),sum('arrivals'),arrival,sum('conversions'),conversion,(sum('cents')/100).toFixed(2)].join(','))
     if(eligible.length>4){
       await choices.nth(2).check();await choices.nth(3).check()
       assert.ok(await choices.nth(4).isDisabled())
     }
     await p.getByLabel('计划类别',{exact:true}).selectOption('gap')
     assert.equal(await p.locator('.measure-row').count(),rows.filter(r=>r.advertiser!=='mall'&&!Number(r.connected)&&r.phase==='ACTIVE'&&Number(r.reports||0)<7).length)
     await p.getByLabel('归因周期').selectOption('14')
     await p.locator('.measure-desk[aria-busy=false]').waitFor()
     await panel.locator('.opener').click()
     assert.equal(await panel.locator('input:checked').count(),0)
   }catch(e){await p.screenshot({path:dir+'/error-compare.png'});throw e}finally{await p.close()}
 })
 await (await import('./ops-test.mjs')).operations({test,admin,merchant,client,api,ev,req,browser,origin,base,password,username,sql,runId,randomRef,out,publisher,plan})
 await test('站点地址 · 管理员权限、输入校验和并发保护',async()=>{
   const path='console/addresses',current=await admin(path)
   const body={...current.origins,revision:current.revision}
   await client()(path,undefined,401)
   for(const other of [merchant,publisher]){
     await other(path,undefined,403)
     await other(path,body,403)
   }
   for(const mall of ['javascript:alert(1)','http://mall.test','https://admin@mall.test','https://10.0.0.1:65536','https://mall.test:0','https://mall.test/x','https://mall.test?x','https://010.0.0.1','https://mall.test#bad']){
     await admin(path,{...body,mall},400)
   }
   await admin(path,{...body,revision:current.revision+1},409)
   assert.deepEqual(await admin(path),current)
 })
 await test('站点地址 · 四站修改、跳转、移动端、配置下载与恢复',async()=>{
   const path='console/addresses',before=await admin(path)
   const sites=['ads','mall','news','reels']
   const old=Object.fromEntries(sites.map(id=>[id,origin(id)]))
   assert.deepEqual(before.origins,old)
   const p=await browser.newPage({viewport:{width:1440,height:990}})
   p.setDefaultTimeout(10000)
   p.on('dialog',dialog=>dialog.accept())
   try{
     await p.goto(origin('ads')+'/ads/')
     await p.locator('input[autocomplete=username]').fill('admin')
     await p.locator('input[autocomplete=current-password]').fill(password)
     await p.locator('.sign button.primary').click()
     await p.locator('nav button').filter({hasText:'站点地址'}).click()
     const panel=p.locator('.addresses')
     const sidebar=id=>p.locator('aside nav a[href$="/'+id+'/"]')
     await panel.locator('.ads input').first().waitFor()
     for(const id of sites.slice(1)){
       const [tab]=await Promise.all([p.waitForEvent('popup'),sidebar(id).click()])
       await tab.waitForLoadState('domcontentloaded')
       assert.ok(tab.url().startsWith(origin(id)+'/'+id+'/'))
       assert.equal(await tab.evaluate(()=>window.opener),null)
       await tab.close()
     }
     const save=panel.getByRole('button',{name:'保存地址'})
     await panel.locator('.ads input').last().fill('65536')
     assert.ok(await save.isDisabled())
     const desired={}
     for(const [i,id] of sites.entries()){
       const host='192.0.2.'+(i?20:10),port=String(8443+i)
       await panel.locator('.'+id+' input').first().fill(host)
       await panel.locator('.'+id+' input').last().fill(port)
       desired[id]='https://'+host+':'+port
     }
     assert.ok(await save.isEnabled())
     await p.screenshot({path:out+'/addresses.png'})
     await save.click()
     await panel.getByText('地址已保存',{exact:false}).waitFor()
     await p.locator('aside nav a[href="'+desired.mall+'/mall/"]').waitFor({state:'attached'})
     for(const id of sites.slice(1))assert.equal(await sidebar(id).getAttribute('href'),desired[id]+'/'+id+'/')
     for(const user of [merchant,publisher,admin]){
       const data=await user('console/dashboard')
       assert.deepEqual(data.siteOrigins,desired)
       assert.equal(data.mallOrigin,desired.mall)
       assert.equal(data.assetsBase,desired.ads+'/ads')
     }
     await admin(path,{...old,revision:before.revision},409)
     await p.reload()
     await p.locator('nav button').filter({hasText:'站点地址'}).click()
     for(const [i,id] of sites.entries()){
       const [download]=await Promise.all([p.waitForEvent('download'),panel.getByText(id+'-config.json',{exact:true}).click()])
       const config=JSON.parse(fs.readFileSync(await download.path(),'utf8'))
       assert.deepEqual(config,{port:19080+i,publicOrigin:desired[id],browserOrigin:desired.ads,apiBase:desired.ads+'/ads/api',
         ...(id==='ads'?{origins:{mall:desired.mall,news:desired.news,reels:desired.reels}}:{}),mysqlPort:3306,prefix:'eco_v3_'})
     }
     await p.setViewportSize({width:390,height:844})
     await p.evaluate(()=>window.scrollTo(0,0))
     assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=390))
     await p.screenshot({path:out+'/addresses-mobile.png',fullPage:true})
     await panel.getByText('恢复部署默认').click()
     await save.click()
     await panel.getByText('地址已保存',{exact:false}).waitFor()
     assert.deepEqual((await admin(path)).origins,old)
   }catch(e){await p.screenshot({path:dir+'/error-addresses.png'});throw e}
   finally{
     await p.close()
     const after=await admin(path)
     if(sites.some(id=>after.origins[id]!==old[id]))await admin(path,{...old,revision:after.revision})
   }
 })
 await test('撤回优先 · 平台离线暂停本地共享，恢复后删除回执可追踪',async()=>{
   const ctx=await browser.newContext()
   try{
     const shop=await open(ctx,'mall'),news=await open(ctx,'news')
     const account={username:'off'+runId,password}
     for(const p of [shop,news])await callPage(p,'register',account)
     const {ticket}=await callPage(news,'local/privacy',{action:'start',source:'mall',expectedAccount:account.username})
     const grant=await callPage(shop,'local/privacy',{action:'connect',target:'news',identityTicket:ticket,expectedAccount:account.username})
     assert.equal(grant.linked,true)
     const signal={type:'VIEW',productId:2,eventId:randomUUID()}
     assert.equal((await callPage(shop,'behaviors',signal)).accepted,1)
     await stopRole('ads')
     try{
       const offline=await callPage(shop,'local/privacy',{action:'revokeAll',expectedAccount:account.username})
       assert.equal(offline.pending,true)
       assert.equal(offline.linked,false)
       assert.equal((await callPage(shop,'behaviors',{...signal,eventId:randomUUID()})).accepted,0)
     }finally{await launch('ads')}
     let next=await callPage(shop,'local/privacy')
     for(let i=0;i<47&&next.pending;i++){await wait(1000);next=await callPage(shop,'local/privacy')}
     assert.equal(next.pending,false)
     assert.ok(next.tasks.some(t=>t.action==='revokeAll'&&t.done))
     assert.equal((await callPage(news,'local/privacy')).linked,false)
     assert.equal((await callPage(shop,'behaviors',signal)).accepted,0)
     assert.equal(sql('SELECT COUNT(*) FROM behaviors WHERE uid='+Number(grant.items[0].id)),'0')
   }finally{await ctx.close()}
 })
 await test('停机恢复 · 聚量离线时新闻与视频可用，广告位无填充',async()=>{
   await stopRole('ads')
   try{
     for(const [s,route] of [['news','articles'],['reels','videos']]){
       const r=await fetch(base(s)+'/api/local/'+route)
       assert.equal(r.status,200)
       assert.ok((await r.text()).length>150)
     }
     const noFill=await fetch(base('news')+'/api/ad-requests',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({slot:'NEWS_FEED'})})
     assert.equal(noFill.status,204)
   }finally{await launch('ads')}
   assert.equal((await fetch(base('news')+'/health').then(r=>r.json())).platform,'ok')
   await api('check',{})
 })
} catch(e){console.error(e.message.slice(0,210));process.exitCode=1;results.push({name:'环境与启动',ok:false,info:'未完成，请查看本机启动日志'})}
finally{
 await browser?.close()
 close()
 fs.writeFileSync(out+'/report.json',JSON.stringify(results,null,2))
 const page='<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>V4.0 · 多机与合作方</title><style>body{background:#f3f6fa;color:#182f47;font:16px/1.7 system-ui;max-width:900px;margin:5vh auto;padding:16px}article{background:white;padding:16px 22px;border-radius:16px;margin:12px 0;overflow-wrap:anywhere}b{color:#007555;margin-right:14px}strong{color:#c33}small{display:block;color:#536980}img{max-width:min(100%,625px);vertical-align:top;margin:10px;border-radius:12px}</style><h1>V4.0 · 多机与合作方</h1><p>本机 HTTPS 独立进程 · '+results.filter(x=>x.ok).length+' / '+results.length+' 通过 · '+new Date().toLocaleString('zh-CN')+'</p><small>未验证 · 公网证书、云端双机、同学自建站点及真实商品跳转。演示资金仅作模拟。</small>'+results.map(r=>'<article>'+(r.ok?'<b>通过</b>':'<strong>失败　</strong>')+r.name+'<small>'+String(r.info).replaceAll('<','&lt;')+'</small></article>').join('')+fs.readdirSync(out).filter(n=>n.endsWith('.png')).map(n=>'<img src="'+n+'">').join('')
 fs.writeFileSync(out+'/report.html',page)
}
