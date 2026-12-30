// Loaded at /news/sdk.js or /reels/sdk.js
(() => {
  const base = new URL('./api/',document.currentScript.src)
  const post = (path, data, options={}) => fetch(new URL(path,base), {
    method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(data),...options
  })
  const event = (ad,type) => post('ad-events',{token:ad.token,type},{keepalive:true}).catch(()=>{})
  const approved = new Map()
  window.Eco = {
    async request(slot,category='') {
      try {
        const res=await post('ad-requests',{slot,context:{category}},{signal:AbortSignal.timeout(800)})
        if(res.status!==200)return null
        const ad=await res.json()
        if(typeof ad.url!=='string')return null
        const target=new URL(ad.url,base)
        const local=target.origin===base.origin&&/^\/[a-z][a-z0-9_]*\/#\/product\/[0-9]+\?/.test(ad.url)
        if(!local&&target.protocol!=='https:'&&target.origin!=='http://localhost:18321')return null
        if(target.username||target.password)return null
        if(approved.size>256)approved.delete(approved.keys().next().value)
        approved.set(ad.token,ad.url)
        return ad
      } catch { return null }
    },
    observe(el,ad) {
      if(!el||!ad)return ()=>{}
      let timer,seen=false,inside=false
      const cancel=()=>{clearTimeout(timer);timer=null}
      const update=()=>{
        if(!inside||document.hidden||!el.isConnected||seen){cancel();return}
        if(!timer)timer=setTimeout(()=>{
          if(inside&&!document.hidden&&el.isConnected&&!seen){
            seen=true; event(ad,'VIEWABLE')
          }
        },1000)
      }
      const observer = new IntersectionObserver(entries=>{
        for(const entry of entries){ inside=entry.isIntersecting&&entry.intersectionRatio>=.5;update() }
      },{threshold:[0,.5,1]})
      event(ad,'DISPLAY')
      document.addEventListener('visibilitychange',update)
      observer.observe(el)
      return ()=>{observer.disconnect();cancel();document.removeEventListener('visibilitychange',update)}
    },
    click(ad){
      if(!ad?.url||approved.get(ad.token)!==ad.url)return
      const tab=window.open('about:blank','_blank')
      if(!tab)return
      tab.opener=null
      const url=ad.url
      post('ad-events',{token:ad.token,type:'CLICK'},{keepalive:true}).then(async res=>{
        if(res.status!==200)throw Error('点击未确认')
        const reply=await res.json()
        if(!reply.ok&&!reply.duplicate)throw Error('点击未确认')
        if(!tab.closed)tab.location.replace(url)
      }).catch(()=>tab.close())
    }
  }
})()
