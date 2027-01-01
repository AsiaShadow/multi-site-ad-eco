import assert from 'node:assert/strict'
import fs from 'node:fs'
import {randomBytes,randomUUID} from 'node:crypto'
import {qaClient} from './v4-connect.mjs'

export async function evidenceAcceptance({base,password,browser,sql,out,keys}){
 assert.equal(base,'http://localhost:18281/ads')
 assert.equal(sql('SELECT DATABASE()'),'eco_qa_ads')
 const stamp=randomBytes(4).toString('hex'),site='z'+stamp,slot=site.toUpperCase()+'_FEED'
 const client=()=>qaClient(base)
 const admin=client(),otherAdmin=client(),owner=client(),buyer=client(),guest=client(),merchant=client()
 const login=(c,username)=>c('login',{username,password})
 await login(admin,'admin');await login(otherAdmin,'admin')
 const profile={name:'对账验证媒体',site,username:'ap_'+stamp,password,mediaType:'博客',creativeFormat:'STANDARD',origin:'https://'+site+'.example.org',note:'测试页面'}
 const apply=await guest('console/onboard',profile)
 await admin('console/site-review',{id:apply.id,status:'APPROVED',verified:true})
 await login(owner,profile.username)
 const {key}=await owner('console/rotate',{site})
 const media=(path,m)=>guest('v3/'+path,{environment:'live',slot,...m},200,{'X-Site':site,'X-Key':key})
 const mall=(path,m,status)=>guest('hub/'+path,m,status,{'X-Site':'mall','X-Key':keys.mall.key})
 await media('check',{})
 await login(buyer,'advertiser')
 const campaign={requestId:randomUUID(),title:'独立对账测试',policy:'BROAD',mode:'CPC',media:site,productId:2,category:'audio',image:'/mall/images/prod-2-headphone.jpg',price:.32,budget:120,daily:12}
 const ad=await buyer('console/create',campaign)
 await admin('console/review',{id:ad.id,status:'APPROVED'})
 // Controlled stop flag on the disposable publisher only. The delivery/arrival permissions use real endpoints.
 sql("INSERT INTO integrity_limits(site,capability,strikes,stopped) VALUES('"+site+"','BILLING',3,NOW(3))")
 const held=async(minutes=8)=>{
  const creative=await media('ad-requests',{requestId:randomUUID(),context:{category:'audio'}})
  const id=creative.requestId
  assert(Number.isSafeInteger(id)&&creative.creative.title===campaign.title)
  const event=type=>media('ad-events',{type,eventId:randomUUID(),eventToken:creative.eventToken})
  await event('DISPLAY');assert.equal((await event('CLICK')).held,true)
  const ref=randomBytes(32).toString('hex')
  const auth=await mall('privacy',{action:'measure',ref})
  const clickRef=creative.clickUrl.split('ad_click_id=')[1].split('&')[0]
  const body={clickRef,productId:2,sourceSite:site,measurementReceipt:auth.measurementReceipt}
  sql('UPDATE requests SET created=NOW(3)-INTERVAL '+minutes+' MINUTE WHERE id='+id+'; UPDATE events SET created=NOW(3)-INTERVAL '+(minutes-1)+' MINUTE WHERE request_id='+id)
  return {id,body,ref}
 }
 const arrive=(a,status)=>mall('attributions',a.body,status)
 const traffic=(who,id,phase,revision,reason='复核要点已核实',code)=>who('console/traffic',{id,phase,revision,reason},code)
 const count=id=>Number(sql('SELECT COUNT(*) FROM ledger WHERE request_id='+id))
 const row=async(who,id)=>(await who('console/dashboard')).cases.find(x=>x.request_id===id)
 const a=await held(),id=a.id
 const claims=await Promise.all([arrive(a),arrive(a)])
 assert(claims.every(x=>x.pending&&!x.valid));assert.equal(count(id),0)
 assert.equal(sql('SELECT COUNT(*) FROM arrival_holds WHERE request_id='+id),'1')
 assert.equal(sql('SELECT COUNT(*) FROM verified_visits WHERE request_id='+id),'0')
 await traffic(owner,id,'RELEASED',1,'发布商不得放行',403)
 await traffic(owner,id,'APPEALED',1,'外部链接 https://example.org',400)
 await traffic(owner,id,'APPEALED',1,'活动文案仅本方查看')
 await traffic(admin,id,'MORE',1,'版本过期',409)
 await traffic(admin,id,'MORE',2,'请补充对应时间段的活动安排')
 assert((await row(owner,id)).unread)
 await traffic(buyer,id,'APPEALED',3,'推广安排仅本方查看')
 const seller=await row(buyer,id),publisher=await row(owner,id)
 assert(!JSON.stringify(seller).includes('活动文案')&&!JSON.stringify(publisher).includes('推广安排'))
 assert(!Object.hasOwn(publisher,'arrivalState')&&!Object.hasOwn(publisher,'advertiser'))
 assert.equal(seller.revision,4);assert.equal(seller.arrivalState,'WAITING')
 // Move the QA fixture clock by 12 minutes for every relevant row. The original interval stays at eight minutes.
 sql('UPDATE requests SET created=created-INTERVAL 12 MINUTE WHERE id='+id+'; UPDATE events SET created=created-INTERVAL 12 MINUTE WHERE request_id='+id+
   '; UPDATE arrival_holds SET received=received-INTERVAL 12 MINUTE WHERE request_id='+id+
   '; UPDATE effect_permissions p JOIN effect_requests e ON p.id=e.permission_id SET p.since=p.since-INTERVAL 12 MINUTE WHERE e.request_id='+id)
 const early=sql('SELECT received FROM arrival_holds WHERE request_id='+id)
 assert.equal(sql('SELECT TIMESTAMPDIFF(MINUTE,r.created,h.received) FROM requests r JOIN arrival_holds h ON h.request_id=r.id WHERE r.id='+id),'8')
 const results=await Promise.all([admin,otherAdmin].map(who=>traffic(who,id,'RELEASED',4,'放行并按原始收件时间核对',[200,400,409])))
 assert.equal(results.filter(r=>r.ok).length,1)
 assert.equal(count(id),1)
 assert.equal(sql('SELECT arrived FROM verified_visits WHERE request_id='+id),early)
 assert((await row(owner,id)).unread)
 await traffic(owner,id,'SEEN',5)
 assert(!(await row(owner,id)).unread)
 assert((await row(buyer,id)).unread)
 const expired=await held(17)
 assert.equal((await arrive(expired)).valid,false)
 assert.equal((await traffic(admin,expired.id,'RELEASED',1)).arrival,'NONE')
 const revoked=await held()
 assert((await arrive(revoked)).pending)
 await mall('privacy',{ref:revoked.ref,action:'unmeasure'})
 await mall('privacy',{ref:revoked.ref,action:'measure'})
 assert.equal((await traffic(admin,revoked.id,'RELEASED',1)).arrival,'DROPPED')
 const invalid=await held();assert((await arrive(invalid)).pending)
 assert.equal((await traffic(admin,invalid.id,'INVALID',1)).arrival,'DROPPED')
 assert.equal(count(invalid.id),0)
 assert.equal(sql('SELECT COUNT(*) FROM verified_visits WHERE request_id IN ('+[invalid.id,revoked.id,expired.id].join(',')+')'),'0')
 const short=await held()
 sql('UPDATE campaigns SET budget=spent WHERE id='+ad.id)
 await traffic(admin,short.id,'RELEASED',1,'预算不足不得入账',400)
 assert.equal(count(short.id),0);assert.equal((await row(admin,short.id)).phase,'HELD')
 sql('UPDATE campaigns SET budget=120000000 WHERE id='+ad.id)
 const report='console/reconcile?days=7&request='+id
 const x=(await admin(report)).rows[0],income=(await owner(report)).rows[0],spend=(await buyer(report)).rows[0]
 assert.equal(+x.amount,+x.income+ +x.fee);assert.equal(+x.mismatch,0)
 assert.equal(income.income,x.income);assert(!('amount' in income)&&!('arrived' in income)&&!('fee' in income))
 assert.equal(spend.amount,x.amount);assert(!('income' in spend)&&!('fee' in spend)&&spend.arrived)
 await owner('console/reconcile?days=1&mode=reports',undefined,403)
 await guest(report,undefined,401)
 const user='shop_'+stamp
 await merchant('console/merchant',{username:user,password,name:'独立卖家',contact:'shop@example.org',kind:'PERSONAL'})
 await login(merchant,user)
 assert.equal((await merchant(report)).rows.length,0)
 await traffic(merchant,id,'SEEN',5,'',403)
 const image='data:image/jpeg;base64,'+fs.readFileSync('mall/frontend/dist/images/prod-2-headphone.jpg').toString('base64')
 const link=await merchant('console/create',{...campaign,requestId:randomUUID(),image,store:'独立卖家',declaration:true,landing:'https://item.taobao.com/item.htm?id=789012345'})
 await admin('console/review',{id:link.id,status:'APPROVED'})
 const state=async()=> (await merchant('console/reconcile?days=1&mode=reports&plan='+link.id)).rows[0]
 const access=(who,operation)=>who('console/report-access',{operation,id:link.id,referenceNo:stamp,verified:true})
 assert.equal((await state()).reportState,'NO_ACCESS')
 await access(merchant,'request')
 const approval=await access(admin,'approve')
 assert.equal((await state()).reportState,'MISSING')
 await guest('v3/provider-report',{campaign:link.id,date:sql('SELECT CURDATE()'),referenceNo:stamp,orders:0},200,{'X-Report-Key':approval.secret})
 const zero=await state()
 assert.equal(zero.reportState,'ZERO');assert.equal(+zero.ordersCount,0)
 if(browser){
  const p=await browser.newPage({viewport:{width:1440,height:970},acceptDownloads:true})
  p.setDefaultTimeout(14000)
  try{
   await p.goto(base+'/')
   await p.locator('input[autocomplete=username]').fill(user)
   await p.locator('input[autocomplete=current-password]').fill(password)
   await p.locator('.sign button.primary').click()
   await p.locator('nav button').filter({hasText:'结算明细'}).click()
   await p.locator('.reconcile .heading').click()
   await p.getByRole('button',{name:'外部按日汇总'}).click()
   await p.locator('.reconcile .entry').getByText('明确零成交').first().waitFor()
   const [download]=await Promise.all([p.waitForEvent('download'),p.locator('.reconcile .export').click()])
   const csv=fs.readFileSync(await download.path(),'utf8')
   assert(csv.includes('明确零成交')&&csv.includes('"0"')&&!csv.includes(approval.secret))
   await p.screenshot({path:out+'/reconcile.png',fullPage:true})
   await p.setViewportSize({width:390,height:844});await p.waitForTimeout(250)
   assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1))
   await p.screenshot({path:out+'/reconcile-mobile.png',fullPage:true})
  }finally{await p.close()}
 }
 await access(merchant,'revoke')
 assert.equal((await state()).reportState,'NO_ACCESS')
 await admin('console/review',{id:ad.id,status:'PAUSED',reason:'验收归档'})
 return 'T09/T10 · 8 分钟收件、20 分钟并发放行一次；过期、撤回重授、失效与预算不足不误记。按角色核对模拟账单、站内通知、未授权、缺报、零成交及 CSV。'
}
