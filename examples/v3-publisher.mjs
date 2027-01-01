// Node.js 22+. Run only on the publisher backend. Never put the keys in browser code.
import {randomUUID} from 'node:crypto'
const {ECO_API,ECO_SITE,ECO_SLOT,ECO_KEY,ECO_ENV='sandbox'}=process.env
if(!ECO_API?.startsWith('https://')||!ECO_SITE||!ECO_SLOT||!ECO_KEY)throw Error('Configure ECO_API, ECO_SITE, ECO_SLOT and ECO_KEY')
export async function call(path,fields={}){
 const r=await fetch(ECO_API+'/v3/'+path,{
   method:'POST',headers:{'X-Site':ECO_SITE,'X-Key':ECO_KEY,'Content-Type':'application/json'},
   body:JSON.stringify({...fields,slot:ECO_SLOT,environment:ECO_ENV}),
   redirect:'error',signal:AbortSignal.timeout(2500)
 })
 if(r.status===204)return null
 if(!r.ok)throw Error(path+' '+r.status)
 return r.json()
}
export async function request(category,requestId=randomUUID()){
 return call('ad-requests',{requestId,context:{category}})
}
export function event(eventToken,type,eventId=randomUUID()){
 return call('ad-events',{eventToken,type,eventId})
}
if(process.argv.includes('--check')){
 const state=await call('check')
 console.log('Slot',state.slot,state.format)
 const ad=await request('audio')
 console.log(ad?ad.creative.title:'No fill')
 if(ad&&ECO_ENV==='sandbox')console.log('Sandbox receipt',await event(ad.eventToken,'DISPLAY'))
}
