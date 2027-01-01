import fs from 'node:fs'
import {createServer} from 'node:http'
import {once} from 'node:events'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {sandbox} from './infra.mjs'

export async function pair(shop,medium) {
  const {code}=await shop.request('local/privacy',{action:'issue',target:medium.s})
  const claimed=await medium.request('local/privacy',{action:'claim',code})
  const id=claimed.items.find(x=>x.phase==='CLAIMED').id
  assert.equal(claimed.linked,false)
  await medium.request('local/privacy',{action:'claim',code},403)
  assert.equal((await shop.request('local/privacy',{action:'confirm',id})).linked,true)
  return id
}

export async function features({check,client,admin,shopper,reader,fan}){
  await check('工作台拒绝普通注册、旧账号和旧授权入口',async()=>{
    const ads=client('ads')
    await ads.request('register',{username:'blocked',password:'Demo@2026'},403)
    const response=await fetch(sandbox+'/ads/api/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'user',password:'Demo@2026'})})
    assert.ok([401,403].includes(response.status))
    await shopper.request('link',undefined,404)
    await admin.request('console/authorize',{},404)
  })
  for(const c of [shopper,reader,fan])await check(c.s+' · 历史、跨账号隔离、暂停和删除',async()=>{
    const history=body=>c.request('local/history',body)
    const write=()=>c.s==='reels'?c.request('local/videos/1/progress',{positionSec:4}):history({action:'visit',id:1,position:43})
    await write();await write()
    let {items}=await history()
    assert.equal(items.length,1)
    assert.equal(items[0].available,true)
    if(c.s==='mall'){
      assert.equal(items[0].visits,2)
      assert.ok(items[0].price>0)
      assert.equal(items[0].lastPrice,items[0].price)
    }
    assert.equal(items[0].position,c.s==='mall'?0:c.s==='news'?43:4)
    const stranger=client(c.s);await stranger.register()
    assert.equal((await stranger.request('local/history')).items.length,0)
    await history({action:'pause',value:true});await history({action:'delete',id:1});await write()
    assert.equal((await history()).items.length,0)
    await history({action:'pause',value:false})
  })
  await check('商城 · 配色与规格数量、差价、库存回滚、价格由服务端计算',async()=>{
    const c=client('mall');await c.register()
    const products=(await c.request('local/products?q='+encodeURIComponent('随行运动水杯'))).data.items
    assert.equal(products.length,10)
    const p=products.find(x=>x.stock>0)
    const group=JSON.parse((await c.request('local/products/'+p.id)).data.specsJson)[0]
    const variant=group.options[1]
    const add={productId:p.id,specLabel:group.name+':'+group.values[1],quantity:2,priceCents:1}
    const cart=(await c.request('local/cart',add)).data
    assert.equal(cart.totalCents,2*(p.priceCents+100*variant.extra))
    assert.equal(cart.items[0].stock,variant.stock)
    await c.request('local/cart',{...add,quantity:variant.stock},400)
    await c.request('local/cart',{...add,specLabel:'不存在的规格'},400)
    await c.request('local/cart/'+cart.items[0].id,{quantity:variant.stock+1},400,'PUT')
    assert.equal((await c.request('local/cart')).data.totalCount,2)
  })
  await check('资讯 · 四组图解专题各有十篇独立稿件',async()=>{
    const articles=(await reader.request('local/articles')).items
    for(const topic of ['赛道实验室','听感研究所','街角暗房','山野备忘录']){
      const entries=articles.filter(a=>a.tagList.includes(topic))
      assert.equal(new Set(entries.map(x=>x.title)).size,10)
    }
  })
  await check('视频 · 40 条独立短片、16 个系列作者、发现前十作者去重',async()=>{
    const all=(await fan.request('local/videos')).items
    const clips=all.filter(x=>x.videoUrl.includes('/media/motion-'))
    assert.equal(new Set(clips.map(x=>x.videoUrl)).size,40)
    assert.equal(new Set(clips.map(x=>x.creatorHandle)).size,16)
    for(const v of all.slice(0,10))assert.ok(all.slice(0,10).filter(x=>x.creatorHandle===v.creatorHandle).length<=2)
    for(const x of clips){
      const r=await fetch(sandbox+x.videoUrl,{headers:{Range:'bytes=0-255'}})
      assert.equal(r.status,206);assert.ok(Buffer.from(await r.arrayBuffer()).includes('ftyp'))
    }
  })
  await check('购物袋 · 模拟结算只移除所选，跨账号、过期价格和重复提交不改变数据',async()=>{
    const one=client('mall'),two=client('mall'),url='local/cart/simulate'
    await one.register();await two.register()
    const add=async(c,id)=>(await c.request('local/cart',{productId:id,quantity:1})).data.items.find(x=>x.productId===id)
    const a=await add(one,1),b=await add(one,2),c=await add(two,2)
    await one.request(url,{items:[a,c]},409)
    await one.request(url,{items:[a,{...b,priceCents:1}]},409)
    await one.request(url,{items:[a,a]},409)
    assert.equal((await one.request('local/cart')).data.items.length,2)
    assert.equal((await two.request('local/cart')).data.totalCount,1)
    const left=(await one.request(url,{items:[a]})).data
    assert.deepEqual(left.items.map(x=>x.id),[b.id])
    await one.request(url,{items:[a]},409)
  })
  await check('订阅提醒 · 隔离、隐藏、批量已读、重复操作与历史独立',async()=>{
    const u=client('reels'),b=client('reels'),url='local/videos/updates'
    await u.request(url,undefined,401)
    await u.register();await b.register()
    const clips=(await u.request('local/videos')).items
    const first=clips.find(v=>v.videoUrl.includes('motion-01.'))
    const path='local/videos/'+first.id
    for(const c of [u,b])await c.request(path+'/subscribe',{})
    const ids=(await u.request(url)).unread
    assert.ok(ids.includes(first.id)&&ids.length>=2)
    await u.request(path+'/hide',{})
    assert.ok(!(await u.request(url)).unread.includes(first.id))
    await u.request(path+'/hide',{})
    await u.request(url,{ids:[0]},400)
    const read=()=>u.request(url,{ids:[first.id]})
    assert.equal((await read()).unread.length,ids.length-1)
    assert.equal((await read()).unread.length,ids.length-1)
    assert.deepEqual((await u.request('local/history')).items,[])
    assert.deepEqual((await b.request(url)).unread,ids)
    assert.deepEqual((await u.request(url,{ids})).unread,[])
    await b.request(path+'/subscribe',{})
    assert.deepEqual((await b.request(url)).unread,[])
  })
  await check('商品对比保留顺序、去重、限四件并拒绝空选择',async()=>{
    const query='local/products/compare?ids='
    const {data}=await shopper.request(query+'2,1,2,4,3,5')
    assert.deepEqual(data.items.map(i=>i.id),[2,1,4,3])
    await shopper.request(query+'0',undefined,400)
  })
  await check('频道和话题关注可重复操作、按账号保存、与清空阅读历史独立',async()=>{
    const u=client('news'),other=client('news'),path='local/topics'
    await u.request(path,undefined,401)
    await u.register();await other.register()
    for(const topic of ['sports','跑鞋','sports'])await u.request(path,{topic,enabled:true})
    await u.request('local/history',{action:'clear'})
    assert.deepEqual((await u.request(path)).topics.sort(),['sports','跑鞋'])
    assert.deepEqual((await other.request(path)).topics,[])
    assert.deepEqual((await u.request(path,{topic:'sports',enabled:false})).topics,['跑鞋'])
    await u.request(path,{topic:'xx不存在xx',enabled:true},400)
  })
  await check('撤稿仅限编辑，正文、列表、互动、收藏与历史同步，恢复后可读',async()=>{
    const ed=client('news'),u=client('news'),path='local/editor'
    await u.register()
    await u.request(path,undefined,403)
    assert.equal((await ed.login('editor')).role,'EDITOR')
    const listing=async()=>(await u.request('local/articles')).items
    const {id}=(await listing()).at(-1)
    const article='local/articles/'+id
    await u.request(path,{id,withdrawn:true},403)
    await u.request(article+'/bookmark',{})
    await u.request('local/history',{action:'visit',id,position:22})
    await ed.request(path,{id,withdrawn:true})
    try{
      await u.request(article,undefined,404)
      await u.request(article+'/like',{},404)
      assert.ok(!(await listing()).some(x=>x.id===id))
      assert.equal((await u.request('local/bookmarks')).items.length,0)
      assert.equal((await u.request('local/history')).items[0].available,false)
    }finally{await ed.request(path,{id,withdrawn:false})}
    assert.equal((await u.request(article)).id,id)
    assert.equal((await u.request('local/bookmarks')).items[0].id,id)
  })
  await check('只有视频账号也能订阅、隐藏、调整推荐并关闭个性化',async()=>{
    const v=client('reels');await v.register()
    const page=async()=>(await v.request('local/videos')).items
    const target=(await page()).find(x=>x.category==='camera')
    await v.request('local/videos/'+target.id+'/progress',{positionSec:target.durationSec})
    await v.request('local/videos/'+target.id+'/bookmark',{})
    assert.equal((await page())[0].category,'camera')
    const cmd=action=>v.request('local/videos/'+target.id+'/'+action,{})
    assert.equal((await cmd('subscribe')).subscribed,true)
    assert.equal((await page()).find(x=>x.id===target.id).subscribed,true)
    await cmd('hide');assert.ok(!(await page()).some(x=>x.id===target.id));await cmd('hide')
    await v.request('local/history',{action:'personalize',value:false})
    assert.ok((await page()).every(x=>x.reason==='近期精选'))
    const ad=()=>v.request('ad-requests',{slot:'REELS_CARD',context:{category:'audio'}})
    assert.equal((await ad()).matchType,'CONTEXT')
    await v.request('local/privacy',{action:'interest',value:true})
    assert.equal((await ad()).matchType,'SITE_INTEREST')
  })
  await check('稍后观看支持幂等写入、账号隔离与移除，收藏互不影响',async()=>{
    const guest=client('reels'),other=client('reels'),fan=client('reels')
    await other.register();await fan.register()
    const path='local/videos/4/later'
    await guest.request(path,{enabled:true},401)
    const ids=async(c,key='later')=>(await c.request('local/videos?list='+key)).items.map(x=>x.id)
    await Promise.all([true,true].map(enabled=>fan.request(path,{enabled})))
    assert.deepEqual(await ids(fan),[4]);assert.deepEqual(await ids(other),[])
    await fan.request('local/videos/4/bookmark',{})
    await fan.request(path,{enabled:false})
    assert.deepEqual(await ids(fan),[]);assert.deepEqual(await ids(fan,'saved'),[4])
    await fan.request('local/videos/4/bookmark',{})
  })
  await check('草稿跨会话同步、访问隔离和删除',async()=>{
    const device=client('reels'),another=client('reels'),url='local/studio/drafts'
    const account={username:'dr'+randomUUID().slice(0,8),password:'Demo@2026'}
    await device.request('register',account);await another.login(account.username)
    const {id}=await device.request(url,{title:'我的云端草稿',category:'sports',original:true})
    assert.ok(id>0)
    await fan.request(url,{id,title:'非本人修改'},404)
    assert.ok(!(await fan.request(url)).items.some(x=>x.id===id))
    assert.equal((await another.request(url)).items[0].title,'我的云端草稿')
    await another.request(url+'/delete',{id})
    assert.equal((await device.request(url)).items.length,0)
  })
  await check('真实 MP4 送审、驳回重提、并发审核、分段播放和下架',async()=>{
    const mod=client('reels');assert.equal((await mod.login('reviewer')).role,'ADMIN')
    const route='local/studio'
    const upload=async(row,fake=false)=>{
      const form=new FormData()
      for(const [k,v] of Object.entries({title:'逆光拍摄 QA',description:'拍摄经验',category:'camera',original:true,tags:'测试',durationSec:1,...row}))form.append(k,String(v))
      const media='reels/frontend/public/media/'
      form.append('file',new Blob([Buffer.isBuffer(fake)?fake:fake?Buffer.alloc(150):fs.readFileSync(media+'reel-01-sports.mp4')],{type:'video/mp4'}),'clip.mp4')
      form.append('cover',new Blob([fs.readFileSync(media+'poster-camera.jpg')],{type:'image/jpeg'}),'cover.jpg')
      const r=await fetch(sandbox+'/reels/api/'+route,{method:'POST',body:form,headers:{cookie:[...fan.cookies].map(x=>x.join('=')).join('; ')}})
      assert.equal(r.status,fake?400:200,await r.text())
    }
    await upload({},true)
    await check('伪装视频编码和超出 15 分钟的真实媒体头均被拒绝',async()=>{
      const clip=fs.readFileSync('reels/frontend/public/media/reel-01-sports.mp4')
      const mvhd=clip.indexOf('mvhd')
      assert.ok(mvhd>0)
      const over=Buffer.from(clip)
      over.writeUInt32BE(over.readUInt32BE(mvhd+16)*901,mvhd+20)
      await upload({},over)
      const bad=Buffer.from(clip)
      const type=bad.indexOf('avc1',bad.indexOf('stsd'))
      assert.ok(type>0)
      bad.write('hvc1',type)
      await upload({},bad)
    })
    await upload({})
    const mine=async()=>(await fan.request(route+'?scope=mine')).items[0]
    const {id,videoUrl,version}=await mine()
    const direct=async(url,status)=>{
      const r=await fetch(sandbox+url,{headers:{Range:'bytes=0-255'}})
      assert.equal(r.status,status)
      if(status===206)assert.equal((await r.arrayBuffer()).byteLength,256)
    }
    const visible=async()=> (await client('reels').request('local/videos?q=QA')).items.some(x=>x.id===id)
    assert.equal(await visible(),false);await direct(videoUrl,404)
    await fan.request(route+'?scope=review',undefined,403)
    await fan.request(route+'/decision',{id,version,action:'approve'},403)
    assert.ok((await mod.request(route+'?scope=review')).items.some(x=>x.id===id))
    await mod.request(route+'/decision',{id,version,action:'reject',reason:'请更改封面'})
    assert.equal((await mine()).reviewNote,'请更改封面')
    const old=await fan.request(route+'/appeals',{id,reason:'原始封面确为本人拍摄'})
    await upload({id,version})
    await mod.request(route+'/appeals/resolve',{appealId:old.appealId,decision:'uphold_restore',reply:'检查旧版申诉冲突'},409)
    assert.equal(await visible(),false)
    const newer=await mine();assert.equal(newer.version,version+1)
    const decision={id,version:newer.version,action:'approve'}
    const results=await Promise.allSettled([1,2].map(()=>mod.request(route+'/decision',decision)))
    assert.equal(results.filter(x=>x.status==='fulfilled').length,1)
    assert.match(results.find(x=>x.status==='rejected').reason.message,/409/)
    assert.equal(await visible(),true);await direct(newer.videoUrl,206);await direct(videoUrl,404)
    await check('创作数据 · 可见作品、趋势天数、审核概况和身份隔离',async()=>{
      const analysis=await fan.request(route+'/analytics?days=7')
      assert.equal(analysis.summary.publicWorks,1)
      assert.equal(analysis.daily.length,7)
      assert.ok(analysis.videos.some(x=>Number(x.id)===Number(id)))
      const audience=client('reels')
      await audience.register()
      await audience.request('local/videos/'+id+'/progress',{positionSec:6,watchedSec:3})
      const after=await fan.request(route+'/analytics?days=7')
      assert.equal(Number(after.summary.totalEffectiveWatchSec),Number(analysis.summary.totalEffectiveWatchSec)+3)
      assert.equal(after.summary.uniqueAudience,1)
      assert.equal(after.daily.reduce((n,row)=>n+Number(row.effectiveWatchSec),0),3)
      await mod.request(route+'/review-stats')
      await mod.request(route+'/analytics',undefined,403)
      await fan.request(route+'/review-stats',undefined,403)
    })
    await mod.request(route+'/decision',{...decision,action:'offline',reason:'测试完成'})
    assert.equal(await visible(),false);await direct(newer.videoUrl,404)
    return '并发审核仅一次成功，旧版、未审、下架视频均不对外公开'
  })
  await check('带字幕投稿、批量审核冲突、观众举报下架及申诉恢复',async()=>{
    const mod=client('reels'),viewer=client('reels'),author=client('reels')
    await mod.login('reviewer');await viewer.register();await author.register()
    const root='local/studio',media='reels/frontend/public/media/'
    const draft=await author.request(root+'/drafts',{title:'字幕测试'})
    const upload=async(n)=>{
      const data=new FormData()
      for(const [k,val] of Object.entries({title:'字幕联调 '+n,description:'镜头试拍',category:'outdoor',original:true,draftId:draft.id}))data.append(k,String(val))
      data.append('file',new Blob([fs.readFileSync(media+'reel-04-outdoor.mp4')],{type:'video/mp4'}),'take.mp4')
      data.append('cover',new Blob([fs.readFileSync(media+'poster-outdoor.jpg')],{type:'image/jpeg'}),'cover.jpg')
      data.append('caption',new Blob(['WEBVTT\n\n00:00:00.000 --> 00:00:05.000\n山谷里的清晨\n'],{type:'text/vtt'}),'demo.vtt')
      const r=await fetch(sandbox+'/reels/api/'+root,{method:'POST',body:data,headers:{cookie:[...author.cookies].map(a=>a.join('=')).join('; ')}})
      assert.equal(r.status,200,await r.text())
    }
    await upload(1);await upload(2)
    assert.equal((await author.request(root+'/drafts')).items.length,0)
    const works=async()=>(await author.request(root+'?scope=mine')).items
    const items=(await works()).map(({id,version})=>({id,version}))
    assert.equal(items.length,2)
    const {id}=items[0],cap=()=>fetch(sandbox+'/reels/api/'+root+'/captions/'+id)
    assert.equal((await cap()).status,404)
    await viewer.request(root+'/batch-decision',{action:'approve',items},403)
    const batch=await mod.request(root+'/batch-decision',{action:'approve',items:[...items,items[0]]})
    assert.equal(batch.succeeded.length,2);assert.equal(batch.conflicts.length,1)
    const caption=await cap()
    assert.match(caption.headers.get('content-type'),/text\/vtt/);assert.match(await caption.text(),/山谷里的清晨/)
    const report={id,reason:'测试备注，请复查这段素材'}
    await client('reels').request(root+'/report',report,401)
    await viewer.request(root+'/report',report);await viewer.request(root+'/report',report)
    await viewer.request(root+'/reports',undefined,403)
    const rows=(await mod.request(root+'/reports')).items.filter(r=>r.videoId===id)
    assert.equal(rows.length,1)
    await mod.request(root+'/reports/handle',{reportId:rows[0].id,action:'offline',note:'测试下架'})
    assert.equal((await cap()).status,404)
    const {appealId}=await author.request(root+'/appeals',report)
    await author.request(root+'/appeals',report,409)
    const resolve={appealId,decision:'uphold_restore',reply:'原始文件已复核'}
    await mod.request(root+'/appeals/resolve',resolve)
    await mod.request(root+'/appeals/resolve',resolve,409)
    assert.equal((await cap()).status,200)
    const end=await mod.request(root+'/batch-decision',{action:'offline',reason:'联调结束',items:(await works()).map(({id,version})=>({id,version}))})
    assert.equal(end.succeeded.length,2)
    return '两条真实投稿，重复审核只生效一次，字幕随视频可见性变化'
  })
}

export async function seats({check,client,admin}){
  await check('机构席位申请、审批、角色隔离及撤回',async()=>{
    const staff=client('ads'),username='seat'+randomUUID().slice(0,8),password='Demo@2026'
    const form={username,password,site:'news',note:'测试席位'}
    await staff.request('console/enroll',form)
    await staff.request('login',form,403)
    await staff.request('console/enroll',form,409)
    const {id}=(await admin.request('console/dashboard')).applications.find(x=>x.username===username)
    await admin.request('console/application',{id,status:'APPROVED'})
    assert.equal((await staff.login(username)).role,'PUBLISHER')
    assert.equal((await staff.request('console/dashboard')).owner.site,'news')
    await staff.request('console/review',{id:1,status:'APPROVED'},403)
    await admin.request('console/application',{id,status:'REVOKED',reason:'测试结束'})
    await staff.request('console/dashboard',undefined,401)
  })
}

export async function external({check,admin,buyer,client}){
  await check('无用户库媒体与独立广告主接入、落地页核准、独立结算和密钥轮换',async()=>{
    const site='p'+randomUUID().slice(0,8),advertiser='qacourse'
    const add=(site,kind,name)=>admin.request('console/partner',{site,name,kind,mediaType:'活动日历',origin:'https://'+site+'.example.org'})
    const pub=await add(site,'PUBLISHER','活动日历 QA')
    const origin='http://localhost:18321'
    const existing=(await admin.request('console/dashboard')).members.find(x=>x.site===advertiser)
    let adv
    if(existing){
      assert.equal(existing.origin,origin)
      await admin.request('console/member',{site:advertiser,status:'ACTIVE'})
      adv={site:advertiser,...await admin.request('console/rotate',{site:advertiser})}
    }else adv=await admin.request('console/partner',{site:advertiser,name:'报名页 QA',kind:'ADVERTISER',origin})
    const hub=async(partner,path,data,code=200)=>{
      const r=await fetch(sandbox+'/ads/api/hub/'+path,{method:'POST',headers:{'Content-Type':'application/json','X-Site':partner.site,'X-Key':partner.key},body:JSON.stringify(data)})
      assert.equal(r.status,code)
      if(code===200)return r.json()
    }
    const form={requestId:randomUUID(),productId:2,category:'audio',title:'报名参加听音会',image:'/mall/images/prod-2-headphone.jpg',reelsImage:'/mall/images/prod-3-camera.jpg',media:site,mode:'CPC',price:.5,budget:1,daily:1}
    const landing=origin+'/signup'
    let redirect=false
    const fixture=createServer((req,res)=>{
      if(redirect||req.url!=='/signup')res.writeHead(302,{location:'https://redirect.invalid/'})
      res.end('QA course')
    })
    fixture.listen(18321,'127.0.0.1')
    const resource=async(method,path,data,code=200,partner=adv)=>{
      const response=await fetch(sandbox+'/ads/api/'+(path.startsWith('v3/')?path:'v2/'+path),{method,headers:{'Content-Type':'application/json','X-Site':partner.site,'X-Key':partner.key},body:JSON.stringify(data)})
      const result=await response.json()
      assert.equal(response.status,code,result.error)
      return result
    }
    try{
      await once(fixture,'listening')
      await check('第三方按机构类型审批，发布商无法越权访问其他站点和广告主功能',async()=>{
        const orgs=(await client('ads').request('console/organizations')).items
        assert.equal(orgs.find(x=>x.site===site).mediaType,'活动日历')
        for(const [org,role] of [[site,'PUBLISHER'],[advertiser,'ADVERTISER']]){
          const u=client('ads'),username='qa'+org+site
          await u.request('console/enroll',{username,site:org,password:'Demo@2026',note:'测试机构操作员'})
          const {id}=(await admin.request('console/dashboard')).applications.find(a=>a.username===username)
          await admin.request('console/application',{id,status:'APPROVED'})
          assert.equal((await u.login(username)).role,role)
          const board=await u.request('console/dashboard?site=news')
          assert.equal(board.owner.site,org)
          if(role==='PUBLISHER'){
            assert.deepEqual(board.directory.map(x=>x.site),[site])
            assert.ok(board.slots.length&&board.slots.every(x=>x.site===site))
            await u.request('console/create',form,403)
            await u.request('console/slot',{code:'NEWS_FEED'},400)
          }else await u.request('console/slot',{code:'NEWS_FEED'},403)
          await admin.request('console/application',{id,status:'REVOKED',reason:'结束测试'})
        }
      })
      await admin.request('console/publisher',{site,mediaType:'城市服务',creativeFormat:'VERTICAL'})
      await hub(adv,'campaigns',{...form,landing},403)
      await resource('POST','v3/catalog',{environment:'live'},403)
      await hub(adv,'check',{})
      await hub(adv,'campaigns',{...form,landing:'https://other.example.org/signup'},400)
      const revision=Date.now()
      const item={title:'听音会',landing,available:true,revision,category:'headsets'}
      const slot=site.toUpperCase()+'_FEED'
      await check('新凭证需联调后方可投放，广告位与站点绑定',async()=>{
        await hub(pub,'ad-requests',{slot},204)
        await hub(pub,'check',{slot})
        await resource('POST','v3/check',{slot,environment:'live'},200,pub)
      })
      await check('版本化外站目录、类目映射、旧版本拒绝和凭证隔离',async()=>{
        await resource('PUT','category-mappings/headsets',{category:'audio',revision})
        assert.equal((await resource('PUT','products/2',item)).category,'audio')
        await resource('PUT','products/2',item)
        await resource('PUT','products/2',{...item,revision:revision-1},409)
        assert.equal((await resource('GET','products')).items[0].productId,2)
        await resource('GET','products',undefined,404,pub)
      })
      await check('广告主不能更换已登记目标，落地页跳转复审失败',async()=>{
        await hub(adv,'campaigns',{...form,landing:landing+'?next=other'},400)
        const bad=await hub(adv,'campaigns',{...form,requestId:randomUUID(),productId:3,landing:origin+'/redirect'})
        await admin.request('console/review',{id:bad.id,status:'APPROVED'},400)
        await admin.request('console/review',{id:bad.id,status:'REJECTED',reason:'非直接地址'})
      })
      const plan=await hub(adv,'campaigns',{...form,landing})
      await admin.request('console/credit',{site:advertiser,amount:2})
      await admin.request('console/review',{id:plan.id,status:'APPROVED'})
      assert.ok(!(await buyer.request('console/dashboard')).plans.some(x=>x.id===plan.id))
      await buyer.request('console/toggle',{id:plan.id},400)
      const before=(await buyer.request('console/dashboard')).owner.balance
      const ad=await hub(pub,'ad-requests',{slot,context:{category:'audio'}})
      assert.equal(ad.url,landing)
      // This is an external origin. A relative /mall/... image would be resolved on the publisher's host.
      assert.equal(ad.image,new URL(form.reelsImage,sandbox).href)
      const asset=await fetch(ad.image,{redirect:'error'})
      assert.equal(asset.status,200)
      assert.match(asset.headers.get('content-type'),/^image\/jpeg/)
      assert.deepEqual(Buffer.from(await asset.arrayBuffer()),fs.readFileSync('mall/frontend/dist'+form.reelsImage.slice(5)))
      assert.equal(ad.matchType,'CONTEXT')
      await check('未知站点之间显式授权、同编号来源隔离、擦除防重放和撤回',async()=>{
        const ref=randomUUID().replaceAll('-','').repeat(2),subject=randomUUID().replaceAll('-','').repeat(2)
        await hub(adv,'privacy',{action:'issue',ref,target:site},403)
        await hub(adv,'check',{})
        for(const id of [advertiser,site])await admin.request('console/partner-privacy',{site:id,enabled:true})
        const {code}=await hub(adv,'privacy',{action:'issue',ref,target:site})
        const claimed=await hub(pub,'privacy',{action:'claim',ref:subject,code})
        const id=claimed.items[0].id
        await hub(adv,'privacy',{action:'confirm',ref,id})
        const event={subject:ref,productId:2,eventId:randomUUID(),type:'VIEW',occurred:Date.now()}
        assert.equal((await hub(adv,'behaviors',event)).accepted,1)
        const linked=await hub(pub,'ad-requests',{slot,subject})
        assert.equal(linked.matchType,'LINKED_PRODUCT')
        assert.equal(linked.url,landing)
        const live=(p,route,data,code=200)=>resource('POST','v3/'+route,{environment:'live',...data},code,p)
        const viaV3=await live(pub,'ad-requests',{slot,subject,requestId:randomUUID()})
        assert.equal(viaV3.clickUrl,landing)
        assert.match(viaV3.reason,/已授权的商品/)
        await hub(adv,'erase',{subject:ref,items:[2],through:Date.now()})
        assert.equal((await hub(adv,'behaviors',event)).accepted,0)
        assert.equal((await hub(pub,'ad-requests',{slot,subject})).matched,false)
        await hub(pub,'privacy',{action:'revoke',id,ref:subject})
        await hub(pub,'privacy',{action:'claim',ref:subject,code},403)
        const {ticket}=await live(pub,'identity',{subject,action:'start',source:advertiser})
        const connected=await live(adv,'identity',{subject:ref,action:'connect',ticket,target:site})
        assert.equal(connected.linked,true)
        const newEvent={...event,eventId:randomUUID(),occurred:Date.now(),type:'ADD_CART'}
        assert.equal((await live(adv,'behaviors',newEvent)).accepted,1)
        const personalized=await live(pub,'ad-requests',{slot,subject,requestId:randomUUID()})
        assert.match(personalized.reason,/已授权的商品/)
        assert.equal(personalized.clickUrl,landing)
        await live(adv,'identity',{subject:ref,action:'revoke',id:connected.items[0].id})
        assert.equal((await live(adv,'behaviors',newEvent)).accepted,0)
      })
      const click={token:ad.token,type:'CLICK'}
      await hub(pub,'ad-events',click,400)
      await hub(pub,'ad-events',{token:ad.token,type:'DISPLAY'})
      await check('已审批地址后来跳转，点击不入账',async()=>{
        redirect=true
        try{await hub(pub,'ad-events',click,400)}finally{redirect=false}
      })
      await admin.request('console/publisher',{site,mediaType:'城市服务',creativeFormat:'VERTICAL',share:65})
      assert.equal((await hub(pub,'ad-events',click)).charged,true)
      assert.equal((await hub(pub,'ad-events',click)).duplicate,true)
      assert.equal((await buyer.request('console/dashboard')).owner.balance,before)
      const balance=(await admin.request('console/dashboard')).members.find(x=>x.site===advertiser).balance
      assert.equal(balance,(existing?.balance||0)+1500000)
      await check('计费按广告请求时的付款机构、单价和分成版本结算',async()=>{
        const bill=(await admin.request('console/dashboard')).ledger.find(x=>x.request_id===ad.requestId)
        assert.equal(bill.payer,advertiser);assert.equal(bill.payee,site)
        assert.equal(bill.share_pct,80);assert.equal(bill.share_version,1)
        assert.equal(bill.income,400000);assert.equal(bill.unit_cost,500000)
      })
      await check('外站商品下架，关联计划停投，重新上架仍须重新送审',async()=>{
        await resource('PUT','products/2',{...item,revision:revision+1,available:false})
        await resource('PUT','products/2',{...item,revision:revision+2})
        assert.equal((await resource('GET','campaigns')).find(p=>p.id===plan.id).status,'PAUSED')
      })
      const rotated=await admin.request('console/rotate',{site})
      await hub(pub,'ad-requests',{slot},403)
      await admin.request('console/member',{site,status:'FROZEN'})
      await hub({site,key:rotated.key},'ad-requests',{slot},204)
    }finally{
      fixture.close()
      for(const key of [advertiser,site])await admin.request('console/member',{site:key,status:'FROZEN'})
    }
  })
}
