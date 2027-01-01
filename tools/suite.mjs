import {portfolio} from './portfolio.mjs'
import {pair,features,seats,external} from './v2.mjs'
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
 for(const [s,sql] of Object.entries({mall:'SELECT DISTINCT cover_image FROM products',news:'SELECT DISTINCT cover_image FROM news_articles',reels:'SELECT DISTINCT poster_url FROM short_videos WHERE poster_url LIKE \'/reels/media/%\'',ads:"SELECT DISTINCT image FROM campaigns WHERE image LIKE '/mall/%' AND status='APPROVED'"})){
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
  const loginName=s==='ads'?'admin':'user'
  const c=client(s)
  await check(sites[s]+' · 错误密码拒绝登录',async()=>{await c.request('login',{username:'user',password:'invalid'},401)})
  await check(sites[s]+' · Session 过期后自动登录',async()=>{
    eq((await c.login(loginName,true)).username,loginName)
    const original=c.cookies.get('device_'+s);expect(original,'未收到设备凭证')
    c.cookies.delete('JSESSIONID')
    eq((await c.request('me')).username,loginName)
    expect(original!==c.cookies.get('device_'+s),'凭证未轮换')
  })
  await check(sites[s]+' · 退出后原凭证失效',async()=>{
    const old=c.cookies.get('device_'+s);expect(old,'缺少登录凭证')
    await c.request('logout',{});c.cookies.set('device_'+s,old)
    eq((await c.request('me')).id,0)
  })
  await check(sites[s]+' · 记住我须手动确认',async()=>{
    await c.login(loginName);c.cookies.delete('JSESSIONID')
    const me=await c.request('me');eq(me.id,0);eq(me.remembered,loginName)
    eq((await c.request('resume',{})).username,loginName)
    await c.request('logout',{})
  })
 }
 const admin=client('ads'),publisher=client('ads'),merchant=client('mall'),buyer=client('ads')
 const dashboard=(c=admin,params='')=>c.request('console/dashboard?days=7'+params)
 await check('管理工作台身份',async()=>eq((await admin.login('admin')).role,'ADMIN'))
 await check('广告投放商身份',async()=>eq((await buyer.login('advertiser')).role,'ADVERTISER'))
 await check('发布商身份',async()=>eq((await publisher.login('news')).role,'PUBLISHER'))
 await check('双业务必须经管理员关联，越权、解除授权及跨机构访问被拒绝',async()=>{
   const read=async target=>fetch(sandbox+'/ads/api/console/dashboard',{headers:{
     cookie:[...publisher.cookies].map(x=>x.join('=')).join('; '),'X-Workspace':target
   }})
   const link=advertiser=>admin.request('console/business-link',{site:'news',advertiser})
   await publisher.request('console/business-link',{site:'news',advertiser:'mall'},403)
   eq((await read('mall')).status,403)
   await link('mall')
   try{
     const view=await (await read('mall')).json()
     eq(view.owner.site,'mall')
     eq(view.owner.kind,'ADVERTISER')
     expect(view.plans.every(x=>x.advertiser==='mall'),'跨机构计划')
     eq((await read('reels')).status,403)
   }finally{await link('')}
   eq((await read('mall')).status,403)
 })
 await check('发布商不可审核广告',async()=>{await publisher.request('console/review',{id:1,status:'APPROVED'},403)})
 await check('广告主不可冻结发布商',async()=>{await buyer.request('console/member',{site:'news',status:'FROZEN'},403)})
 await check('非站点请求无法直接调用投放接口',async()=>{await publisher.request('hub/ad-requests',{slot:'NEWS_FEED'},403)})
 await check('发布商不可查看其他站账单',async()=>{const d=await dashboard(publisher,'&site=reels');expect(d.slots.length&&d.slots.every(x=>x.site==='news')&&d.ledger.every(x=>x.site==='news'&&!('amount' in x)),'返回范围异常')})
 setGroup('商城与内容')
 const shopper=client('mall'),reader=client('news'),fan=client('reels')
 for(const c of [shopper,reader,fan])await check(sites[c.s]+' · 注册专用测试账号',async()=>expect((await c.register()).id>0,'未生成用户编号'))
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
 setGroup('V2.0 · 商品、资讯、视频与足迹')
 await check('足迹价格快照、批量删除事务与账号隔离',async()=>{
   const u=client('mall'),b=client('mall'),path='local/history'
   const {id}=await u.register();await b.register()
   for(const product of [1,2,3])await u.request(path,{action:'visit',id:product})
   await b.request(path,{action:'visit',id:1})
   // Change only the QA account's historical snapshot, leaving shared product prices unchanged.
   expect(Number.isSafeInteger(id),'用户编号异常')
   await query('mall','UPDATE local_history SET price_cents=price_cents+10000 WHERE uid='+id+' AND item=1',true)
   const first=(await u.request(path)).items.find(x=>x.id===1)
   eq(first.lastPrice-first.price,100)
   await u.request(path,{action:'deleteMany',ids:[1,-1]},400)
   eq((await u.request(path)).items.length,3)
   await u.request(path,{action:'deleteMany',ids:[1,2,1]})
   const left=(await u.request(path)).items
   eq(left.length,1);eq(left[0].id,3)
   eq((await b.request(path)).items.length,1)
 })
 await features({check,client,admin,shopper,reader,fan})
 setGroup('授权与投放')
 const view={productId:2,category:'audio',type:'VIEW',eventId:randomUUID()}
 const prior={...view,eventId:randomUUID()}
 await check('未配对的行为不写入跨站档案',async()=>eq((await shopper.request('behaviors',prior)).accepted,0))
 let newsGrant,reelsGrant
 await check('一次性配对码仅指定媒体可使用',async()=>{
    newsGrant=await pair(shopper,reader)
    eq((await shopper.request('behaviors',prior)).accepted,0)
    const earlier={...view,eventId:randomUUID()}
    eq((await shopper.request('behaviors',earlier)).accepted,1)
    eq((await fan.request('ad-requests',{slot:slot.reels})).matched,false)
    reelsGrant=await pair(shopper,fan)
    eq((await shopper.request('behaviors',earlier)).accepted,0)
    eq((await fan.request('ad-requests',{slot:slot.reels})).matched,false)
 })
 await check('重复浏览事件去重',async()=>{
    const person=newsGrant
    await shopper.request('behaviors',view);await shopper.request('behaviors',view)
    const p=(await dashboard()).profiles.find(x=>x.uid===person&&x.category==='audio')
    eq(p?.activity,1)
 })
 const ask=(c,code=200)=>c.request('ad-requests',{slot:slot[c.s]},code)
 const hit=(c,ad,type='CLICK',code=200)=>c.request('ad-events',{token:ad.token,type},code)
 let ad,video
 await check('新闻站匹配商城浏览的耳机',async()=>{ad=await ask(reader);eq(ad.category,'audio');eq(ad.matched,true);expect(ad.reason.includes('音频设备'),'缺少推荐依据');return ad.title})
 await check('两名顾客访问同一新闻位时各自命中不同兴趣',async()=>{
   const store=client('mall'),news=client('news')
   await store.register();await news.register()
   const second=await pair(store,news)
   await store.request('behaviors',{productId:1,category:'sports',type:'VIEW',eventId:randomUUID()})
   eq((await ask(news)).category,'sports')
   eq((await ask(reader)).category,'audio')
   await news.request('local/privacy',{action:'revoke',id:second})
   return '同一广告位分别返回跑鞋和耳机'
 })
 await check('视频站匹配相同兴趣',async()=>{const other=await ask(fan);eq(other.category,'audio');return other.title})
 await check('非所属媒体的事件被拒绝',async()=>{await hit(fan,ad,'CLICK',403)})
 const visitInfo=()=>({productId:2,sourceSite:'news',clickRef:new URL(ad.url,sandbox).hash.split('ad_click_id=')[1].split('&')[0]})
 const visit=async patch=>(await shopper.request('local/visits',{...visitInfo(),...patch})).data.recorded
 await check('尚未点击的曝光不能作为到访',async()=>{
   const {username}=await shopper.request('me')
   eq((await shopper.request('local/privacy')).measurement,false)
   eq((await shopper.request('local/privacy',{action:'measurement',value:true,expectedAccount:username})).measurement,true)
   eq(await visit({}),false)
 })
 await check('并发回传同一点击 10 次只扣一次',async()=>{
   await hit(reader,ad,'CLICK',400)
   await hit(reader,ad,'DISPLAY')
   const items=await Promise.all(Array.from({length:10},()=>hit(reader,ad)))
   eq(items.filter(x=>x.charged).length,1);eq(items.filter(x=>x.duplicate).length,9)
 })
 await check('回流核验来源、商品和真实点击凭据，并发刷新只写入一次',async()=>{
    for(const patch of [{productId:1},{sourceSite:'reels'},{clickRef:'123'},{clickRef:visitInfo().clickRef.replace(/[.].+$/,'.'+'0'.repeat(64))}])eq(await visit(patch),false)
    eq((await Promise.all([visit({}),visit({})])).filter(Boolean).length,1)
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
 await check('批删足迹同步撤销两端浏览兴趣，并保留独立收藏信号',async()=>{
    await shopper.request('local/history',{action:'visit',id:2})
    await shopper.request('local/history',{action:'deleteMany',ids:[2,2,1]})
    const profiles=(await dashboard()).profiles
    for(const grant of [newsGrant,reelsGrant]){
       const rows=profiles.filter(x=>x.uid===grant)
       eq(rows.some(x=>x.category==='audio'),false)
       expect(rows.some(x=>x.category==='camera'&&x.sourceSite==='mall'&&x.validUntil),'收藏或来源缺失')
    }
 })
 await check('商城撤回不影响其他单独配对的媒体',async()=>{
   await shopper.request('local/privacy',{action:'revoke',id:newsGrant})
   eq((await ask(reader)).matched,false);eq((await ask(fan)).matched,true)
 })
 await check('视频站撤回后旧事件无法写回',async()=>{
   await fan.request('local/privacy',{action:'revoke',id:reelsGrant})
   eq((await shopper.request('behaviors',view)).accepted,0)
 })
 await check('商城确认已无活动关联',async()=>eq((await shopper.request('local/privacy')).linked,false))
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
      await Promise.all(results.map(([c,a])=>hit(c,a,'DISPLAY')))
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
 await check('发布商只能看到本站收入',async()=>{const d=await dashboard(publisher);expect(d.ledger.length>0&&d.ledger.every(x=>x.site==='news'&&x.income!==undefined&&x.fee===undefined&&x.amount===undefined),'媒体账单字段范围异常')})
 await check('投放商看不到平台抽成',async()=>{const d=await dashboard(buyer);expect(d.ledger.length>0&&d.ledger.every(x=>x.fee===undefined&&x.income===undefined),'账单泄露分成明细')})
 await check('点击率与可见率只统计关联到展示的事件',async()=>{const d=await dashboard();expect(d.stats.some(x=>x.clicks>x.matchedClicks),'缺少独立点击样本');for(const x of d.stats)expect(x.matchedClicks<=x.displays&&x.matchedViews<=x.displays,'比率超出 100%')})
 setGroup('团队审批与权限')
 await seats({check,client,admin})
 await external({check,admin,buyer,client})
 await check('拒绝无效视频广告素材',async()=>{await buyer.request('console/create',{...draft,requestId:randomUUID(),reelsImage:'invalid'},400)})
 setGroup('多站点与第三方接入')
 await portfolio({check,client,admin})
 setGroup('页面与交互')
 const browser=await check('启动本机无界面浏览器',async()=>{
   const {chromium}=await import('playwright-core')
   return chromium.launch({executablePath:edgePath(),headless:true,args:['--disable-background-networking']})
 })
 if(!browser){skip('自动操作与截图','浏览器启动失败');return}
 try{
  const {experience}=await import('./p1-experience.mjs')
  await experience({browser,check,base:sandbox,dir})
  const {deepExperience}=await import('./p2-experience.mjs')
  await deepExperience({browser,check,base:sandbox,dir})
  await (await import('./editorial-test.mjs')).editorial({browser,check,base:sandbox,dir})
  await (await import('./workflows.mjs')).workflows({browser,check,base:sandbox,dir})
  await (await import('./video-p1-ux.mjs')).videoUX({browser,check,base:sandbox,dir})
  await (await import('./rc3-experience.mjs')).rc3Experience({browser,check,base:sandbox,dir})
  const show={ads:'.sign form',mall:'.prod-card',news:'.lead-main',reels:'a[href*="/watch/"],.video-card,.v-card'}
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
      if(s!=='ads')eq(await page.locator('a[href^="/ads/"],a[href^="/news/"],a[href^="/mall/"],a[href^="/reels/"]').evaluateAll((links,s)=>links.filter(a=>!a.getAttribute('href').startsWith('/'+s+'/')).length,s),0)
      return await page.title()
    })
    if(!loaded){skip(sites[s]+' · 视口检查','页面未加载');continue}
    if(s==='ads'){
      await ui('管理员登录并绘制趋势图',async item=>{
        await snap(item,'login',1440)
        eq(await page.locator('.sign input[autocomplete=username]').inputValue(),'')
        expect(!(await page.locator('.sign').innerText()).includes('个人用户'),'登录页仍显示个人用户')
        await page.locator('.demo button').first().click()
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
      await ui('计划三版式素材预览与键盘关闭',async()=>{
        await page.locator('.creative[data-media="all"]').first().click()
        try{
          for(const [label,format] of [['新闻图文','news'],['视频竖版','reels'],['博客横幅','banner']]){
            await page.locator('.dialog .segment button').filter({hasText:label}).click()
            await page.locator('.preview.'+format+' img').evaluate(i=>i.decode())
          }
        }finally{await page.keyboard.press('Escape');await page.locator('.dialog').waitFor({state:'hidden'})}
      })
      for(const name of ['广告审核','会员管理','兴趣档案','投放诊断','广告位','数据报表','结算明细'])await ui('打开'+name,async()=>{
        await page.locator('nav button').filter({hasText:name}).click()
        eq(await page.locator('article h1').innerText(),name)
        if(name==='兴趣档案'){
          await page.getByTestId('profile-id-1').waitFor()
          await page.getByTestId('profile-detail').waitFor()
        }
        expect(await page.locator('thead th').count()>=3,'缺少表头')
      })
      await ui('智投 · 会员、诊断、广告位筛选框只有一个清除入口',async()=>{
        for(const name of ['会员管理','投放诊断','广告位']){
          await page.locator('nav button').filter({hasText:name}).click()
          const field=page.locator('.input.search input').first()
          await field.fill('2222')
          const clear=page.getByRole('button',{name:'清空搜索',exact:true})
          await clear.waitFor()
          eq(await clear.count(),1)
          await clear.click()
          eq(await field.inputValue(),'')
          eq(await field.evaluate(el=>el===document.activeElement),true)
          await field.fill('2222');await field.press('Escape')
          eq(await field.inputValue(),'')
        }
        await page.locator('nav button').filter({hasText:'结算明细'}).click()
      })
      await ui('智投 · 四种分组、点击定位、导出与表头一致',async item=>{
        await page.locator('nav button').filter({hasText:'数据报表'}).click()
        try{
          for(const label of ['日期','站点','计划','广告位']){
            await page.locator('.breakdown .segment').getByText(label,{exact:true}).click()
            await page.locator('thead th').first().filter({hasText:label}).waitFor()
            await page.locator('.barline').first().click()
            await page.locator('.selected-report').waitFor()
          }
          const [file]=await Promise.all([page.waitForEvent('download'),page.getByText('导出 CSV').click()])
          expect(fs.readFileSync(await file.path(),'utf8').trim().startsWith('"广告位"'),'报表分组未同步到导出')
          await page.locator('.report-kpis button').filter({hasText:'请求'}).click()
          eq(await page.getByLabel('报表排序').inputValue(),'requests')
          const filter=page.locator('.report-tools input')
          await filter.fill('REELS_CARD')
          await page.locator('tbody tr').first().filter({hasText:'REELS_CARD'}).waitFor()
          expect((await page.locator('tbody tr').allInnerTexts()).every(x=>x.includes('REELS_CARD')),'筛选未同步到报表')
          await filter.fill('')
          await page.locator('.barline').first().click()
          await page.locator('.report-readout').waitFor()
          await snap(item,'ads-breakdown',1440)
        }finally{await page.locator('nav button').filter({hasText:'结算明细'}).click()}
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
      await ui('机构加载期间防止误判广告主，加载后在售商品联动文案与素材预览',async()=>{
        await page.locator('.demo button').nth(1).click()
        await page.evaluate(()=>{
          const fetchNow=window.fetch.bind(window)
          let release
          const gate=new Promise(resolve=>{release=resolve})
          window.releaseDashboard=()=>{window.fetch=fetchNow;release()}
          window.fetch=async(...args)=>{
            if(String(args[0]).includes('/ads/api/console/dashboard'))await gate
            return fetchNow(...args)
          }
        })
        const create=page.getByRole('button',{name:'新建计划',exact:true})
        try{
          await page.locator('.sign button.primary').click()
          await create.waitFor()
          expect(await create.isDisabled(),'机构尚未加载完成时不能误开外部广告表单')
        }finally{await page.evaluate(()=>window.releaseDashboard())}
        await create.click()
        await page.locator('.dialog select').first().selectOption('2')
        await page.locator('.dialog .preview img').evaluate(i=>i.decode())
        expect((await page.locator('.dialog .preview').innerText()).includes('QuietMax'),'选品后文案未更新')
        await page.keyboard.press('Escape');await page.locator('.exit').click();await page.locator('.sign').waitFor()
      })
      await ui('统一发布商入口选择视频机构，进入独立发布商概览',async item=>{
        if(await page.locator('.exit').isVisible()){
          await page.keyboard.press('Escape');await page.locator('.exit').click();await page.locator('.sign').waitFor()
        }
        eq(await page.locator('.demo button').count(),3)
        await page.getByRole('button',{name:'发布商',exact:true}).click()
        await page.locator('.sign select').selectOption('reels')
        await page.locator('.sign button.primary').click()
        await page.getByText('发布商概览',{exact:true}).waitFor()
        await page.locator('.metric').first().waitFor()
        await snap(item,'publisher',1440)
        await page.locator('.exit').click();await page.locator('.sign').waitFor()
      })
    }
    if(s==='ads'){
      await ui('第三方网站自助接入和进度查询入口',async item=>{
        await page.locator('.onboard').filter({hasText:'第三方网站入驻'}).click()
        await page.locator('.site-form').waitFor()
        await snap(item,'onboard',1440)
        await page.getByRole('button',{name:'查询进度',exact:true}).click()
        await page.getByPlaceholder('填写提交后保存的查询码').waitFor()
        await page.keyboard.press('Escape')
      })
      await ui('发布商管理站点、移动端查看接入表单',async item=>{
        await page.getByRole('button',{name:'发布商',exact:true}).click()
        await page.locator('.sign select').selectOption('news')
        await page.locator('.sign button.primary').click()
        await page.locator('nav').getByText('站点管理',{exact:true}).click()
        await page.locator('.sitecard').first().waitFor()
        await page.getByText('添加站点',{exact:true}).click()
        try{
          await page.setViewportSize({width:390,height:844})
          await page.locator('.site-form').waitFor()
          expect(await page.locator('.dialog').evaluate(el=>el.scrollWidth<=el.clientWidth+2),'接入表单超出屏幕')
          await snap(item,'new-site',390)
        }finally{await page.setViewportSize({width:1440,height:920});await page.keyboard.press('Escape')}
        await page.locator('.sitecard').first().getByText('查看收益').click()
        await page.getByText('发布商概览',{exact:true}).waitFor()
        eq(await page.getByLabel('查看站点').inputValue(),'news')
        await page.locator('.exit').click()
      })
    }
    if(s==='mall'||s==='news')await ui(sites[s]+' · 输入 2222 只显示一个清除按钮，清空后恢复焦点',async()=>{
       const box=page.locator('header input[type=search]').first()
       await box.fill('2222')
       const clear=page.getByRole('button',{name:'清空搜索',exact:true})
       await clear.waitFor()
       eq(await clear.count(),1)
       await clear.click()
       eq(await box.inputValue(),'')
       eq(await box.evaluate(el=>el===document.activeElement),true)
    })
    if(s==='mall')await ui('商城搜索无结果后可重新检索商品',async()=>{
       const input=page.locator('.search-input').first()
       await input.fill('NoMatchingItem'+Date.now());await input.press('Enter')
       await page.locator('.empty-card').first().waitFor()
       eq(await page.locator('.prod-card').count(),0)
       await input.fill('QuietMax');await input.press('Enter')
       await page.locator('.prod-card').filter({hasText:'QuietMax'}).first().waitFor()
    })
    if(s==='mall')await ui('双商品对比栏、刷新保留、只看差异及清空',async item=>{
       await page.goto(local('mall',sandbox)+'?flow=compare#/')
       const add=page.locator('.prod-card .compare-add')
       await add.nth(0).click();await add.nth(1).click()
       await page.reload()
       await page.locator('.compare-dock').getByText(/开始对比/).click()
       await page.locator('.cmp-table .p-name').first().waitFor()
       eq(await page.locator('.cmp-table .p-name').count(),2)
       await page.locator('.diff-toggle input').check()
       eq(await page.locator('.cmp-tr:not(.is-diff)').count(),0)
       await snap(item,'compare',1440)
       await page.locator('.compare-panel .close-btn').click()
       await page.locator('.compare-dock').getByText('清空').click()
       await page.locator('.compare-dock').waitFor({state:'hidden'})
    })
    if(s==='mall')await ui('手机筛选、现货与价格排序，详情返回恢复位置',async item=>{
      try{
        await page.setViewportSize({width:390,height:844})
        await page.goto(local('mall',sandbox)+'?flow=filters#/')
        await page.locator('.prod-card').first().waitFor()
        await page.locator('.price-toggle').click()
        await page.locator('.mini-input').first().fill('10')
        await page.locator('.mini-input').first().blur()
        await page.locator('.filter-controls .stock-pill:not(.price-toggle)').click()
        await page.locator('.sort-select').selectOption('price_asc')
        await page.waitForURL(/sort=price_asc/)
        const card=page.locator('.prod-card').nth(7)
        await card.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}))
        const y=await page.evaluate(()=>window.scrollY)
        expect(y>200,'未滚动到商品列表')
        const title=await card.locator('.prod-title').innerText()
        await card.locator('.prod-title').click()
        await page.locator('.prod-name').waitFor()
        await page.goBack()
        await page.waitForFunction(y=>Math.abs(scrollY-y)<24,y)
        eq(await page.locator('.sort-select').inputValue(),'price_asc')
        eq(await page.locator('.mini-input').first().inputValue(),'10')
        eq(await page.locator('.stock-pill.active:not(.price-toggle)').count(),1)
        eq(await card.locator('.prod-title').innerText(),title)
        await snap(item,'mall-return',390)
      }finally{await page.setViewportSize({width:1440,height:920});await page.goto(local('mall',sandbox))}
    })
    if(s==='mall')await ui('组合筛选 · 价格纠错、清除关键词与保留现货',async item=>{
      try{
        await page.setViewportSize({width:390,height:844})
        await page.goto(local('mall',sandbox)+'?flow=combo#/?q=耳机&max=2000&stock=1')
        await page.locator('.choice-chips').waitFor()
        await page.locator('.price-toggle').click()
        await page.getByLabel('最低价').fill('3000')
        await page.getByLabel('最低价').blur()
        await page.getByText('交换价格',{exact:true}).click()
        await page.waitForURL(u=>u.hash.includes('min=2000')&&u.hash.includes('max=3000'))
        await page.locator('.choice-chips button').first().click()
        await page.waitForURL(u=>u.hash.includes('stock=1')&&!u.hash.includes('q='))
        await page.locator('.result-bar').waitFor()
        expect(await page.evaluate(()=>document.documentElement.scrollWidth<=390),'筛选条件超出屏幕')
        await snap(item,'filters',390)
      }finally{await page.setViewportSize({width:1440,height:920});await page.goto(local('mall',sandbox))}
    })
    if(s==='mall')await ui('新品系列、翻页返回、切换规格后的价格和折扣',async item=>{
      try{
        await page.locator('.collections a').first().waitFor()
        eq(await page.locator('.collections a').count(),8)
        await page.locator('.more-items button').click()
        await page.locator('.prod-card').nth(39).waitFor()
        const target=page.locator('.prod-card').filter({hasText:'随行运动水杯'}).first()
        await target.locator('.bag-mini').click()
        await page.locator('.quick-buy').getByText('查看详情',{exact:false}).click()
        await page.locator('.spec-chip').filter({hasText:'750 mL'}).click()
        await page.locator('.prod-subtitle').filter({hasText:'750 mL'}).waitFor()
        const numeric=async selector=>Number((await page.locator(selector).first().innerText()).replace(/[^0-9.]/g,''))
        eq(await numeric('.orig')-await numeric('.amount'),await numeric('.save-badge'))
        await snap(item,'mall-sku',1440)
        await page.goBack()
        await page.locator('.prod-card').nth(39).waitFor()
      }finally{await page.goto(local('mall',sandbox))}
    })
    if(s==='mall')await ui('从商城商品卡进入详情',async()=>{
       await page.locator('.prod-card').first().click()
       await page.locator('.prod-name').waitFor()
       await page.locator('.main-img').evaluate(el=>el.decode())
    })
    if(s==='news')await ui('图解专题入口、列表与返回',async item=>{
      await page.locator('.desks a').first().click()
      await page.locator('.stream h2').filter({hasText:'赛道实验室'}).waitFor()
      await page.locator('.feed-card').first().waitFor()
      await snap(item,'news-desk',1440)
      await page.goBack()
    })
    if(s==='news')await ui('系列阅读、段落定位、行距记忆与切换下一篇',async item=>{
      try{
        await page.locator('.desks a').first().click()
        await page.locator('.stream h2').filter({hasText:'赛道实验室'}).waitFor()
        await page.locator('.feed-card a[href*="/article/"]').first().click()
        await page.locator('.serial').waitFor()
        await page.locator('.reading-nav button').first().click()
        await page.locator('.outline button').nth(1).click()
        await page.getByText('宽松行距',{exact:true}).click()
        await page.reload()
        await page.locator('.art-content.airy').waitFor()
        const before=page.url()
        await page.locator('.serial a').last().click()
        await page.waitForURL(url=>url.href!==before)
        await page.locator('.art-content.airy').waitFor()
        await page.locator('.reading-nav button').first().click()
        await snap(item,'news-reading',1440)
      }finally{await page.goto(local('news',sandbox))}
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
    if(s==='news')await ui('阅读样式 · 高对比度偏好独立保存',async()=>{
      const c=page.getByLabel('增强正文对比度')
      await c.click()
      await page.reload()
      await page.locator('.article-page.contrast .art-content.fs-lg').waitFor()
      await c.click()
    })
    if(s==='reels'){
      await ui('视频 · 输入 2222 只有一个清除入口',async()=>{
        const field=page.getByLabel('搜索视频')
        await field.fill('2222')
        const clear=page.getByRole('button',{name:'清空搜索',exact:true})
        await clear.waitFor()
        eq(await clear.count(),1)
        await clear.click()
        eq(await field.inputValue(),'')
      })
      await ui('搜索建议键盘选取与退出',async item=>{
        const field=page.getByLabel('搜索视频',{exact:true})
        try{
          await field.fill('跑道')
          await page.locator('.suggest-pop .sg-row').first().waitFor()
          await field.press('ArrowDown')
          await page.locator('.sg-row[aria-selected=true]').waitFor()
          await snap(item,'suggest',1440)
          await field.press('Escape')
          await page.locator('.suggest-pop').waitFor({state:'hidden'})
          eq(await field.inputValue(),'跑道')
        }finally{await page.goto(local('reels',sandbox))}
      })
      await ui('视频精选切换、搜索空状态和清除筛选',async()=>{
        await page.locator('.hero h1').waitFor()
        const before=await page.locator('.hero h1').innerText()
        await page.getByLabel('下一部精选').click()
        expect(await page.locator('.hero h1').innerText()!==before,'精选未切换')
        const input=page.getByLabel('搜索视频')
        await input.fill('empty'+randomUUID());await input.press('Enter')
        await page.getByText('没有找到匹配的视频').waitFor()
        await page.getByLabel('清空搜索').click()
        await page.locator('a.v-title').first().waitFor()
      })
      await ui('从精选打开创作者频道并核对作品归属',async item=>{
        const creator=page.locator('.hero-creator').first()
        await creator.waitFor()
        const href=await creator.getAttribute('href')
        await creator.click()
        await page.waitForURL(url=>url.hash.includes('/channel/'))
        expect(page.url().includes(href.split('#').at(-1)),'频道地址异常')
        await page.locator('a[href*="/watch/"]').first().waitFor()
        await snap(item,'reels-channel',1440)
        await page.goBack()
        await page.locator('a.v-title').first().waitFor()
      })
      await ui('视频首页可选择作品并进入独立播放页',async()=>{
        await page.locator('a.v-title').first().click()
        await page.locator('video').first().waitFor()
      })
      await ui('播放时打开隐私设置会暂停，关闭后恢复播放与焦点',async()=>{
        const v=page.locator('.watch-video').first()
        await v.evaluate(async el=>{el.muted=true;await el.play()})
        await page.locator('.privacy-shortcut').first().click()
        const dlg=page.locator('dialog[open]')
        try{
          await dlg.locator('#guest').waitFor()
          eq(await v.evaluate(el=>el.paused),true)
        }finally{await page.keyboard.press('Escape')}
        await page.waitForFunction(()=>!document.querySelector('.watch-video').paused)
        await page.waitForFunction(()=>document.activeElement?.classList.contains('privacy-shortcut'))
        await v.evaluate(el=>el.pause())
        await page.locator('.privacy-shortcut').first().click()
        await dlg.waitFor()
        await page.keyboard.press('Escape')
        await dlg.waitFor({state:'hidden'})
        eq(await v.evaluate(el=>el.paused),true)
        await page.locator('.privacy-shortcut').first().blur()
      })
      await ui('影院模式及快进快捷键控制实际视频',async item=>{
        await page.waitForFunction(()=>document.querySelector('video')?.videoWidth>0)
        await page.keyboard.press('t')
        await page.locator('.watch-page.theater').waitFor()
        await page.locator('video').evaluate(el=>{el.pause();el.currentTime=0})
        await page.keyboard.press('ArrowRight')
        await page.waitForFunction(()=>document.querySelector('video')?.currentTime>=1.9)
        await page.keyboard.press('t')
        await snap(item,'watch',1440)
      })
      await ui('单集循环、时间点分享菜单与时间戳输入',async item=>{
        const v=page.locator('.watch-video')
        await page.keyboard.press('r')
        try{eq(await v.evaluate(el=>el.loop),true)}finally{await page.keyboard.press('r')}
        eq(await v.evaluate(el=>el.loop),false)
        await v.evaluate(el=>{el.pause();el.currentTime=3})
        await page.locator('.ts-insert-btn').click()
        const comment=page.locator('.cmt-form input')
        const stamped=await comment.inputValue()
        await comment.blur()
        expect(stamped.includes('00:03'),'插入时间点与视频不符 '+stamped)
        await page.locator('.share-picker .act-chip').click()
        await page.locator('.sh-opt').filter({hasText:'00:03'}).waitFor()
        await snap(item,'watch-share',1440)
        await page.keyboard.press('Escape')
      })
      await ui('连续播放、快捷键说明、倍速记忆与避免两条视频循环',async item=>{
        const first=page.url()
        await page.evaluate(()=>document.activeElement?.blur())
        await page.keyboard.press('Shift+/');await page.locator('.kbd-close').waitFor()
        await page.keyboard.press('Escape')
        await page.locator('.c-speed').click()
        await page.locator('.sp-opt').filter({hasText:/^1\.5x$/}).click()
        await page.keyboard.press('Shift+n')
        await page.waitForURL(url=>url.href!==first)
        await page.waitForFunction(()=>document.querySelector('video')?.videoWidth>0)
        eq(await page.locator('video').first().evaluate(el=>el.playbackRate),1.5)
        await page.locator('.related-box input[type=checkbox]').evaluate(el=>{if(!el.checked)el.click()})
        const prev=page.url()
        await page.locator('video').first().evaluate(el=>{el.muted=true;el.currentTime=el.duration-.3;return el.play()})
        await page.locator('.upnext-overlay').waitFor()
        await snap(item,'reels-next',1440)
        await page.waitForURL(url=>url.href!==prev,{timeout:12000})
        expect(page.url()!==first,'队列又回到前一条')
        await page.getByTestId('prefs-reset').click()
        await page.waitForFunction(()=>document.querySelector('.watch-video')?.playbackRate===1)
        eq(await page.evaluate(()=>JSON.parse(localStorage.getItem('reels_watch_prefs_v1')).speed),1)
      })
      await ui('短视频可解码播放',async()=>{
        await page.goto(local('reels',sandbox)+'#/shorts')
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
  for(const s of ['mall','news','reels']){
    await ui(sites[s]+' · 浏览器登录测试用户',async()=>{
      const r=await context.request.post(local(s,sandbox)+'api/register',{data:{username:'z'+randomUUID().slice(0,8),password:randomUUID()}})
      eq(r.status(),200)
    })
  }
  await ui('购物袋单款勾选、取消与确认模拟结算',async item=>{
    for(const productId of [1,2])eq((await context.request.post(local('mall',sandbox)+'api/local/cart',{data:{productId,quantity:1}})).status(),200)
    await page.goto(local('mall',sandbox)+'?flow=shopping#/')
    await page.locator('.prod-card').first().waitFor()
    await page.getByRole('button',{name:'购物袋',exact:true}).first().click()
    await page.locator('.line-pick').first().uncheck()
    await page.getByText('核对并结算',{exact:true}).click()
    await page.locator('.review-cart').getByText('取消').click()
    eq(await page.locator('.cart-row').count(),2)
    await page.getByText('核对并结算',{exact:true}).click()
    expect(!await page.locator('.measure input').isChecked(),'归因统计必须默认关闭')
    await snap(item,'mall-check',1440)
    await page.getByText('确认模拟结算',{exact:true}).click()
    await page.waitForFunction(()=>document.querySelectorAll('.cart-row').length===1)
  })
  await ui('商城 · 结算记录与归因默认关闭',async item=>{
    await page.getByRole('button',{name:'结算记录',exact:true}).click()
    await page.locator('.order-stack').getByText(/仅本站记录/).waitFor()
    await page.setViewportSize({width:390,height:844})
    try{await snap(item,'receipts',390)}finally{await page.setViewportSize({width:1440,height:920})}
    await page.getByRole('button',{name:'返回购物袋'}).click()
  })
  await ui('视频 · 睡眠定时与本集结束后停止',async item=>{
    await page.goto(local('reels',sandbox)+'?flow=timer#/watch/1?fromStart=1')
    const v=page.locator('.watch-video')
    await v.waitFor()
    await page.waitForFunction(()=>document.querySelector('video')?.duration>0)
    await page.keyboard.press('z')
    await page.locator('.sleep-trigger.active').waitFor()
    await page.keyboard.press('Shift+z')
    await page.locator('.sleep-trigger.active').waitFor({state:'hidden'})
    await page.keyboard.press('z')
    await v.evaluate(el=>{el.muted=true;el.currentTime=el.duration-.35;return el.play()})
    await page.locator('.sleep-overlay').waitFor()
    expect(await v.evaluate(el=>el.paused),'定时到期未暂停')
    await snap(item,'sleep',1440)
  })
  await ui('新闻 · 恢复上次阅读、切换对比度与从头阅读',async item=>{
    await page.setViewportSize({width:390,height:844})
    try{
      await page.goto(local('news',sandbox)+'?flow=memory#/article/1')
      await page.locator('.art-content').waitFor()
      await page.waitForTimeout(650)
      await page.evaluate(()=>{const end=document.querySelector('.art-content').getBoundingClientRect().bottom+scrollY-innerHeight+48;window.scrollTo(0,Math.round(end*.45))})
      await page.waitForTimeout(1200)
      await page.reload()
      await page.locator('.resume-banner').waitFor()
      expect(await page.evaluate(()=>window.scrollY>60),'未恢复到阅读位置')
      await snap(item,'reading-resume',390)
      await page.getByText('从头阅读',{exact:true}).first().click()
      await page.waitForFunction(()=>window.scrollY<90)
      await page.getByRole('button',{name:'增强正文对比度'}).first().click()
    }finally{await page.setViewportSize({width:1440,height:920})}
  })
  await ui('订阅动态、未读筛选、批量已读和刷新状态',async item=>{
    const api=local('reels',sandbox)+'api/local/videos'
    const id=(await(await context.request.get(api)).json()).items.find(x=>x.videoUrl.includes('motion-01.')).id
    eq((await context.request.post(api+'/'+id+'/subscribe',{data:{}})).status(),200)
    try{
      await page.goto(local('reels',sandbox)+'?flow=inbox#/subscriptions')
      await page.locator('.mark-read').first().waitFor()
      await page.locator('.read-modes button').last().click()
      await snap(item,'updates',1440)
      await page.getByText('全部标为已读',{exact:true}).click()
      await page.locator('.inbox-empty').waitFor()
      await page.reload()
      await page.locator('.read-modes button').last().filter({hasText:'未读 · 0'}).waitFor()
    }finally{await context.request.post(api+'/'+id+'/subscribe',{data:{}})}
  })
  await ui('足迹批量操作支持取消、确认和刷新验证',async item=>{
    for(const id of [1,2]){
      const r=await context.request.post(local('mall',sandbox)+'api/local/history',{data:{action:'visit',id}})
      eq(r.status(),200)
    }
    await page.goto(local('mall',sandbox)+'?flow=batch#/history')
    await page.getByText('批量管理',{exact:true}).click()
    await page.getByText('全选当前结果').click()
    eq(await page.locator('.pick-hist input:checked').count(),2)
    await page.getByText(/删除所选/).click()
    await page.locator('.modal-mask').getByText('取消',{exact:true}).click()
    eq(await page.locator('.hist-card').count(),2)
    await snap(item,'mall-history',1440)
    await page.getByText(/删除所选/).click()
    await page.getByText('确认删除',{exact:true}).click()
    await page.getByText('暂无浏览足迹',{exact:true}).waitFor()
    await page.reload()
    await page.getByText('暂无浏览足迹',{exact:true}).waitFor()
  })
  await ui('关注新闻频道、刷新我的关注、取消后清空',async item=>{
    await page.goto(local('news',sandbox)+'?flow=follow#/')
    const button=page.locator('.channel button').first()
    await button.click()
    await button.filter({hasText:'已关注'}).waitFor()
    await page.locator('nav').getByText('我的关注').click()
    await page.locator('.picks button').waitFor()
    await page.reload()
    await page.locator('.feed-card').first().waitFor()
    await snap(item,'following',1440)
    await page.locator('.picks button').click()
    await page.getByText('关注频道或话题，在这里阅读更新').waitFor()
  })
  await ui('片单跨页面保留，手机可移出稍后观看',async item=>{
    await page.goto(local('reels',sandbox)+'?flow=library#/')
    await page.locator('.hero-save').click()
    await page.locator('.hero-save[aria-pressed=true]').waitFor()
    await page.getByText('稍后观看',{exact:true}).first().click()
    await page.reload()
    await page.locator('.corner[aria-pressed=true]').waitFor()
    try{
      await page.setViewportSize({width:390,height:844})
      await snap(item,'library',390)
      await page.locator('.corner').first().click()
      await page.getByText('片单还是空的').waitFor()
    }finally{await page.setViewportSize({width:1440,height:920})}
  })
  await ui('前台观看三秒后拖动进度，续播位置与已看时长分开记录',async item=>{
    const updates=[]
    const capture=r=>{if(r.url().endsWith('/videos/1/progress'))updates.push(r.postDataJSON())}
    page.on('request',capture)
    try{
      await page.goto(local('reels',sandbox)+'?flow=resume#/watch/1?fromStart=1')
      const start=Date.now()
      await page.waitForFunction(()=>document.querySelector('.watch-video')?.currentTime>=3.35)
      eq(await page.locator('.watch-video').evaluate(el=>el.playbackRate),1)
      expect(Date.now()-start>=3000,'前台播放时长不足三秒')
      await page.keyboard.press('k')
      await page.locator('.watch-video').evaluate(el=>{el.currentTime=6})
      await page.waitForFunction(()=>document.querySelector('video')?.currentTime>=5.9)
      await page.locator('.watch-nav').getByRole('button',{name:'返回',exact:true}).click()
      await page.locator('a.resume').filter({hasText:'00:06'}).waitFor()
      expect(updates.some(u=>u.positionSec===6&&u.watchedSec>=3&&u.watchedSec<6),'拖动影响了有效观看时长')
      await snap(item,'resume',1440)
      await page.locator('a.resume').click()
      await page.waitForFunction(()=>document.querySelector('video')?.currentTime>=5.9)
    }finally{page.off('request',capture)}
  })
  await ui('浏览器投稿、审片、公开与主动下架',async item=>{
    const title='露营实拍 · '+randomUUID().slice(0,6)
    const mod=await browser.newContext({viewport:{width:1280,height:860}})
    const reviewer=await mod.newPage();reviewer.setDefaultTimeout(10000)
    try{
      const login=await mod.request.post(local('reels',sandbox)+'api/login',{data:{username:'reviewer',password:'Demo@2026'}})
      eq(login.status(),200)
      // Registration above used context.request. Open a fresh document so Vue loads its session.
      await page.goto(local('reels',sandbox)+'?flow=creator#/studio')
      await page.getByText('发布新视频',{exact:true}).first().click()
      await page.locator('input[type=file]').nth(0).setInputFiles('reels/frontend/public/media/reel-04-outdoor.mp4')
      await page.locator('input[type=file]').nth(1).setInputFiles('reels/frontend/public/media/poster-outdoor.jpg')
      await page.locator('#st-title').fill(title)
      await page.locator('#st-cat').selectOption('outdoor')
      await page.locator('.upload-grid input[type=checkbox]').check()
      await page.locator('.upload-grid button[type=submit]').click()
      await page.locator('.work-card').filter({hasText:title}).waitFor({timeout:16000})
      await reviewer.goto(local('reels',sandbox)+'#/review')
      await reviewer.locator('.q-item').filter({hasText:title}).click()
      await reviewer.waitForFunction(()=>document.querySelector('.detail-pane video')?.videoWidth>0)
      await reviewer.screenshot({path:path.join(dir,'studio-review.jpg'),quality:84})
      item.shot='studio-review.jpg'
      const [decision]=await Promise.all([reviewer.waitForResponse(r=>r.url().endsWith('/studio/decision')),reviewer.getByText('通过并公开',{exact:true}).click()])
      eq(decision.status(),200)
      await page.reload()
      const card=page.locator('.work-card').filter({hasText:title})
      await card.getByText('主动下架',{exact:true}).waitFor()
      const [stop]=await Promise.all([page.waitForResponse(r=>r.url().endsWith('/studio/decision')),card.getByText('主动下架',{exact:true}).click()])
      eq(stop.status(),200)
    }finally{await mod.close()}
  })
  await ui('站内隐私面板免输码授权与撤回，访客页面不跳转',async item=>{
    const open=async s=>{
      await page.goto(local(s,sandbox))
      await page.getByText('隐私与推荐设置',{exact:true}).last().click()
      const panel=page.locator('dialog[open]')
      await panel.locator('#body').waitFor()
      eq(await panel.getByText('生成配对码').count(),0)
      return panel
    }
    const target=await open('news')
    const [popup]=await Promise.all([page.waitForEvent('popup'),target.locator('#connect').click()])
    await popup.locator('#approve').click()
    await target.getByText('撤回',{exact:true}).waitFor()
    const confirm=await open('mall')
    await confirm.getByText('撤回',{exact:true}).waitFor()
    await snap(item,'privacy',1440)
    await confirm.getByText('撤回',{exact:true}).click()
    await confirm.getByText('当前没有跨站授权',{exact:true}).waitFor()
    await confirm.getByRole('button',{name:'关闭'}).click()
    expect(page.url().startsWith(local('mall',sandbox)),'离开了商城')
  })
  await ui('浏览器内独立账号双向确认，无需登录广告平台',async()=>{
    const send=async(s,payload)=>{
      const r=await context.request.post(local(s,sandbox)+'api/local/privacy',{data:payload})
      eq(r.status(),200);return r.json()
    }
    for(const target of ['news','reels']){
       const {code}=await send('mall',{action:'issue',target})
       const {items}=await send(target,{action:'claim',code})
       const row=items.find(x=>x.phase==='CLAIMED')
       eq((await send('mall',{action:'confirm',id:row.id})).linked,true)
    }
  })
  await ui('在商城查看耳机并捕获真实上报',async()=>{
    // Force the product to win the race against /me on a real linked session.
    const slowMe=async route=>{
      const response=await route.fetch()
      await page.locator('.prod-name').first().waitFor({timeout:5500})
      await route.fulfill({response})
    }
    await page.route('**/mall/api/me',slowMe)
    try{
      const [r]=await Promise.all([page.waitForResponse(r=>r.url().endsWith('/api/behaviors')),page.goto(local('mall',sandbox)+'?flow=shopper#/product/2')])
      eq(r.status(),200);eq(r.request().postDataJSON().category,'audio')
    }finally{await page.unroute('**/mall/api/me',slowMe)}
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
  await ui('新闻广告原因与隐私入口不触发跳转',async()=>{
    const ad=page.locator('.eco-ad-card').first(),n=context.pages().length
    await ad.locator('.explain-ad').click()
    await ad.getByTestId('ad-why-privacy').click()
    await page.locator('dialog[open]').waitFor()
    await page.keyboard.press('Escape')
    await page.locator('dialog[open]').waitFor({state:'hidden'})
    eq(await ad.getByTestId('ad-why-toggle').getAttribute('aria-expanded'),'false')
    eq(context.pages().length,n)
  })
  await ui('广告点击跳转正确商品并保留来源编号',async()=>{
    const [p]=await Promise.all([context.waitForEvent('page',{timeout:9000}),page.locator('.eco-ad-card .ad-title').first().click()])
    try{
      await p.locator('.prod-name').waitFor({timeout:9000})
      expect(/product\/2\?ad_click_id=\d+/.test(p.url()),'回流地址不符合预期')
    }finally{await p.close()}
  })
  await ui('短视频前三条内容后展示同款耳机',async item=>{
    await page.goto(local('reels',sandbox)+'#/shorts')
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
   expect(perf.errors===0&&perf.p95<=150,line+'。目标为零失败且 P95 不超过 150 ms')
   return line
 })
}
