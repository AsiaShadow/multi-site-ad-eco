import assert from 'node:assert/strict'
import {randomUUID,X509Certificate} from 'node:crypto'
import {rootCertificates} from 'node:tls'
import fs from 'node:fs'
import {spawnSync} from 'node:child_process'
import {download} from './v4-connect.mjs'
import path from 'node:path'

/** Only run on the isolated, disposable acceptance database. Never contacts an applicant's website. */
export async function commerceAcceptance({base,password,sql,browser,out}){
 const url=new URL(base)
 assert(['localhost','127.0.0.1'].includes(url.hostname),'仅允许本地 QA')
 assert(/^eco_(qa|v[34]lab[a-z0-9]*)_ads$/.test(String(sql('SELECT DATABASE()')).trim()),'商城验收仅针对隔离测试库')
 const tag=randomUUID().replaceAll('-','').slice(0,8),site='c'+tag
 const owner='app_'+tag,origin='https://'+site+'.example.org:8448'
 const client=()=>{
  let cookie=''
  const send=async (path,body,expect=200,headers={})=>{
   const r=await fetch(base+'/api/'+path,{method:body?'POST':'GET',headers:{Cookie:cookie,'Content-Type':'application/json',...headers},body:JSON.stringify(body)})
   for(const h of r.headers.getSetCookie())if(/^(?:SESSION_ads|JSESSIONID)=/.test(h))cookie=h.split(';')[0]
   const result=await r.json().catch(()=>({}))
   if(![expect].flat().includes(r.status))throw Error(path+' expected '+expect+', got '+r.status+' '+(result.error||'').slice(0,110))
   return {...result,code:r.status}
  }
  send.cookie=()=>cookie
  return send
 }
 const admin=client(),guest=client(),merchant=client()
 await admin('login',{username:'admin',password})
 const intake=(body,expect)=>guest('console/commerce-intake',body,expect)
 const profile={username:owner,password,site,name:'独立试听馆',contact:'QA / contact@example.org',origin,sample:'/products/101',privacy:'/privacy'}
 const invite=(username)=>admin('console/commerce-invite',{username,contact:profile.contact,ticket:'QA-'+tag,verified:true})
 await guest('console/commerce-invite',{},401)
 await admin('console/commerce-invite',{username:owner,contact:profile.contact,ticket:'QA-'+tag},400)
 await intake({...profile,action:'save'},400)
 const oldCode=(await invite(owner)).verification
 const {verification}=await invite(owner)
 assert.match(verification,/^[a-f0-9]{16}$/)
 await intake({...profile,action:'save',verification:oldCode},400)
 await intake({...profile,action:'save',contact:'other@example.org',verification},400)
 const initial=await intake({...profile,action:'save',verification})
 assert.equal(String(sql('SELECT COUNT(*) FROM commerce_contact_passes WHERE used_at IS NOT NULL AND used_intake='+initial.id)),'1')
 assert(!JSON.stringify(initial).includes(verification))
 await intake({...profile,receipt:initial.receipt,revision:initial.revision,action:'save',contact:'changed@example.org',verification},400)
 const save=await intake({...profile,receipt:initial.receipt,revision:initial.revision,action:'save'})
 assert.equal(save.status,'DRAFT')
 const receipt=initial.receipt
 assert(!JSON.stringify((await admin('console/dashboard')).commerceIntakes).includes(receipt))
 await intake({action:'track',receipt:randomUUID()},404)
 await intake({...profile,receipt,action:'submit',revision:save.revision,origin:'https://127.0.0.1:8448'},400)
 let r=await intake({...profile,receipt,action:'submit',revision:save.revision,origin:origin+'/'})
 assert.equal(r.origin,origin);assert.notEqual(r.challenge,receipt)
 await intake({action:'track',receipt:r.challenge},404)
 const proof=(r,opts={},expected=400)=>admin('console/commerce-proof',{id:r.id,site:r.site,revision:r.revision,approvedOrigin:r.origin,...opts},expected)
 const review=(r,opts={},expected=200)=>admin('console/commerce-review',{id:r.id,site:r.site,revision:r.revision,status:'APPROVED',verified:true,...opts},expected)
 await proof(r)
 const ca=new X509Certificate(rootCertificates[0])
 const peer={peerCertificate:ca.raw.toString('base64'),peerFingerprint:ca.fingerprint256.replaceAll(':','').toLowerCase()}
 await proof(r,{approvedPort:true,...peer})
 await proof(r,{approvedPort:true,...peer,fingerprintVerified:true})
 await proof(r,{approvedPort:true,...peer,fingerprintVerified:true,peerFingerprint:'0'.repeat(64)})
 assert.equal(sql("SELECT COUNT(*) FROM commerce_test_cert WHERE intake="+r.id),'0')
 await proof(r,{approvedOrigin:origin.replace(':8448',''),approvedPort:true})
 await review(r,{},400)
 await review(r,{status:'RETURNED',reason:'请重新核实商品页',focus:'sample'})
 const retry=await intake({action:'track',receipt})
 assert.equal(retry.status,'RETURNED')
 r=await intake({...profile,action:'submit',receipt,revision:retry.revision})
 sql("UPDATE commerce_intakes SET expires=NOW()-INTERVAL 1 MINUTE WHERE id="+r.id)
 await proof(r,{approvedPort:true})
 const old=r.challenge
 r=await intake({action:'renew',receipt,revision:r.revision})
 assert.notEqual(old,r.challenge)
 const withdrawn=await intake({...profile,username:'end_'+tag,action:'save',verification:(await invite('end_'+tag)).verification})
 assert.equal((await intake({action:'withdraw',receipt:withdrawn.receipt,revision:withdrawn.revision})).status,'WITHDRAWN')
 // The public HTTPS check is a separate integration boundary. Model its receipt in QA only.
 const syntheticProof=(item)=>sql("UPDATE commerce_intakes SET proven=NOW(3),status='VERIFIED' WHERE status='PENDING' AND id="+item.id)
 syntheticProof(r)
 const both=await Promise.all([review(r,{},[200,409]),review(r,{},[200,409])])
 assert.deepEqual(both.map(x=>x.code).sort(),[200,409])
 // Two unrelated applications claim the same source. The unique origin must
 // also hold when review locks two distinct application rows concurrently.
 const competing='https://duo'+tag+'.example.org:8448'
 const contenders=await Promise.all(['a','b'].map(code=>intake({...profile,username:'duo'+code+tag,site:'du'+code+tag,origin:competing,action:'submit'})))
 for(const row of contenders)syntheticProof(row)
 const decisions=await Promise.all(contenders.map(row=>review(row,{},[200,409])))
 assert.deepEqual(decisions.map(x=>x.code).sort(),[200,409])
 assert.equal(sql("SELECT COUNT(*) FROM claimed_origins WHERE origin='"+competing+"'"),'1')
 assert.equal(sql("SELECT COUNT(*) FROM commerce_sites WHERE origin='"+competing+"'"),'1')
 await review(contenders[decisions.findIndex(d=>d.code===409)],{status:'RETURNED',reason:'同源已登记',focus:'origin'})
 assert.equal(String(sql("SELECT COUNT(*) FROM slots WHERE site='"+site+"'")),'0')
 assert.equal(String(sql("SELECT COUNT(*) FROM commerce_sites WHERE site='"+site+"' AND origin='"+origin+"'")),'1')
 await merchant('login',{username:owner,password})
 await merchant('console/commerce-invite',{},403)
 assert(admin.cookie()&&merchant.cookie()&&merchant.cookie()!==admin.cookie(),'管理员与商城负责人必须使用各自的会话')
 assert.equal((await admin('me')).role,'ADMIN')
 assert.equal((await merchant('me')).role,'ADVERTISER')
 await guest('console/dashboard',undefined,401)
 await merchant('console/commerce-review',{id:r.id,site,revision:r.revision,status:'APPROVED'},403)
 await admin('console/commerce-keys',{site},403)
 // A verified shop can create ordinary ads from its own catalog without requesting API keys.
 const web=(rows,confirm,code)=>merchant('console/catalog-import',{site,rows,confirm},code)
 const entry={sku:'Manual-01',title:'手动录入耳机',category:'audio',landing:profile.sample,available:true}
 assert((await merchant('console/dashboard')).commerceLaunch.manualAccess)
 await guest('console/catalog-import',{site,rows:[entry]},401)
 await admin('console/catalog-import',{site,rows:[entry]},403)
 await merchant('console/catalog-import',{site:'mall',rows:[entry]},400)
 const invalid=await web([entry,{...entry,sku:'wrong',landing:'https://other.example.org/p'},{...entry},{...entry,sku:'unknown',uid:12}])
 assert.deepEqual(invalid.errors.map(x=>x.line),[2,3,4]);assert(!invalid.stamp)
 assert.equal(sql("SELECT COUNT(*) FROM sku_mapping WHERE site='"+site+"'"),'0')
 const pre=await web([entry])
 assert.equal(pre.added,1);assert.equal(pre.rows[0].landing,origin+profile.sample)
 await web([{...entry,title:'已变更'}],pre.stamp,409)
 const again=await Promise.all([web([entry],pre.stamp,[200,409]),web([entry],pre.stamp,[200,409])])
 assert.deepEqual(again.map(x=>x.code).sort(),[200,409])
 const noChange=await web([entry]);assert.equal(noChange.unchanged,1)
 const state=(await merchant('console/dashboard')).commerceLaunch
 assert(!state.checkedAt&&!state.interest&&!state.conversions&&state.firstIssue&&state.items[0].manual)
 const ordinary={productId:state.items[0].id,title:entry.title,category:entry.category,landing:origin+entry.landing,policy:'BROAD',mode:'CPC',price:.5,budget:50,daily:5,media:'all',requestId:randomUUID(),image:'/mall/images/prod-2-headphone.jpg'}
 await merchant('console/create',{...ordinary,policy:'RETARGET'},403)
 await merchant('console/create',{...ordinary,landing:origin+'/products/other'},403)
 const ordinaryAd=await merchant('console/create',ordinary)
 assert.equal(ordinaryAd.status,'PENDING')
 const disable=[{...entry,available:false}]
 await web(disable,(await web(disable)).stamp)
 assert.equal(sql('SELECT status FROM campaigns WHERE id='+Number(ordinaryAd.id)),'PAUSED')
 assert.equal((await merchant('console/dashboard')).commerceLaunch.offline[0].sku,entry.sku)
 await merchant('console/create',{...ordinary,requestId:randomUUID()},403)
 assert.equal(sql("SELECT COUNT(*) FROM partners WHERE site='"+site+"' AND (issued_at IS NOT NULL OR checked_at IS NOT NULL)"),'0')
 if(browser){
  const ui=await browser.newPage({viewport:{width:390,height:844}})
  try{
   ui.setDefaultTimeout(12000)
   const [name,value]=merchant.cookie().split('=')
   await ui.context().addCookies([{name,value,url:base+'/'}])
   await ui.goto(base+'/')
   await ui.locator('.shop-guide').getByRole('button',{name:'录入第一件商品'}).click()
   const catalog=ui.getByRole('region',{name:'商品目录'})
   await catalog.getByRole('button',{name:'表格导入'}).click()
   const file=rows=>({name:'shop.csv',mimeType:'text/csv',buffer:Buffer.from('\uFEFF商品编号,商品名称,类目,商品链接,状态\r\n'+rows)})
   const upload=rows=>catalog.getByLabel('选择商品表格').setInputFiles(file(rows))
   const line='UI-03,"户外,旅行帐篷",户外,/products/3,在售'
   await upload(line+'\r\n'+line)
   await catalog.getByText(/表格第 3 行/).waitFor()
   assert.equal(await catalog.getByRole('button',{name:/确认保存/}).count(),0)
   await catalog.getByRole('button',{name:'重选文件'}).click()
   await upload(line)
   await catalog.getByRole('button',{name:/确认保存/}).waitFor()
   assert(await ui.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1))
   await ui.screenshot({path:out+'/catalog-preview.png',fullPage:true})
   await catalog.getByRole('button',{name:/确认保存/}).click()
   await catalog.getByText('户外,旅行帐篷',{exact:true}).waitFor()
   await catalog.getByRole('button',{name:'创建广告'}).click()
   await ui.getByRole('dialog').getByText(/已登记落地页/).waitFor()
   assert(await ui.getByRole('dialog').getByLabel('匹配策略').isDisabled())
  }finally{await ui.close()}
 }
 const keys=await merchant('console/commerce-keys',{site})
 await merchant('console/commerce-keys',{site},409)
 const approved=(await admin('console/dashboard')).commerceIntakes.find(x=>x.id===r.id)
 const updateCert={id:approved.id,site,revision:approved.revision,approvedOrigin:origin,approvedPort:true}
 await merchant('console/commerce-cert',updateCert,403)
 await admin('console/commerce-cert',{...updateCert,...peer,fingerprintVerified:true},400)
 await admin('console/commerce-cert',{...updateCert,useDefault:true,approvedOrigin:'https://wrong.example.org'},400)
 const request=(path,data,code=200,sandbox=false)=>guest('v3/'+path,{environment:sandbox?'sandbox':'live',...data},code,{'X-Site':site,'X-Key':sandbox?keys.sandboxKey:keys.key})
 await request('check',{},[400,403])
 await request('check',{slot:'NEWS_FEED'},[400,403],true)
 const root=await download(base,'commerce',fs.mkdtempSync(path.resolve('.runtime','v4-shop-')))
 const cli=(arg,stage,code=0)=>{
   const r=spawnSync(process.execPath,['adpulse-shop.mjs',arg,'product.json'],{
     env:{...process.env,ECO_API:base+'/api',ECO_SITE:site,ECO_ENV:stage,ECO_KEY:stage==='live'?keys.key:keys.sandboxKey},
     cwd:root,timeout:15000,windowsHide:true,encoding:'utf8'})
   assert(![keys.key,keys.sandboxKey].some(k=>(r.stdout+r.stderr).includes(k)))
   assert.equal(r.status,code,r.stdout+r.stderr)
   return r.stdout
 }
 assert(cli('--check','sandbox').includes('检查通过'));assert(cli('--check','live').includes('检查通过'))
 const item={sku:'Audio-101',revision:1,title:'首投耳机',category:'audio',landing:origin+profile.sample,available:true}
 fs.writeFileSync(path.join(root,'product.json'),JSON.stringify(item))
 cli('--sync','sandbox',1)
 assert(cli('--sync','live').includes('同步成功'))
 const apiRow={...entry,sku:item.sku}
 assert((await web([apiRow])).errors[0].reason.includes('接口同步'))
 const traces=await merchant('console/connect-status?site='+site)
 assert(traces.logs.some(r=>r.operation==='products'&&r.statusCode===200))
 await request('products',{...item,sku:'Secret_'+tag,buyerPhone:'not-provided'},400)
 await request('products',{...item,revision:'1'},400)
 const badReceipt=await merchant('console/connect-status?site='+site)
 assert.equal(badReceipt.logs[0].fieldName,'revision')
 assert.equal(badReceipt.logs[1].ruleCode,'D01')
 assert(!JSON.stringify(badReceipt).includes('buyerPhone')&&!JSON.stringify(badReceipt).includes('Secret_'+tag))
 assert(!JSON.stringify(traces).includes(keys.key))
 await merchant('console/connect-status?site=mall',undefined,403)

 const dashboard=await merchant('console/dashboard'),launch=dashboard.commerceLaunch
 assert(launch.ownerAccess&&launch.checkedAt&&launch.sandboxAt);assert(!launch.interest&&!launch.conversions)
 assert(!JSON.stringify(launch).includes(keys.key))
 const product=launch.items.find(x=>x.sku===item.sku)
 assert(product)
 const draft={productId:product.id,title:item.title,category:item.category,landing:item.landing,policy:'BROAD',mode:'CPC',price:.5,budget:50,daily:5,media:'all',requestId:randomUUID(),image:'/mall/images/prod-2-headphone.jpg'}
 const updatePolicy=async(changes)=>{const item=(await admin('console/dashboard')).sitePolicies.find(row=>row.site===site);assert(item);return admin('console/site-policy',{site,channel:'DUAL',revision:item.revision,...changes})}
 await updatePolicy({advertising:false})
 await merchant('console/create',draft,403)
 await request('campaigns',{...draft,sku:item.sku,productId:undefined},403)
 await updatePolicy({advertising:true})
 await merchant('console/create',{...draft,productId:1},400)
 const pending=await merchant('console/create',draft)
 assert.equal(pending.status,'PENDING')
 await merchant('console/fund',{amount:100})
 const legacy='l'+tag,legacyOrigin='https://'+legacy+'.example.org'
 const kept=await admin('console/partner',{site:legacy,kind:'ADVERTISER',origin:legacyOrigin,name:'存量合作方'})
 await admin('console/credit',{site:legacy,amount:8})
 const media='p'+tag,slot=media.toUpperCase()+'_FEED'
 const publisher=await admin('console/partner',{site:media,kind:'PUBLISHER',name:'回执复核媒体',origin:'https://'+media+'.example.org'})
 const publisherBefore=sql("SELECT balance FROM members WHERE site='"+media+"'")
 const before=sql("SELECT balance FROM members WHERE site='"+legacy+"'")
 const claim=await intake({...profile,site:legacy,origin:legacyOrigin,username:'old_'+tag,isClaim:true,action:'submit',affiliate:true,publisher:media})
 assert(!claim.affiliatePublisher)
 syntheticProof(claim)
 await review(claim,{},400)
 const affiliate={authorized:true,authorityRef:'QA-'+tag,affiliate:true,publisher:media,confirmedAdvertiser:legacy,affiliationVerified:true,affiliationTicket:'LINK-'+tag}
 await review(claim,{...affiliate,confirmedAdvertiser:site},400)
 await review(claim,{...affiliate,affiliationVerified:false},400)
 await review(claim,{...affiliate,publisher:site},400)
 await review(claim,affiliate)
 const manager=client()
 await manager('login',{username:'old_'+tag,password})
 const owned=await manager('console/dashboard')
 assert.equal(owned.linkedSite,'')
 assert.deepEqual(owned.commerceAffiliations,[{advertiser:legacy,publisher:media}])
 assert((await admin('console/dashboard')).commerceAffiliations.some(a=>a.advertiser===legacy&&a.publisher===media&&a.ticket===affiliate.affiliationTicket))
 assert.deepEqual((await merchant('console/dashboard')).commerceAffiliations,[])
 await manager('console/dashboard',undefined,403,{'X-Workspace':media})
 await manager('console/rotate',{site:media},403)
 assert.equal(String(sql("SELECT COUNT(*) FROM business_links WHERE publisher='"+media+"'")),'0')
 assert.equal(sql("SELECT balance FROM members WHERE site='"+media+"'"),publisherBefore)
 assert.equal(sql("SELECT balance FROM members WHERE site='"+legacy+"'"),before)
 await guest('v3/check',{environment:'sandbox'},200,{'X-Site':legacy,'X-Key':kept.sandboxKey})
 await guest('v3/check',{environment:'live'},200,{'X-Site':legacy,'X-Key':kept.key})
 // Exercise real V3 request caching against a unique QA media slot. Only the
 // synthetic fixture is approved here; no outbound probe or live click is sent.
 const mediaHeaders={'X-Site':media,'X-Key':publisher.key}
 await guest('v3/check',{environment:'live',slot},200,mediaHeaders)
 const retryAd=(requestId,code=200)=>guest('v3/ad-requests',{environment:'live',slot,requestId,context:{category:'audio'}},code,mediaHeaders)
 const access=enabled=>admin('console/commerce-access',{site,enabled})
 const fixture=Number(pending.id)
 assert(Number.isSafeInteger(fixture))
 try{
  sql("UPDATE campaigns SET media='"+media+"',status='APPROVED' WHERE id="+fixture+" AND advertiser='"+site+"'")
  await access(true)
  const externalId=randomUUID(),first=await retryAd(externalId)
  assert.equal(new URL(first.clickUrl).origin,origin)
  assert(new URL(first.clickUrl).searchParams.has('ad_click_id'))
  assert.equal((await retryAd(externalId)).requestId,first.requestId)
  await access(false)
  await retryAd(externalId,204)
  await access(true)
  await retryAd(externalId,204)
  const newAd=await retryAd(randomUUID())
  assert(new URL(newAd.clickUrl).searchParams.has('ad_click_id'))
  assert.notEqual(newAd.requestId,first.requestId)
  await access(false)
  // Model the bundled shop's product_path and NULL epoch on our disposable
  // advertiser. Never touch the real mall's policy or its consent history.
  sql("UPDATE members SET product_path='/mall/#/product/' WHERE site='"+site+"'")
  const localId=randomUUID(),builtIn=await retryAd(localId)
  assert(builtIn.clickUrl.includes('/mall/#/product/'))
  assert(builtIn.clickUrl.includes('?ad_click_id='))
  assert.equal((await retryAd(localId)).requestId,builtIn.requestId)
  await updatePolicy({attribution:false})
  await retryAd(localId,204)
  assert(!(await retryAd(randomUUID())).clickUrl.includes('ad_click_id='))
 }finally{
  sql("UPDATE campaigns SET status='PENDING',media='all' WHERE id="+fixture+" AND advertiser='"+site+"'; UPDATE members SET product_path=NULL WHERE site='"+site+"'")
  await access(false)
  await updatePolicy({attribution:true})
 }
 if(browser){
  const reviewPage=await browser.newPage({viewport:{width:1440,height:920}})
  try{
   const [name,value]=admin.cookie().split('=')
   await reviewPage.context().addCookies([{name,value,url:base+'/'}])
   reviewPage.setDefaultTimeout(20000)
   await reviewPage.goto(base+'/')
   await reviewPage.locator('nav button').filter({hasText:'站点管理'}).first().click()
   await reviewPage.locator('.rq').filter({hasText:origin}).first().getByRole('button',{name:'详情'}).click()
   const tls=reviewPage.locator('.check-shop .tls')
   await tls.locator('summary').click()
   const pick=tls.locator('input[type=file]')
   await pick.setInputFiles({name:'test.pem',mimeType:'text/plain',buffer:Buffer.from('-----BEGIN PRIVATE KEY-----\\nexample')})
   await tls.getByRole('alert').waitFor()
   await pick.setInputFiles({name:'public.cer',mimeType:'application/pkix-cert',buffer:ca.raw})
   await tls.getByText('SHA-256',{exact:false}).filter({hasText:ca.fingerprint256}).first().waitFor()
   assert(!await tls.getByRole('button',{name:'验证成功后更新'}).isEnabled())
   await reviewPage.getByRole('dialog').getByRole('button',{name:'关闭',exact:true}).click()
   await reviewPage.getByRole('button',{name:'签发草稿验证码',exact:true}).click()
   const form=reviewPage.locator('form.invite')
   await form.waitFor()
   const issue=form.getByRole('button',{name:'签发一次性验证码'})
   assert(await issue.isDisabled(),'必须先确认联系方式')
   await reviewPage.setViewportSize({width:390,height:844})
   await reviewPage.waitForTimeout(250)
   assert(await reviewPage.getByRole('dialog').evaluate(d=>d.scrollWidth<=d.clientWidth+1),'验证码对话框溢出')
   if(out)await reviewPage.screenshot({path:out+'/v4-shop-invite.png'})
   await form.getByLabel('负责人账号').fill('ui_'+tag)
   await form.getByLabel('负责人及业务联系方式').fill('QA / contact@example.org')
   await form.getByLabel('核验工单号').fill('UI-'+tag)
   await form.getByRole('checkbox').check()
   await issue.click()
   const code=await reviewPage.locator('.invite input[readonly]').inputValue()
   assert.match(code,/^[a-f0-9]{16}$/)
   assert(!JSON.stringify(await admin('console/dashboard')).includes(code))
  }finally{await reviewPage.close()}
  const page=await browser.newPage({viewport:{width:390,height:844}})
  try{
   page.setDefaultTimeout(20000)
   await page.goto(base+'/')
   await page.getByRole('button',{name:/电商平台入驻/}).click()
   const modal=page.getByRole('dialog')
   await modal.getByLabel('商城地址').fill('shop.example.org:8448')
   await modal.getByLabel('商城地址').blur()
   assert.equal(await modal.getByLabel('商城地址').inputValue(),'https://shop.example.org:8448')
   assert.match(await modal.getByLabel('站点代号').inputValue(),/^sshop[a-z0-9]{3}$/)
   await modal.getByLabel('商城地址').fill('');await modal.getByLabel('站点代号').fill('')
   await modal.getByText('认领已登记商城',{exact:true}).click()
   await modal.getByText(/仅适用于未绑定负责人的商城/).waitFor()
   assert(await modal.evaluate(el=>el.scrollWidth<=el.clientWidth+2))
   if(out){fs.mkdirSync(out,{recursive:true});await page.screenshot({path:out+'/v4-shop-mobile.png'})}
   const cookie=merchant.cookie().split('=')
   await page.context().addCookies([{name:cookie[0],value:cookie[1],url:base+'/'}])
   await page.setViewportSize({width:1440,height:920})
   await page.reload()
   await page.locator('aside').getByRole('button',{name:'商城接入'}).click()
   const apiGuide=page.locator('details.api-guide')
   if(!await apiGuide.evaluate(el=>el.open))await apiGuide.locator(':scope > summary').click()
   const [download]=await Promise.all([page.waitForEvent('download'),apiGuide.getByRole('button',{name:/下载本站配置/}).click()])
   const text=fs.readFileSync(await download.path(),'utf8')
   assert(text.includes('ECO_SITE='+site)&&text.includes('ECO_ENV=sandbox')&&/^ECO_KEY=$/m.test(text)&&!text.includes(keys.key)&&!text.includes(keys.sandboxKey))
   await page.getByRole('button',{name:/同步商品/}).click()
   await page.getByText('Node.js · 后端调用').waitFor()
   if(out)await page.screenshot({path:out+'/v4-shop-launch.png'})
   await page.getByRole('button',{name:/新建计划/}).first().click()
   await page.getByRole('dialog').getByText(/已登记落地页/).waitFor()
   await page.getByText('广告 · '+profile.name,{exact:true}).waitFor()
   await page.locator('.dialog input[type=file]').setInputFiles('mall/frontend/dist/images/prod-2-headphone.jpg')
   await page.locator('.preview img').waitFor()
   if(out)await page.screenshot({path:out+'/v4-shop-preview.png'})
  }finally{await page.close()}
 }
 return 'T02/T03 · 草稿验码、入驻、同机构双身份隔离、认领、首投送审与追踪链接撤回重试通过。隔离库模拟外网验权、计划批准及内置商城路径。'
}
