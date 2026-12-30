// Server only. No browser secrets or third-party cookies.
import {pathToFileURL} from 'node:url'

export function publisher({site,key,base='http://localhost:18280',slot,timeout=2500}){
  if(!/^[a-z][a-z0-9_]{1,11}$/.test(site||'')||!key)throw Error('请在服务端设置 AD_SITE 与 AD_KEY')
  const server=new URL(base)
  if(server.username||server.password||server.origin!==base||!(server.protocol==='https:'||
      (server.protocol==='http:'&&['localhost','127.0.0.1'].includes(server.hostname))))throw Error('平台地址必须为 HTTPS 源地址或本机服务')
  slot=slot||site.toUpperCase()+'_FEED'
  if(!/^[A-Z0-9_]{3,32}$/.test(slot))throw Error('广告位编号格式有误')
  async function call(path,data){
    const res=await fetch(base+'/ads/api/hub/'+path,{
      method:'POST',redirect:'error',signal:AbortSignal.timeout(timeout),
      headers:{'Content-Type':'application/json','X-Site':site,'X-Key':key},
      body:JSON.stringify(data)
    })
    if(res.status===204)return null
    if(!res.ok)throw Object.assign(new Error('请求失败 HTTP '+res.status+(res.status===403?'，请检查站点、凭证和冻结状态':res.status===400?'，请核对广告位和参数':'')),{status:res.status})
    return res.json()
  }
  return {
    check:()=>call('check',{slot}),
    request:(category)=>call('ad-requests',{slot,context:{category}}),
    report:(token,type)=>{
      if(!['DISPLAY','VIEWABLE','CLICK'].includes(type)||!token)throw Error('缺少回执或事件类型无效')
      return call('ad-events',{token,type})
    }
  }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  try{
    const client=publisher({site:process.env.AD_SITE,key:process.env.AD_KEY,slot:process.env.AD_SLOT,base:process.env.AD_BASE})
    console.log('非计费联调通过',await client.check())
  }catch(e){console.error('联调失败',e.message);process.exitCode=1}
}
