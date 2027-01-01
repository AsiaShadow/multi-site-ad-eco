import {randomUUID} from 'node:crypto'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {publisher} from '../examples/publisher.mjs'
import {createCalendar} from '../examples/calendar/server.mjs'
import {sandbox} from './infra.mjs'

export async function portfolio({check,client,admin}){
 const id=randomUUID().slice(0,8),root='g'+id,child='c'+id,user='org'+id
 const make=(site,name)=>({site,name,origin:'https://'+site+'.example.org',mediaType:'生活社区',creativeFormat:'STANDARD',note:'本地联调测试'})
 const account={username:user,password:'Demo@2026'}
 const guest=client('ads'),owner=client('ads')
 const decision=(id,status='APPROVED',extra={})=>admin.request('console/site-review',{id,status,verified:true,...extra})
 const board=(c=owner,site='')=>c.request('console/dashboard?site='+site)
 const freeze=(site,status='FROZEN')=>admin.request('console/member',{site,status})
 const issue=async site=>(await owner.request('console/rotate',{site})).key
 const connection=(site,key,slot)=>publisher({base:sandbox,site,key,slot,timeout:6000})
 const request='console/site-request'
 const opened=[]
 try{
  const rootReady=await check('第三方自助申请、人工核验、驳回重提、凭回执查询',async()=>{
    const form={...make(root,'山海社区'),...account}
    for(const origin of ['https://bad.example.org/post','http://bad.example.org','https://bad.example.org:65536']){
      await guest.request('console/onboard',{...form,origin},400)
    }
    const first=await guest.request('console/onboard',form)
    assert.ok(first.receipt&&first.challenge!==first.receipt)
    await guest.request('console/site-track',{receipt:first.challenge},404)
    await guest.request('console/site-review',{id:first.id,status:'APPROVED'},401)
    await admin.request('console/site-review',{id:first.id,status:'APPROVED'},400)
    await decision(first.id,'REJECTED',{reason:'补充说明'})
    const track=receipt=>guest.request('console/site-track',{receipt})
    assert.equal((await track(first.receipt)).reason,'补充说明')
    const res=await guest.request('console/onboard',{...form,receipt:first.receipt})
    await decision(res.id);opened.push(root)
    assert.equal((await track(res.receipt)).status,'APPROVED')
    assert.equal((await owner.login(user)).role,'PUBLISHER')
    assert.equal((await board()).manager,true)
  })
  if(!rootReady)return
  const approved=await check('主站添加子站、重复域名拒绝、并发审批只生效一次',async()=>{
    const form={...make(child,'山海日历'),publisher:'news',creativeFormat:'VERTICAL'}
    await owner.request(request,{...form,origin:'https://'+root+'.example.org:443/'},400)
    const {id}=await owner.request(request,form)
    await owner.request(request,form,400)
    await owner.request('console/site-review',{id,status:'APPROVED',verified:true},403)
    const attempts=await Promise.allSettled([decision(id),decision(id)])
    assert.equal(attempts.filter(r=>r.status==='fulfilled').length,1);opened.push(child)
    assert.match(attempts.find(r=>r.status==='rejected').reason.message,/409/)
    const all=await board()
    assert.deepEqual(all.directory.map(x=>x.site).sort(),[root,child].sort())
    assert.equal(all.directory.find(x=>x.site===child).publisher,root)
    assert.ok(all.directory.every(x=>!('key_hash' in x)))
    assert.equal(all.slots.length,2)
    await owner.request('console/rotate',{site:'news'},403)
    await owner.request('console/slot',{site:'news',code:'NEWS_FEED'},403)
  })
  if(!approved)return
  await check('单站运营、机构授权与撤销后的权限隔离',async()=>{
    for(const orgAccess of [false,true]){
      const u=client('ads'),username=(orgAccess?'leader':'staff')+id
      await u.request('console/enroll',{username,site:root,note:'运营岗',password:'Demo@2026'})
      const application=(await board(admin)).applications.find(a=>a.username===username)
      const approve=(status)=>admin.request('console/application',{id:application.id,status,orgAccess,reason:'验收结束'})
      await approve('APPROVED')
      await u.login(username)
      const scope=await board(u,child)
      assert.equal(scope.manager,orgAccess)
      assert.equal(scope.directory.length,orgAccess?2:1)
      assert.ok(scope.slots.every(x=>x.site===(orgAccess?child:root)))
      if(!orgAccess){
        await u.request('console/rotate',{site:root},403)
        await u.request('console/slot',{site:child,code:'QA_TEST'},403)
        await u.request(request,make('deny'+id,'拒绝'),403)
      }
      await approve('REVOKED')
      await u.request('console/dashboard',undefined,401)
    }
  })
  const key=await issue(child),slot=child.toUpperCase()+'_FEED',sdk=connection(child,key)
  await check('非计费联调、站点与广告位绑定、凭证轮换即时失效',async()=>{
    const parent=await issue(root)
    await assert.rejects(connection(child,parent).check(),{status:403})
    await assert.rejects(connection(root,parent,slot).check(),{status:400})
    const old=connection(root,parent)
    await issue(root)
    await assert.rejects(old.check(),{status:403})
    assert.equal((await sdk.check()).format,'VERTICAL')
    const scoped=await board(owner,child)
    assert.equal(scoped.ledger.length+scoped.stats.length,0)
    assert.ok(scoped.directory.find(r=>r.site===child).checkedAt)
    await owner.request('console/slot',{site:child,code:slot})
    await assert.rejects(sdk.check(),{status:400})
    await owner.request('console/slot',{site:child,code:slot})
    assert.equal(await sdk.request('audio'),null,'重新启用后须先联调')
    assert.equal((await sdk.check()).format,'VERTICAL')
  })
  await check('独立活动日历使用真实服务端适配器请求广告并回传事件',async()=>{
    const server=createCalendar({site:child,key,base:sandbox,port:0})
    server.listen(0,'127.0.0.1')
    await once(server,'listening')
    try{
      const origin='http://127.0.0.1:'+server.address().port
      const call=(path,token='')=>fetch(origin+path,{method:'POST',headers:{origin,'x-receipt':token}})
      const r=await call('/promotion')
      assert.equal(r.status,200)
      const item=await r.json()
      assert.ok(item.title&&item.token&&!JSON.stringify(item).includes(key))
      assert.equal((await call('/event/DISPLAY',item.token)).status,204)
      assert.equal((await call('/event/CLICK',item.token)).status,204)
      assert.equal((await call('/event/CLICK',item.token)).status,204)
      assert.equal((await call('/event/CLICK',randomUUID())).status,403)
    }finally{server.close()}
  })
  await check('多站汇总、分站筛选和冻结继承',async()=>{
    const all=await board(),one=await board(owner,child),zero=await board(owner,root)
    assert.ok(one.stats.length&&one.stats.every(r=>r.site===child))
    assert.equal(zero.stats.length,0)
    assert.equal(one.balance,0)
    assert.equal(all.balance,zero.balance)
    assert.ok(zero.balance>0)
    assert.equal(all.balance,one.balance+zero.balance)
    assert.deepEqual(all.ledger,one.ledger)
    assert.ok(all.ledger.every(r=>r.site===child&&r.amount===undefined))
    await freeze(root)
    try{
      await assert.rejects(sdk.check(),{status:403})
      assert.equal(await sdk.request('audio'),null)
      assert.ok(!(await guest.request('console/organizations')).items.some(r=>r.site===child))
    }finally{await freeze(root,'ACTIVE')}
    assert.equal((await sdk.check()).site,child)
  })
 }finally{for(const site of opened.reverse())await freeze(site)}
}
