// Loaded at /news/sdk.js or /reels/sdk.js
(() => {
  const base = new URL('./api/',document.currentScript.src)
  const post = (path, data, options={}) => fetch(new URL(path,base), {
    method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(data),...options
  })
  const event = (ad,type) => post('ad-events',{token:ad.token,type},{keepalive:true}).catch(()=>{})
  window.Eco = {
    async request(slot) {
      try {
        const res=await post('ad-requests',{slot},{signal:AbortSignal.timeout(800)})
        return res.status===200 ? await res.json() : null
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
      if(!ad?.url?.startsWith('/mall/#/product/'))return
      event(ad,'CLICK')
      window.open(ad.url,'_blank','noopener,noreferrer')
    }
  }
})()