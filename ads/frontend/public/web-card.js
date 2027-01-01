/*! AdPulse | The event grant and destination stay in this cross-origin frame. */
;(() => {
  'use strict'
  const {host,site,slot,shop} = document.body.dataset
  if (window === parent || parent !== top || location.origin === host) return
  const link = document.getElementById('ad')
  const close = document.createElement('button')
  const picture = link.querySelector('img')
  let started = false, closed = false, ticket, target
  let inHost = false, inFrame = false, displayed = false, sending = false, counted = false, clicked = false, timer
  const tell = (action,trace) => parent.postMessage({adpulse:1,action,trace},host)
  // A hidden iframe can initially report ratio=1 with a zero-area rectangle.
  // Start observing after the publisher shows it. Resize alone may not cross
  // an IntersectionObserver threshold, so re-sample at the minimum size boundary.
  let cardObserver, sizeObserver
  function monitorCard(){
    if(cardObserver||closed||link.hidden)return
    cardObserver=new IntersectionObserver(entries=>{
      for(const entry of entries){
        const box=entry.boundingClientRect
        inFrame=entry.isIntersecting && entry.intersectionRatio>=.5 && box.width>=140 && box.height>=84
        visibility()
      }
    },{threshold:[0,.5]})
    let largeEnough
    const measure=()=>{
      const box=link.getBoundingClientRect()
      const ok=box.width>=140 && box.height>=84
      if(ok===largeEnough)return
      largeEnough=ok
      inFrame=false
      visibility()
      cardObserver.unobserve(link)
      if(ok)cardObserver.observe(link)
    }
    measure()
    if(window.ResizeObserver){
      sizeObserver=new ResizeObserver(measure)
      sizeObserver.observe(link)
    }else if(!largeEnough)cardObserver.observe(link)
  }
  const eligible = () => !closed && !document.hidden && inHost && inFrame && !link.hidden
  const stop = (action,trace) => {
    if (closed) return
    closed = true
    cardObserver?.disconnect()
    sizeObserver?.disconnect()
    clearTimeout(timer)
    link.hidden = true
    link.removeAttribute('href')
    close.remove()
    control.remove()
    tell(action,trace)
  }
  async function post(route,body) {
    const control = new AbortController()
    const handle = setTimeout(() => control.abort(),7000)
    try {
      const res = await fetch('/ads/web/'+route,{
        method:'POST', credentials:route==='event'?'omit':'include', redirect:'error', cache:'no-store',
        headers:{'Content-Type':'application/json'}, signal:control.signal,
        body:JSON.stringify({site,slot,...body})
      })
      const trace = res.headers.get('X-Trace-Id')
      if (!res.ok || res.status === 204) throw Object.assign(new Error(),{status:res.status,trace})
      return {value:await res.json(),trace}
    } finally { clearTimeout(handle) }
  }
  function failure(e) {
    stop(({204:'empty',403:'blocked',429:'limited'})[e.status] || 'failed',e.trace)
  }
  async function event(type) {
    const {value,trace} = await post('event',{event:ticket,type})
    if (value.accepted !== true) throw new Error()
    tell(type.toLowerCase(),trace)
  }
  async function visibility() {
    clearTimeout(timer)
    if (!eligible() || sending || counted) return
    if (!displayed) {
      sending = true
      try {
        // Decoding in a hidden cross-site frame can stall indefinitely. Only ask
        // for pixels once the parent and the card have both entered the viewport.
        if (typeof picture.decode === 'function') await picture.decode()
        if (!eligible()) return
        if (!picture.complete || !picture.naturalWidth || !picture.naturalHeight) throw new Error()
        await event('DISPLAY')
        if (closed) return
        displayed = true
        link.href = target
        link.removeAttribute('aria-disabled')
      } catch (e) { failure(e); return }
      finally { sending = false }
    }
    // Start afresh after visibility changes and only after the server acknowledged DISPLAY.
    if (eligible()) timer = setTimeout(async () => {
      if (!eligible() || counted || sending) return
      sending = true
      try { await event('VIEWABLE'); counted = true }
      catch (e) { failure(e) }
      finally { sending = false }
    },1100)
  }
  function address(raw,image) {
    if (image && /^data:image\/(?:png|webp|jpeg);base64,[a-z0-9+/=]+$/i.test(raw)) return raw
    const u = new URL(raw,location.href)
    if (u.username || u.password || (u.protocol !== 'https:' && !(u.protocol === 'http:' && ['127.0.0.1','localhost'].includes(u.hostname)))) throw new Error()
    return u.href
  }
  const control = document.createElement('button')
  let popup, challenge, active = false, choice = ''
  const hint = text => { link.querySelector('#reason').textContent = text }
  const refresh = value => parent.postMessage({adpulse:1,action:'choice',value},host)
  control.id = 'choice'
  control.type = 'button'
  control.addEventListener('click',async e=>{
    if(!e.isTrusted || closed || !shop) return
    if(active){
      control.disabled=true
      try { await post('forget',choice?{choice,event:ticket}:{event:ticket}); refresh('') }
      catch { control.disabled=false; hint('未能撤回，请重试或前往商城管理') }
      return
    }
    if(popup&&!popup.closed){popup.focus();return}
    challenge = Array.from(crypto.getRandomValues(new Uint8Array(32)),v=>v.toString(16).padStart(2,'0')).join('')
    popup = window.open(shop+'/mall/recommend.html#'+site,'_blank','popup,width=540,height=720')
    if(!popup) hint('请允许打开星选商城确认窗口')
  })
  window.addEventListener('message',async e=>{
    if(closed || !popup || e.source!==popup || e.origin!==shop || e.data?.site!==site) return
    if(e.data.type==='shop-ready'){
      popup.postMessage({type:'ad-request',site,host,challenge},shop)
    } else if(e.data.type==='shop-grant' && e.data.challenge===challenge){
      const page=popup
      popup=null
      try {
        const {value}=await post('redeem',{code:e.data.code,challenge})
        page.postMessage({type:'ad-done',site,challenge},shop)
        refresh(value.choice)
      } catch { hint('确认已过期，请重新授权') }
    }
  })
  async function start(pass,stored) {
    choice=/^[a-f0-9]{64}$/.test(stored)?stored:''
    const {value:card,trace} = await post('fill',choice?{pass,choice}:{pass})
    active=card.authorized===true
    if(choice&&!active){ choice='';tell('expired-choice') }
    control.textContent=active?'撤回推荐':'商品推荐'
    control.title=active?'撤回本站的商城商品授权':'选择是否使用星选商城最近浏览的商品'
    ticket = card.event
    target = address(card.url,false)
    if (!/^[0-9a-f]{64}$/.test(ticket)) throw new Error()
    link.querySelector('strong').textContent = card.title
    link.querySelector('#brand').textContent = card.brand
    link.querySelector('#reason').textContent = card.reason
    // The load event works before the host iframe is displayed. Keep the SDK's
    // startup deadline active until this image has loaded with valid dimensions.
    const image = address(card.image,true)
    await new Promise((resolve,reject) => {
      const finish = () => {
        picture.onload = picture.onerror = null
        if (picture.complete && picture.naturalWidth && picture.naturalHeight) resolve()
        else reject(new Error())
      }
      picture.onload = finish
      picture.onerror = finish
      picture.loading = 'eager'
      picture.src = image
      if (picture.complete) finish()
    })
    if (closed) return
    close.type = 'button'
    close.setAttribute('aria-label','关闭广告')
    close.textContent = '×'
    close.addEventListener('click',() => stop('closed'))
    document.body.append(close)
    if(shop) document.body.append(control)
    link.hidden = false
    tell('rendered',trace)
    if (inHost) monitorCard()
    document.addEventListener('visibilitychange',visibility)
  }
  link.addEventListener('click',async e => {
    e.preventDefault()
    if (!e.isTrusted || e.button !== 0 || !displayed || !eligible() || clicked) return
    clicked = true
    // Open synchronously for popup policies. Navigate only after server-side landing verification.
    const popup = window.open('about:blank','_blank')
    if (!popup) {
      link.querySelector('#reason').textContent = '请允许此页面打开新窗口'
      clicked = false
      tell('click-failed')
      return
    }
    popup.opener = null
    try {
      await event('CLICK')
      if (!popup.closed) popup.location.replace(target)
      clicked = false
    } catch (err) {
      if (!popup.closed) popup.close()
      clicked = false
      if (err.status === 403 || err.status === 429) failure(err)
      else {
        link.querySelector('#reason').textContent = '打开失败，请稍后重试'
        tell('click-failed',err.trace)
      }
    }
  })
  link.addEventListener('auxclick',e => e.preventDefault())
  window.addEventListener('message',e => {
    if (closed || e.source !== parent || e.origin !== host || e.data?.adpulse !== 1) return
    if (e.data.action === 'start' && !started && /^[a-f0-9]{64}$/.test(e.data.pass)) {
      started = true
      start(e.data.pass,e.data.choice).catch(failure)
    } else if (started && e.data.action === 'viewport' && inHost !== (e.data.shown === true)) {
      inHost = e.data.shown === true
      if (inHost) monitorCard()
      visibility()
    }
  })
  tell('ready')
})()
