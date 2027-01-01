// Loaded at /news/sdk.js or /reels/sdk.js
(() => {
  const base = new URL('./api/',document.currentScript.src)
  const post = (path, data, options={}) => fetch(new URL(path,base), {
    method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(data),...options
  })
  // Bind modern events to the slot and request we actually received, not caller-supplied metadata.
  const event = (ad,type) => {
    const source=approved.get(ad.token)
    if(!source)return Promise.resolve()
    return post('ad-events',{token:ad.token,type,slot:source.slot,requestId:source.requestId,
      eventId:crypto.randomUUID?.()||Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('')},
      {keepalive:true}).catch(()=>{})
  }
  const approved = new Map()
  const mounted = new Map()
  const display = ad => {
    if(!mounted.has(ad.token)){
      if(mounted.size>=256)mounted.delete(mounted.keys().next().value)
      mounted.set(ad.token, event(ad,'DISPLAY').then(res=>Boolean(res?.ok)))
    }
    return mounted.get(ad.token)
  }
  // Guest placements use the identical public SDK. Keep the native path for existing
  // signed-in and deep-consent sessions, and for the single-origin developer server.
  let script
  async function configuration(signal) {
    const res=await fetch(new URL('web-config',base),{cache:'no-store',redirect:'error',signal})
    if(res.ok)return res.json()
  }
  // Redeem a one-use reference only at the configured storefront on this host.
  // Cross-site partners use the public SDK and never receive storefront credentials.
  async function automatic(slot) {
    try {
      const signal=AbortSignal.timeout(850)
      const {site,bridge}=await configuration(signal)
      if(!bridge||!['news','reels'].includes(site))return
      const target=new URL(bridge)
      if(target.hostname!==location.hostname||target.protocol!==location.protocol||
        (!window.isSecureContext&&location.protocol!=='https:')||
        target.href!==target.origin+'/mall/recommend-ticket')return
      const response=await fetch(target,{method:'POST',credentials:'include',redirect:'error',
        cache:'no-store',signal,headers:{'Content-Type':'application/json'},body:JSON.stringify({site,slot})})
      if(!response.ok)return
      const {requestId}=await response.json()
      if(typeof requestId==='string'&&/^[a-f0-9]{64}$/.test(requestId))return requestId
    } catch { /* Delivery remains available without personalization. */ }
  }
  async function web(category) {
    if(location.protocol!=='https:')return null
    try{
      const {site,origin}=await configuration(AbortSignal.timeout(2500))
      if(!origin||!['news','reels'].includes(site)||!origin.startsWith('https://')||new URL(origin).origin!==origin)return null
      if(!script){
        script=new Promise((ready,failed)=>{
          const el=document.createElement('script')
          el.src=origin+'/ads/sdk.js'
          el.async=true
          el.onload=ready
          el.onerror=()=>{el.remove();script=null;failed()}
          document.head.appendChild(el)
        })
      }
      await script
      return {site,category:['sports','outdoor','audio','camera'].includes(category)?category:''}
    }catch{return null}
  }
  window.Eco = {
    web,
    async request(slot,category='') {
      try {
        const ticket=await window.ecoTicket?.()
        const requestId=ticket?undefined:await automatic(slot)
        const res=await post('ad-requests',{ticket,slot,requestId,context:{category}},{signal:AbortSignal.timeout(800)})
        if(res.status!==200)return null
        const ad=await res.json()
        if(typeof ad.url!=='string')return null
        const target=new URL(ad.url,base)
        const local=target.origin===base.origin&&/^\/[a-z][a-z0-9_]*\/#\/product\/[0-9]+\?/.test(ad.url)
        if(!local&&target.protocol!=='https:'&&target.origin!=='http://localhost:18321')return null
        if(target.username||target.password)return null
        if(approved.size>256)approved.delete(approved.keys().next().value)
        approved.set(ad.token,{url:ad.url,slot,requestId:ad.requestId})
        return ad
      } catch { return null }
    },
    observe(el,ad) {
      if(!el||!ad)return ()=>{}
      let timer,seen=false,inside=false,confirmed=false,closed=false
      const cancel=()=>{clearTimeout(timer);timer=null}
      const update=()=>{
        if(!confirmed||closed||!inside||document.hidden||!el.isConnected||seen){cancel();return}
        if(!timer)timer=setTimeout(()=>{
          if(inside&&!document.hidden&&el.isConnected&&!seen&&!closed){
            seen=true;event(ad,'VIEWABLE')
          }
        },1000)
      }
      const observer = new IntersectionObserver(entries=>{
        for(const entry of entries){ inside=entry.isIntersecting&&entry.intersectionRatio>=.5;update() }
      },{threshold:[0,.5,1]})
      display(ad).then(ok=>{confirmed=ok;update()})
      document.addEventListener('visibilitychange',update)
      observer.observe(el)
      return ()=>{closed=true;observer.disconnect();cancel();document.removeEventListener('visibilitychange',update)}
    },
    click(ad){
      if(!ad?.url||approved.get(ad.token)?.url!==ad.url)return
      const tab=window.open('about:blank','_blank')
      if(!tab)return
      tab.opener=null
      const url=ad.url
      Promise.resolve(mounted.get(ad.token)).then(ok=>{
        if(!ok||tab.closed)throw Error('展示未确认或已取消')
        return event(ad,'CLICK')
      }).then(async res=>{
        if(res.status!==200)throw Error('点击未确认')
        const reply=await res.json()
        if(!reply.ok&&!reply.duplicate)throw Error('点击未确认')
        if(!tab.closed)tab.location.replace(url)
      }).catch(()=>tab.close())
    }
  }
})()
