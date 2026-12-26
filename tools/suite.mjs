import fs from 'node:fs'
import path from 'node:path'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {randomUUID} from 'node:crypto'
import {setTimeout as sleep} from 'node:timers/promises'
import {start,main,sandbox,sites,endpoints,edgePath,openPort} from './infra.mjs'
const exec=promisify(execFile)
const expect=(ok,detail)=>{if(!ok)throw Error(detail)}
const eq=(actual,wanted)=>expect(actual===wanted,'期望 '+wanted+'，实际 '+String(actual).slice(0,180))
const safe=s=>String(s).replace(/[A-Fa-f0-9]{40,}/g,'[已隐藏]').replace(/(code|state|token)=[^&\s]+/gi,'$1=…').replace(/\x1B\[[0-9;]*m/g,'').slice(0,900)
const names=Object.keys(sites)
const slot={news:'NEWS_FEED',reels:'REELS_CARD'}
const local=(s,which=main)=>which+'/'+s+'/'
const dbExe=path.join(process.env.ECO_MYSQL||'C:/Program Files/MySQL/MySQL Server 9.6','bin/mysql.exe')
async function query(s,sql,qa=false){
 const file=JSON.parse(fs.readFileSync(qa?'.runtime/qa-keys.json':'.runtime/private.json'))
 const user=(qa?'eco_qa_':'eco_')+s
 const r=await exec(dbExe,['--no-defaults','--protocol=TCP','-h127.0.0.1','-P18336','-u'+user,'--default-character-set=utf8mb4','-BN',user,'-e',sql],{env:{...process.env,MYSQL_PWD:(qa?file:file.sites)[s].password},windowsHide:true,timeout:15000})
 return r.stdout.trim()
}
async function http(url,init={}){
 const r=await fetch(url,{signal:AbortSignal.timeout(10000),...init})
 expect(r.ok,'HTTP '+r.status+' '+url.split('?')[0])
 return r
}
function client(s){
 const cookies=new Map()
 async function request(route,body,code=200,method=body?'POST':'GET'){
  const headers={cookie:[...cookies].map(e=>e.join('=')).join('; ')}
  if(body)headers['Content-Type']='application/json'
  const r=await fetch(local(s,sandbox)+'api/'+route,{method,body:body?JSON.stringify(body):undefined,headers,signal:AbortSignal.timeout(15000),redirect:'manual'})
  for(const line of r.headers.getSetCookie()){
   const [k,v]=line.split(';')[0].split('=')
   if(v)cookies.set(k,v);else cookies.delete(k)
  }
  const text=await r.text()
  if(r.status!==code)throw Error(s+'/api/'+route.split('?')[0]+' 期望 HTTP '+code+'，实际 '+r.status+' '+text.slice(0,150))
  return code===302?new URL(r.headers.get('location'),sandbox):text?JSON.parse(text):null
 }
 return {s,request,cookies,login:(username,auto=false)=>request('login',{username,password:'Demo@2026',auto,remember:true}),
  register:()=>request('register',{username:'t'+randomUUID().slice(0,10).replace('-',''),password:randomUUID()})}
}
export async function suite(report,dir,write){
 let group='运行环境';report.phase=group
 const setGroup=label=>{group=label;report.phase=group;write()}
 async function check(title,fn,opts={}){
   const item={group,title,status:'running'}
   report.tests.push(item);write()
   const t=Date.now()
   try{
     const result=await fn(item)
     item.status='pass'
     if(typeof result==='string')item.detail=result
     return result??true
   }catch(e){
     item.status='fail';item.detail=safe(e.message)
     if(opts.page&&!opts.page.isClosed()){
       item.shot='error-'+report.tests.length+'.jpg'
       try{await opts.page.screenshot({path:path.join(dir,item.shot),timeout:4000,quality:80})}catch{delete item.shot}
     }
   }finally{item.ms=Date.now()-t;write()}
 }
 function skip(title,detail){report.tests.push({group,title,detail,status:'skip'});write()}
 const running=await check('本地项目启动与服务就绪',async()=>{await start();return '已连接四站，本次检查不修改演示账本'})
 await check('Node.js 运行环境',()=>{expect(Number(process.versions.node.split('.')[0])>=20,'请安装 Node 20 或更新版本');return process.version})
 await check('JDK 编译器',async()=>{const r=await exec('javac',['-version'],{windowsHide:true});expect(Number(r.stdout.match(/\d+/)?.[0])>=21,'需要 JDK 21 或更高');return r.stdout.trim()})
 await check('Tomcat 连接',async()=>{expect(await openPort(18280),'未连接本机 18280 端口');return 'localhost:18280'})
 await check('MySQL 项目实例',async()=>{const row=await query('ads','SELECT VERSION(),@@port');expect(row.endsWith('18336'),'端口不匹配');return row})
 await check('浏览器自动化环境',async()=>{expect(edgePath(),'未找到 Edge 或 Chrome');await import('playwright-core');return '浏览器与 Playwright 已就绪'})
 setGroup('四站服务')
 for(const s of names){
    const row=report.services[s]={name:sites[s],url:local(s),status:'running'}
    const t=Date.now()
    const ok=await check(sites[s]+' · 首页及入口脚本',async()=>{
      const html=await (await http(local(s))).text()
      const script=html.match(/src="(\/[^"]+\.js)"/g)?.find(x=>x.includes('/assets/'))?.split('"')[1]
      expect(script,'没有找到页面入口脚本')
      const js=await http(main+script);expect(js.headers.get('content-type')?.includes('javascript'),'入口脚本格式错误');await js.arrayBuffer()
      return script
    })
    const api=await check(sites[s]+' · 业务接口',async()=>{
      const j=await (await http(local(s)+'api/'+endpoints[s])).json()
      if(s==='ads'){eq(j.id,0);return '匿名访问正常'}
      const rows=(j.data||j).items
      expect(rows?.length>0,'没有返回演示数据')
      return '首批返回 '+rows.length+' 条记录'
    })
    row.ms=Date.now()-t;row.status=ok&&api?'pass':'fail'
    await check(sites[s]+' · 独立数据库',async()=>{const v=await query(s,'SELECT DATABASE(), COUNT(*) FROM users');eq(v.split('\t')[0],'eco_'+s);return v})
    await check(sites[s]+' · WAR 文件',()=>{const size=fs.statSync(s+'/target/'+s+'.war').size;expect(size>1024,'文件过小');return (size/1048576).toFixed(1)+' MB'})
 }
 if(report.mode==='quick')return
 setGroup('数据与素材')
 for(const [i,s] of names.entries()){
   const other=names[(i+1)%4]
   await check(sites[s]+' · 禁止跨库读取',async()=>{
     try{await query(s,'SELECT id FROM eco_'+other+'.users LIMIT 0')}
     catch(e){if(/1142|1044/.test(e.message))return '数据库拒绝访问 '+sites[other];throw e}
     throw Error('检测到跨库读取权限')
   })
 }
 for(const [s,sql] of Object.entries({mall:'SELECT DISTINCT cover_image FROM products',news:'SELECT DISTINCT cover_image FROM news_articles',reels:'SELECT DISTINCT poster_url FROM short_videos',ads:"SELECT DISTINCT image FROM campaigns WHERE image LIKE '/mall/%' AND status='APPROVED'"})){
   await check(sites[s]+' · 全部在用本地封面',async()=>{
     const urls=(await query(s,sql)).split(/\r?\n/).filter(v=>/^\/(mall|reels|news)\//.test(v))
     expect(urls.length>0,'没有找到素材路径')
     for(const u of urls){
       const r=await http(main+u);expect(r.headers.get('content-type')?.startsWith('image/')&&(await r.arrayBuffer()).byteLength>512,'图片无效 '+u)
     }
     return urls.length+' 张不同封面均可读取'
   })
 }
 for(let i=1;i<=12;i++){
   const animal=['sports','audio','camera','outdoor'][(i-1)%4]
   const file='reel-'+String(i).padStart(2,'0')+'-'+animal+'.mp4'
   await check('竖屏视频 '+i+' · 分段加载',async()=>{
    const r=await http(main+'/reels/media/'+file,{headers:{Range:'bytes=0-255'}})
    eq(r.status,206);expect(Buffer.from(await r.arrayBuffer()).includes('ftyp'),'媒体文件头异常')
    return file+' · '+r.headers.get('content-range')
   })
 }
 setGroup('隔离测试环境')
 const ok=await check('独立测试实例与数据库',async()=>{
   expect(running,'演示实例未就绪')
   await start(true)
   for(const s of names){
     eq(await query(s,'SELECT DATABASE()',true),'eco_qa_'+s)
     const text=fs.readFileSync('.runtime/qa-tomcat/webapps/'+s+'/WEB-INF/runtime.properties','utf8')
     expect(text.includes('/eco_qa_'+s+'?')&&text.includes('origin='+sandbox),'测试实例配置不匹配，已停止写入')
   }
   return '端口 18281 · 独立的 4 个 eco_qa 库'
 })
 if(!ok){skip('写入测试与页面检查','隔离检查未通过，已阻止业务写入');return}
 setGroup('登录与权限')
 for(const s of names){
  const c=client(s)
  await check(sites[s]+' · 错误密码拒绝登录',async()=>{await c.request('login',{username:'user',password:'invalid'},401)})
  await check(sites[s]+' · Session 过期后自动登录',async()=>{
    eq((await c.login('user',true)).username,'user')
    const original=c.cookies.get('device_'+s);expect(original,'未收到设备凭证')
    c.cookies.delete('JSESSIONID')
    eq((await c.request('me')).username,'user')
    expect(original!==c.cookies.get('device_'+s),'凭证未轮换')
  })
  await check(sites[s]+' · 退出后原凭证失效',async()=>{
    const old=c.cookies.get('device_'+s);expect(old,'缺少登录凭证')
    await c.request('logout',{});c.cookies.set('device_'+s,old)
    eq((await c.request('me')).id,0)
  })
  await check(sites[s]+' · 记住我须手动确认',async()=>{
    await c.login('user');c.cookies.delete('JSESSIONID')
    const me=await c.request('me');eq(me.id,0);eq(me.remembered,'user')
    eq((await c.request('resume',{})).username,'user')
    await c.request('logout',{})
  })
 }
 const admin=client('ads'),publisher=client('ads'),merchant=client('mall'),buyer=client('ads')
 const dashboard=(c=admin,params='')=>c.request('console/dashboard?days=7'+params)
 await check('管理工作台身份',async()=>eq((await admin.login('admin')).role,'ADMIN'))
 await check('广告投放商身份',async()=>eq((await buyer.login('advertiser')).role,'ADVERTISER'))
 await check('媒体主身份',async()=>eq((await publisher.login('news')).role,'PUBLISHER'))
 await check('媒体主不可审核广告',async()=>{await publisher.request('console/review',{id:1,status:'APPROVED'},403)})
 await check('投放商不可冻结媒体',async()=>{await buyer.request('console/member',{site:'news',status:'FROZEN'},403)})
 await check('非站点请求无法直接调用投放接口',async()=>{await publisher.request('hub/ad-requests',{slot:'NEWS_FEED'},403)})
 await check('媒体主不可查看其他站账单',async()=>{const d=await dashboard(publisher,'&site=reels');expect(d.slots.length&&d.slots.every(x=>x.site==='news')&&d.ledger.every(x=>x.site==='news'&&!('amount' in x)),'返回范围异常')})
 setGroup('商城与内容')
 const shopper=client('mall'),reader=client('news'),fan=client('reels'),identity=client('ads')
 for(const c of [shopper,reader,fan,identity])await check(sites[c.s]+' · 注册专用测试账号',async()=>expect((await c.register()).id>0,'未生成用户编号'))
 await check('商品详情与价格',async()=>{const p=(await shopper.request('local/products/2')).data;eq(p.category,'audio');expect(p.price>0,'价格异常');return p.title})
 await check('顾客不可读取商家投放计划',async()=>{await shopper.request('campaigns',undefined,403)})
 await check('收藏商品后可在收藏夹找到',async()=>{await shopper.request('local/favorites/1',{});expect((await shopper.request('local/favorites')).data.items.some(x=>x.id===1),'收藏夹未更新')})
 await check('商品加入购物车',async()=>{const c=await shopper.request('local/cart',{productId:1,specLabel:'标准款',quantity:2});eq(c.data.totalCount,2)})
 await check('购物车数量与总价联动',async()=>{const cart=(await shopper.request('local/cart')).data;const x=cart.items[0];const r=await shopper.request('local/cart/'+x.id,{quantity:3},200,'PUT');eq(r.data.totalCents,x.priceCents*3)})
 await check('清空测试购物车',async()=>{await shopper.request('local/cart/clear',undefined,200,'DELETE');eq((await shopper.request('local/cart')).data.totalCount,0)})
 await check('文章详情加载',async()=>expect((await reader.request('local/articles/1')).content.length>10,'未返回正文'))
 await check('读者点赞文章',async()=>eq((await reader.request('local/articles/1/like',{})).liked,true))
 await check('新闻收藏列表同步',async()=>{await reader.request('local/articles/1/bookmark',{});expect((await reader.request('local/bookmarks')).items.some(x=>x.id===1),'缺少收藏文章')})
 await check('视频收藏列表同步',async()=>{await fan.request('local/videos/1/bookmark',{});expect((await fan.request('local/collections')).items.some(x=>x.id===1),'缺少收藏视频')})
 await check('视频点赞',async()=>eq((await fan.request('local/videos/1/like',{})).liked,true))
 setGroup('授权与投放')
 async function connect(c){
   const dest=await c.request('link?back=%23%2F',undefined,302)
   const state=new URLSearchParams(dest.hash.split('?')[1]).get('state')
   const {url}=await identity.request('console/authorize',{site:c.s,state})
   const cb=url.split('/api/')[1]
   await c.request(cb,undefined,302)
   eq((await c.request('me')).linked,true)
   await c.request(cb,undefined,403)
   return '已关联，重复使用回调被拒绝'
 }
 const view={productId:2,category:'audio',type:'VIEW',eventId:randomUUID()}
 await check('未关联时不能提交个性化行为',async()=>{await shopper.request('behaviors',view,403)})
 for(const c of [shopper,reader,fan])await check(sites[c.s]+' · 独立授权与一次性回调',()=>connect(c))
 await check('重复浏览事件去重',async()=>{
    const person=(await identity.request('me')).id
    await shopper.request('behaviors',view);await shopper.request('behaviors',view)
    const p=(await dashboard()).profiles.find(x=>x.uid===person&&x.category==='audio')
    eq(p?.activity,1)
 })
 const ask=(c,code=200)=>c.request('ad-requests',{slot:slot[c.s]},code)
 const hit=(c,ad,type='CLICK',code=200)=>c.request('ad-events',{token:ad.token,type},code)
 let ad,video
 await check('新闻站匹配商城浏览的耳机',async()=>{ad=await ask(reader);eq(ad.category,'audio');eq(ad.matched,true);expect(ad.reason.includes('音频设备'),'缺少推荐依据');return ad.title})
 await check('两名顾客访问同一新闻位时各自命中不同兴趣',async()=>{
   const second=client('ads'),store=client('mall'),news=client('news')
   for(const c of [second,store,news])await c.register()
   for(const c of [store,news]){
     const url=await c.request('link',undefined,302)
     const state=new URLSearchParams(url.hash.split('?')[1]).get('state')
     const dest=await second.request('console/authorize',{site:c.s,state})
     await c.request(dest.url.split('/api/')[1],undefined,302)
   }
   await store.request('behaviors',{productId:1,category:'sports',type:'VIEW',eventId:randomUUID()})
   eq((await ask(news)).category,'sports')
   eq((await ask(reader)).category,'audio')
   await second.request('console/forget',{})
   return '同一广告位分别返回跑鞋和耳机'
 })
 await check('视频站匹配相同兴趣',async()=>{const other=await ask(fan);eq(other.category,'audio');return other.title})
 await check('非所属媒体的事件被拒绝',async()=>{await hit(fan,ad,'CLICK',403)})
 await check('并发回传同一点击 10 次只扣一次',async()=>{
   const items=await Promise.all(Array.from({length:10},()=>hit(reader,ad)))
   eq(items.filter(x=>x.charged).length,1);eq(items.filter(x=>x.duplicate).length,9)
 })
 await check('收藏相机后更新兴趣',async()=>{
   await shopper.request('behaviors',{productId:3,category:'camera',type:'FAVORITE',eventId:randomUUID()})
   const a=await ask(reader);eq(a.category,'camera');return a.title
 })
 await check('视频站切换至相机广告',async()=>{video=await ask(fan);eq(video.category,'camera')})
 await check('刚下发的广告不得立即计为有效曝光',async()=>{await hit(fan,video,'VIEWABLE',400)})
 await check('vCPM 达到可见时长才扣费',async()=>{
   await hit(fan,video,'DISPLAY');await sleep(1050);eq((await hit(fan,video,'VIEWABLE')).charged,true)
 })
 await check('重复曝光回传不重复扣费',async()=>eq((await hit(fan,video,'VIEWABLE')).duplicate,true))
 await check('vCPM 点击只统计不产生第二笔费用',async()=>eq((await hit(fan,video)).charged,false))
 await check('撤回商城授权立即停止上报',async()=>{await shopper.request('unlink',{});await shopper.request('behaviors',view,403)})
 await check('清空档案后移除全部关联',async()=>{await identity.request('console/forget',{});eq((await dashboard(identity)).links.length,0)})
 await check('中心撤回后两家媒体同步失效',async()=>{for(const c of [reader,fan])eq((await c.request('me')).linked,false)})
 await check('未授权用户收到的通投明确标记为未匹配',async()=>{const item=await ask(reader);eq(item.matched,false);expect(item.reason.includes('非个性化'),'通投标识缺失')})
 setGroup('审核与结算')
 const draft={productId:1,category:'sports',title:'测试计划 · 跑鞋',image:'/mall/images/prod-1-shoe.jpg',price:.5,mode:'CPC',budget:.5,daily:.5,requestId:randomUUID()}
 let campaign
 await check('商家身份验证',async()=>eq((await merchant.login('merchant')).role,'MERCHANT'))
 await check('日限额超过总预算时拒绝送审',async()=>{await merchant.request('campaigns',{...draft,daily:10},400)})
 await check('商城提交待审核广告',async()=>{campaign=await merchant.request('campaigns',draft);eq(campaign.status,'PENDING')})
 await check('重复提交复用同一计划编号',async()=>eq((await merchant.request('campaigns',draft)).id,campaign.id))
 const review=(status,reason='')=>admin.request('console/review',{status,reason,id:campaign.id})
 const getPlan=async()=>(await merchant.request('campaigns')).find(x=>x.id===campaign.id)
 await check('审核驳回理由同步给商家',async()=>{await review('REJECTED','请完善素材');eq((await getPlan()).reason,'请完善素材')})
 await check('修改素材后重新送审并批准',async()=>{
   campaign=await merchant.request('campaigns',{...draft,reelsImage:'/mall/images/prod-2-headphone.jpg',title:'测试计划 · 竞速跑鞋',requestId:randomUUID()})
   await review('APPROVED');eq((await getPlan()).status,'APPROVED')
 })
 const qaQuery=q=>query('ads',q,true)
 if(campaign?.id&&Number.isSafeInteger(campaign.id)){
   const id=campaign.id
   // This fixture runs solely on the dedicated QA database. Preserve other plans.
   const others=(await qaQuery("SELECT id FROM campaigns WHERE status='APPROVED' AND id<>"+id)).split(/\s+/).map(Number).filter(n=>n>0)
   try{
    if(others.length)await qaQuery("UPDATE campaigns SET status='PAUSED',reason='QA_ISOLATE' WHERE id IN ("+others.join(',')+")")
    await check('同一计划按新闻与视频返回独立素材',async()=>{
      const n=await ask(reader),r=await ask(fan)
      eq(n.image,draft.image);eq(r.image,'/mall/images/prod-2-headphone.jpg');eq(n.title,r.title)
    })
    await check('余额仅够一次时，两站同时回传 5 次独立点击',async()=>{
      const users=[fan,reader,fan,reader,fan]
      const results=await Promise.all(users.map(async c=>[c,await ask(c)]))
      const charges=await Promise.all(results.map(([c,a])=>hit(c,a)))
      eq(charges.filter(x=>x.charged).length,1)
      eq((await getPlan()).spent,.5)
      return '5 次不同请求，扣费 1 次，累计 0.50 元'
    })
    await check('计划耗尽后停止下发',async()=>{await ask(fan,204)})
    await check('无可投广告时新闻站返回空结果',async()=>{await ask(reader,204)})
    await check('结算流水与预算精确一致',async()=>{
      const d=await dashboard(admin,'&plan='+id)
      eq(d.ledger.length,1);const row=d.ledger[0];eq(row.amount,500000);eq(row.income,400000);eq(row.fee,100000)
    })
   }finally{
     if(others.length)await qaQuery("UPDATE campaigns SET status='APPROVED',reason='' WHERE reason='QA_ISOLATE' AND id IN ("+others.join(',')+")")
     await qaQuery("UPDATE campaigns SET status='PAUSED' WHERE id="+id+" AND status='APPROVED'")
   }
 }else skip('预算并发验证','创建测试计划失败')
 await check('所有测试流水的广告主消耗等于媒体与平台收入之和',async()=>{
   const rows=(await dashboard()).ledger;expect(rows.length>0,'尚无流水')
   for(const row of rows)eq(row.amount,row.income+row.fee)
   return rows.length+' 笔对账一致'
 })
 await check('媒体主只能看到本站收入',async()=>{const d=await dashboard(publisher);expect(d.ledger.length>0&&d.ledger.every(x=>x.site==='news'&&x.income!==undefined&&x.fee===undefined&&x.amount===undefined),'媒体账单字段范围异常')})
 await check('投放商看不到平台抽成',async()=>{const d=await dashboard(buyer);expect(d.ledger.length>0&&d.ledger.every(x=>x.fee===undefined&&x.income===undefined),'账单泄露分成明细')})
 await check('点击率与可见率只统计关联到展示的事件',async()=>{const d=await dashboard();expect(d.stats.some(x=>x.clicks>x.matchedClicks),'缺少独立点击样本');for(const x of d.stats)expect(x.matchedClicks<=x.displays&&x.matchedViews<=x.displays,'比率超出 100%')})
 setGroup('团队审批与权限')
 const staff=client('ads'),application={site:'news',note:'资讯站广告位运营'}
 const submit=()=>staff.request('console/apply',application)
 const decide=(id,status,reason='',code=200)=>admin.request('console/application',{id,status,reason},code)
 let submission
 await check('个人申请加入资讯团队',async()=>{
   await staff.register();submission=await submit()
   eq((await dashboard(staff)).application.status,'PENDING')
   expect((await dashboard()).applications.some(a=>a.id===submission.id),'管理员看不到申请')
 })
 await check('未审批账号不能进入业务工作台',async()=>{await staff.request('console/dashboard?workspace=team',undefined,403)})
 await check('阻止重复申请与自审',async()=>{
   await staff.request('console/apply',application,400)
   await staff.request('console/application',{id:submission.id,status:'APPROVED'},403)
 })
 await check('驳回须注明理由并允许重新申请',async()=>{
   await decide(submission.id,'REJECTED','',400)
   await decide(submission.id,'REJECTED','补充岗位')
   eq((await dashboard(staff)).application.reason,'补充岗位')
   const previous=submission.id
   submission=await submit()
   expect(submission.id!==previous,'重提不得覆盖历史申请')
   await decide(previous,'APPROVED','',400)
 })
 await check('审批后仅可管理所选媒体，个人身份保留',async()=>{
   await decide(submission.id,'APPROVED')
   const result=await dashboard(staff,'&workspace=team&site=reels')
   eq(result.owner.site,'news')
   expect(result.slots.length&&result.slots.every(x=>x.site==='news')&&!result.plans,'权限范围异常')
   eq((await dashboard(staff)).application.status,'APPROVED')
   await staff.request('console/fund?workspace=team',{amount:5},403)
 })
 await check('收回权限后同一会话立即失效',async()=>{
   await decide(submission.id,'REVOKED','测试结束')
   await staff.request('console/dashboard?workspace=team',undefined,403)
   eq((await dashboard(staff)).application.status,'REVOKED')
 })
 await check('拒绝无效视频广告素材',async()=>{await buyer.request('console/create',{...draft,requestId:randomUUID(),reelsImage:'invalid'},400)})
 setGroup('页面与交互')
 const browser=await check('启动本机无界面浏览器',async()=>{
   const {chromium}=await import('playwright-core')
   return chromium.launch({executablePath:edgePath(),headless:true,args:['--disable-background-networking']})
 })
 if(!browser){skip('自动操作与截图','浏览器启动失败');return}
 try{
  const show={ads:'.sign form',mall:'.prod-card',news:'.lead-main',reels:'video'}
  const context=await browser.newContext({viewport:{width:1440,height:920},reducedMotion:'reduce'})
  const page=await context.newPage()
  const diagnostics=[]
  context.on('page',p=>p.on('pageerror',e=>diagnostics.push(safe(e.message))))
  page.on('pageerror',e=>diagnostics.push(safe(e.message)))
  context.on('response',r=>{if(r.status()>=400&&!r.url().includes('favicon.ico'))diagnostics.push(r.status()+' '+new URL(r.url()).pathname)})
  context.on('console',m=>{if(m.type()==='error'&&!m.text().includes('Failed to load resource'))diagnostics.push(safe(m.text()))})
  page.setDefaultTimeout(8500)
  const ui=(title,f)=>check(title,f,{page})
  const snap=async(item,site,width)=>{
    item.shot=site+'-'+width+'.jpg';item.site=site;item.width=width
    await page.screenshot({path:path.join(dir,item.shot),quality:82,animations:'disabled'})
  }
  for(const s of names){
    const loaded=await ui(sites[s]+' · 首屏渲染',async()=>{
      await page.goto(local(s,sandbox),{waitUntil:'domcontentloaded',timeout:15000})
      await page.locator(show[s]).first().waitFor()
      expect((await page.locator('body').innerText()).length>20,'页面内容为空')
      return await page.title()
    })
    if(!loaded){skip(sites[s]+' · 视口检查','页面未加载');continue}
    if(s==='ads'){
      await ui('管理员登录并绘制趋势图',async item=>{
        await snap(item,'login',1440)
        await page.locator('button.primary').first().click()
        await page.locator('.trend canvas').first().waitFor({timeout:15000})
        await page.locator('.creative').first().waitFor()
        eq(await page.locator('.metric').count(),4)
      })
    }
    for(const [width,height] of [[1440,920],[1280,800],[768,1024],[390,844]]){
      await ui(sites[s]+' · '+width+' px',async item=>{
        await page.setViewportSize({width,height})
        await page.waitForTimeout(520)
        await page.evaluate(()=>Promise.all([...document.images].filter(el=>el.getBoundingClientRect().top<innerHeight&&el.getBoundingClientRect().width>0).map(im=>im.decode().catch(()=>{}))))
        const result=await page.evaluate(()=>{
          const images=[...document.images].filter(i=>i.getBoundingClientRect().top<innerHeight&&i.getBoundingClientRect().width>0&&(!i.complete||!i.naturalWidth))
          return {overflow:document.documentElement.scrollWidth-innerWidth,broken:images.map(i=>i.alt||i.src.slice(-40)),text:document.body.innerText.trim().length}
        })
        await snap(item,s,width)
        expect(result.text>10,'无可见正文')
        expect(result.overflow<=1,'横向超出 '+result.overflow+' 像素')
        expect(!result.broken.length,'未显示的图片 '+result.broken.join('、'))
        return '首屏无破图，文档无横向溢出 · '+width+' × '+height
      })
    }
    await page.setViewportSize({width:1440,height:920})
    if(s==='ads'){
      await ui('看板卡片联动趋势图与媒体筛选',async()=>{
        await page.locator('.metric').nth(1).click()
        await page.locator('.trend [aria-label="广告点击趋势"]').waitFor()
        await page.locator('.trend .segment button').last().click()
        await page.locator('.trend [aria-label*="平台收入"]').waitFor()
        await page.locator('.legend').first().click()
        eq(await page.locator('select[aria-label="媒体"]').inputValue(),'news')
        await page.locator('.legend').first().click()
        await page.locator('.metric').first().click()
      })
      await ui('计划双素材预览与键盘关闭',async()=>{
        await page.locator('.creative').first().click()
        await page.locator('.dialog .segment button').last().click()
        await page.locator('.preview.reels img').evaluate(i=>i.decode())
        await page.keyboard.press('Escape');await page.locator('.dialog').waitFor({state:'hidden'})
      })
      for(const name of ['广告审核','会员管理','兴趣档案','投放诊断','广告位','数据报表','结算明细'])await ui('打开'+name,async()=>{
        await page.locator('nav button').filter({hasText:name}).click()
        eq(await page.locator('article h1').innerText(),name)
        expect(await page.locator('thead th').count()>=3,'缺少表头')
      })
      await ui('结算明细导出 CSV',async()=>{
        const [file]=await Promise.all([page.waitForEvent('download'),page.getByText('导出 CSV').click()])
        expect(file.suggestedFilename().endsWith('.csv'),'下载格式异常')
        expect(fs.statSync(await file.path()).size>50,'报表为空')
      })
      await ui('审批列表与请求轨迹可打开',async()=>{
        await page.locator('nav button').filter({hasText:'会员管理'}).click()
        await page.getByText(/运营申请 ·/).click()
        await page.locator('tbody button.link').first().click()
        await page.locator('.dialog[aria-label="运营申请"]').waitFor()
        await page.keyboard.press('Escape')
        await page.locator('nav button').filter({hasText:'投放诊断'}).click()
        await page.locator('tbody button.link').first().click()
        eq(await page.locator('.eventRow span').count(),3)
        await page.keyboard.press('Escape')
      })
      await ui('平台退出登录',async()=>{await page.locator('.exit').click();await page.locator('.sign').waitFor()})
      await ui('在售商品联动文案与素材预览',async()=>{
        await page.locator('.demo button').nth(1).click()
        await page.locator('.sign button.primary').click()
        await page.getByText('新建计划',{exact:true}).click()
        await page.locator('.dialog select').first().selectOption('2')
        await page.locator('.dialog .preview img').evaluate(i=>i.decode())
        expect((await page.locator('.dialog .preview').innerText()).includes('QuietMax'),'选品后文案未更新')
        await page.keyboard.press('Escape');await page.locator('.exit').click();await page.locator('.sign').waitFor()
      })
    }
    if(s==='mall')await ui('商城搜索无结果后可重新检索商品',async()=>{
       const input=page.locator('.search-input').first()
       await input.fill('NoMatchingItem'+Date.now());await input.press('Enter')
       await page.locator('.empty-card').first().waitFor()
       eq(await page.locator('.prod-card').count(),0)
       await input.fill('QuietMax');await input.press('Enter')
       await page.locator('.prod-card').filter({hasText:'QuietMax'}).first().waitFor()
    })
    if(s==='mall')await ui('从商城商品卡进入详情',async()=>{
       await page.locator('.prod-card').first().click()
       await page.locator('.prod-name').waitFor()
       await page.locator('.main-img').evaluate(el=>el.decode())
    })
    if(s==='news')await ui('点击头条打开新闻正文',async()=>{await page.locator('.lead-main').click();await page.locator('.art-title').waitFor()})
    if(s==='news')await ui('新闻字号调节、偏好记忆和阅读进度',async()=>{
       await page.locator('.font-seg button').last().click()
       await page.locator('.art-content.fs-lg').waitFor()
       await page.reload()
       await page.locator('.art-content.fs-lg').waitFor()
       await page.evaluate(()=>window.scrollTo(0,document.body.scrollHeight/2))
       await page.waitForFunction(()=>parseFloat(document.querySelector('.read-progress-bar')?.style.width)>0)
    })
    if(s==='reels'){
      await ui('短视频可解码播放',async()=>{
        await page.waitForFunction(()=>{const el=document.querySelector('video');return el?.videoWidth>0&&el.currentTime>0})
      })
      await ui('视频快捷键帮助层可通过键盘开关',async()=>{
        await page.keyboard.press('?');await page.locator('.kbd-popover').waitFor()
        await page.keyboard.press('Escape');await page.locator('.kbd-popover').waitFor({state:'hidden'})
      })
      await ui('倍速与拖动定位作用于实际播放器',async()=>{
        await page.locator('.speed-pill').click()
        await page.waitForFunction(()=>document.querySelector('video').playbackRate===1.25)
        const box=await page.locator('.scrub-hit').boundingBox()
        const y=box.y+box.height/2
        await page.mouse.move(box.x+box.width*.2,y);await page.mouse.down()
        await page.mouse.move(box.x+box.width*.62,y,{steps:6});await page.mouse.up()
        const fraction=await page.locator('video').first().evaluate(el=>el.currentTime/el.duration)
        expect(Math.abs(fraction-.62)<.12,'进度未到达目标位置')
      })
      await ui('向下切换后视频源改变',async()=>{
        const url=await page.locator('video').first().getAttribute('src')
        await page.keyboard.press('ArrowDown')
        await page.waitForFunction(url=>document.querySelector('video')?.getAttribute('src')!==url,url)
        await page.waitForFunction(()=>document.querySelector('video')?.playbackRate===1.25)
      })
      await ui('移动布局滑动切换与进度条触摸互不干扰',async()=>{
        await page.setViewportSize({width:390,height:844})
        try{
          await page.waitForTimeout(750)
          const url=await page.locator('video').first().getAttribute('src')
          const swipe=selector=>page.locator(selector).first().evaluate(el=>{
            const box=el.getBoundingClientRect()
            for(const [type,dy] of [['touchstart',0],['touchmove',-80],['touchend',-125]]){
              const touch=new Touch({identifier:1,target:el,clientX:box.x+box.width/2,clientY:box.y+box.height/2+dy})
              el.dispatchEvent(new TouchEvent(type,{bubbles:true,cancelable:true,touches:type==='touchend'?[]:[touch],changedTouches:[touch]}))
            }
          })
          await swipe('.scrub-hit')
          await page.waitForTimeout(260)
          eq(await page.locator('video').first().getAttribute('src'),url)
          await swipe('video')
          await page.waitForFunction(url=>document.querySelector('video')?.getAttribute('src')!==url,url)
          await page.locator('video').first().waitFor()
        }finally{await page.setViewportSize({width:1440,height:920})}
      })
    }
  }
  setGroup('跨站实操')
  for(const s of ['ads','mall','news','reels']){
    await ui(sites[s]+' · 浏览器登录测试用户',async()=>{
      const r=await context.request.post(local(s,sandbox)+'api/register',{data:{username:'z'+randomUUID().slice(0,8),password:randomUUID()}})
      eq(r.status(),200)
    })
    if(s!=='ads')await ui(sites[s]+' · 点击授权后回到原站',async()=>{
       await page.goto(local(s,sandbox)+'api/link?back=%23%2F')
       await page.getByText('同意并返回').click()
       await page.waitForURL(u=>u.pathname==='/'+s+'/')
       const me=await (await context.request.get(local(s,sandbox)+'api/me')).json()
       eq(me.linked,true)
    })
  }
  await ui('在商城查看耳机并捕获真实上报',async()=>{
    const [r]=await Promise.all([page.waitForResponse(r=>r.url().endsWith('/api/behaviors')),page.goto(local('mall',sandbox)+'#/product/2')])
    eq(r.status(),200);eq(r.request().postDataJSON().category,'audio')
  })
  await ui('新闻广告命中耳机并达到可见曝光',async item=>{
    await page.goto(local('news',sandbox))
    const card=page.locator('.eco-ad-card').first()
    await card.waitFor()
    const captured=page.waitForResponse(r=>r.url().endsWith('/api/ad-events')&&r.request().postDataJSON().type==='VIEWABLE')
    await card.evaluate(el=>el.scrollIntoView({block:'center'}))
    const receipt=await captured
    eq(receipt.status(),200)
    expect((await card.innerText()).includes('QuietMax'),'推广不是刚浏览的商品')
    await snap(item,'target',1440)
  })
  await ui('广告点击跳转正确商品并保留来源编号',async()=>{
    const [p]=await Promise.all([context.waitForEvent('page',{timeout:9000}),page.locator('.eco-ad-card .ad-title').first().click()])
    try{
      await p.locator('.prod-name').waitFor({timeout:9000})
      expect(/product\/2\?ad_click_id=\d+/.test(p.url()),'回流地址不符合预期')
    }finally{await p.close()}
  })
  await ui('短视频前三条内容后展示同款耳机',async item=>{
    await page.goto(local('reels',sandbox))
    await page.locator('video').first().waitFor()
    await page.waitForTimeout(1100)
    for(let i=0;i<3;i++){await page.keyboard.press('ArrowDown');await page.waitForTimeout(600)}
    await page.locator('.ad-title').first().waitFor()
    expect((await page.locator('.ad-title').first().innerText()).includes('QuietMax'),'视频站未命中耳机')
    await snap(item,'reel-ad',1440)
  })
  await ui('浏览器脚本和请求错误',async()=>{expect(!diagnostics.length,diagnostics.slice(0,8).join(' / '));return '未捕获页面异常或 HTTP 错误'})
  report.logs=diagnostics.slice(-20)
 }finally{await browser.close()}
 setGroup('响应速度')
 await check('广告请求 · 20 路并发，1,000 次请求',async()=>{
   const {measure}=await import('./performance.mjs')
   const perf=await measure()
   report.performance=perf
   const line='P95 '+perf.p95+' ms，失败 '+perf.errors+' 次，总用时 '+(perf.ms/1000).toFixed(2)+' 秒'
   expect(perf.errors===0&&perf.p95<=300,line+'。目标为零失败且 P95 不超过 300 ms')
   return line
 })
}
