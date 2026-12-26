import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
const base='http://localhost:18281'
function client(site){
 const cookies=new Map()
 const request=async(path,body,code=200)=>{
  const h={'cookie':[...cookies].map(([k,v])=>k+'='+v).join('; ')}
  if(body)h['Content-Type']='application/json'
  const r=await fetch(base+'/'+site+'/api/'+path,{headers:h,method:body?'POST':'GET',body:body?JSON.stringify(body):undefined,redirect:'manual'})
  for(let c of r.headers.getSetCookie()){
    const [k,v]=c.split(';')[0].split('=')
    if(v)cookies.set(k,v);else cookies.delete(k)
  }
  const s=await r.text()
  if(code)assert.equal(r.status,code,site+' '+path+' '+s.slice(0,180))
  return r.status===302?new URL(r.headers.get('Location'),base):s?JSON.parse(s):null
 }
 return {request,cookies,login:(username,auto=false)=>request('login',{username,password:'Demo@2026',auto,remember:true})}
}
test('Four independent sessions, remembered device rotation and logout',async()=>{
 for(const site of ['mall','ads','news','reels']){
  const c=client(site)
  await c.login('user',true)
  const cookie=c.cookies.get('device_'+site)
  assert.ok(cookie)
  c.cookies.delete('JSESSIONID')
  assert.equal((await c.request('me')).username,'user')
  assert.notEqual(c.cookies.get('device_'+site),cookie)
  const old=c.cookies.get('device_'+site)
  await c.request('logout',{})
  c.cookies.set('device_'+site,old)
  assert.equal((await c.request('me')).id,0)
  await c.login('user')
  c.cookies.delete('JSESSIONID')
  assert.equal((await c.request('me')).remembered,'user')
  assert.equal((await c.request('resume',{})).username,'user')
  await c.request('logout',{})
 }
})
test('Role scopes and aggregate fees',async()=>{
 const admin=client('ads'),publisher=client('ads')
 await admin.login('admin')
 const overview=await admin.request('console/dashboard?days=7')
 assert.ok(overview.plans.length>=4)
 for(const row of overview.ledger)assert.equal(row.amount,row.fee+row.income)
 await publisher.login('news')
 const media=await publisher.request('console/dashboard?site=reels')
 assert.ok(media.ledger.every(x=>x.site==='news'&&x.amount===undefined))
 await publisher.request('console/review',{id:1,status:'APPROVED'},403)
 await publisher.request('hub/ad-requests',{slot:'NEWS_FEED'},403)
})
async function link(account,site,local){
 const dest=await local.request('link?back=%23%2F',undefined,302)
 const state=new URLSearchParams(dest.hash.split('?')[1]).get('state')
 const {url}=await account.request('console/authorize',{site,state})
 const cb=url.split('/api/')[1]
 await local.request(cb,undefined,302)
 assert.equal((await local.request('me')).linked,true)
 await local.request(cb,undefined,403)
}
test('Consent, interest switch, two placements, event idempotency',async()=>{
 const u=client('ads'),m=client('mall'),n=client('news'),r=client('reels')
 await u.request('register',{username:'qa'+randomUUID().slice(0,8),password:randomUUID()})
 for(const [site,c] of [['mall',m],['news',n],['reels',r]]){
  await c.request('register',{username:'qa'+randomUUID().slice(0,8),password:randomUUID()})
  await link(u,site,c)
 }
 const view={type:'VIEW',productId:2,category:'audio',eventId:randomUUID()}
 await m.request('behaviors',view)
 await m.request('behaviors',view)
 const nAd=await n.request('ad-requests',{slot:'NEWS_FEED'})
 const rAd=await r.request('ad-requests',{slot:'REELS_CARD'})
 assert.equal(nAd.category,'audio');assert.equal(rAd.category,'audio')
 await r.request('ad-events',{token:nAd.token,type:'CLICK'},403)
 const d=await Promise.all(Array.from({length:10},()=>n.request('ad-events',{token:nAd.token,type:'CLICK'})))
 assert.equal(d.filter(x=>x.charged).length,1)
 await m.request('behaviors',{type:'FAVORITE',productId:3,category:'camera',eventId:randomUUID()})
 const ad=await r.request('ad-requests',{slot:'REELS_CARD'})
 assert.equal(ad.category,'camera')
 await r.request('ad-events',{type:'DISPLAY',token:ad.token})
 await r.request('ad-events',{type:'VIEWABLE',token:ad.token},400)
 await new Promise(resolve=>setTimeout(resolve,1050))
 assert.equal((await r.request('ad-events',{type:'VIEWABLE',token:ad.token})).charged,true)
 assert.equal((await r.request('ad-events',{type:'CLICK',token:ad.token})).charged,false)
 await m.request('unlink',{})
 await m.request('behaviors',view,403)
 await u.request('console/forget',{})
})