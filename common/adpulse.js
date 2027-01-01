// AdPulse Web • v4. Preview: registered origin → sandbox. Live: same-origin adapter only.
// No keys, cookies, account data or third-party identifiers are read by this component.
;(() => {
  'use strict'
  const tag=document.currentScript
  if(!tag || tag.dataset.loaded) return
  tag.dataset.loaded='1'
  const {site,slot,category='',endpoint='',layout='auto'}=tag.dataset
  const base=new URL(tag.src).origin
  const preview=!endpoint
  const pending=new Set()
  let observer, detach, timer, host, closed=false
  function report(state,extra={}){
    tag.dispatchEvent(new CustomEvent('adpulse:state',{bubbles:true,detail:{slot,state,...extra}}))
  }
  function stop(){
    clearTimeout(timer)
    observer?.disconnect()
    detach?.disconnect()
    document.removeEventListener('visibilitychange',visibility)
    window.removeEventListener('pagehide',stop)
  }
  function hide(why){
    closed=true
    stop()
    pending.forEach(a=>a.abort())
    host?.remove()
    report(why)
  }
  let visible=false, confirmed=false, viewed=false, busy=false
  const uuid=()=>crypto.randomUUID()
  let event
  function visibility(){
    clearTimeout(timer)
    if(viewed || !visible || !confirmed || document.hidden || closed) return
    timer=setTimeout(async()=>{
      if(!host?.isConnected || !visible || document.hidden || closed || viewed)return
      viewed=true
      try{await event('VIEWABLE');report('viewable')}catch{report('unconfirmed',{step:'viewable'})}
      stop()
    },1050)
  }
  const allowedImage=s=>/^data:image\/(?:jpeg|png|webp);base64,[a-z0-9+\/=]+$/i.test(s)||safeUrl(s)
  function safeUrl(value){
    try{
      const u=new URL(value)
      return !u.username&&!u.password&&(u.protocol==='https:'||(location.protocol==='http:'&&u.protocol==='http:'&&['localhost','127.0.0.1'].includes(u.hostname)))
    }catch{return false}
  }
  async function run(){
    if(!/^[a-z][a-z0-9_]{1,11}$/.test(site||'')||!/^[A-Z0-9_]{3,32}$/.test(slot||'')||
       (category && !['sports','audio','camera','outdoor'].includes(category)))throw Error()
    const url=preview ? new URL('/ads/bridge/sandbox',base) : new URL(endpoint,location.origin)
    if(!safeUrl(url)||(!preview && (url.origin!==location.origin||!endpoint.startsWith('/')||url.hash||url.search)))throw Error()
    async function send(data){
      const abort=new AbortController()
      pending.add(abort)
      const timeout=setTimeout(()=>abort.abort(),6500)
      try{
        const response=await fetch(url,{method:'POST',credentials:'omit',referrerPolicy:'strict-origin',
          cache:'no-store',redirect:'error',headers:{'Content-Type':'application/json'},
          body:JSON.stringify({site,slot,...data}),signal:abort.signal})
        const trace=response.headers.get('X-Trace-Id')||''
        if(response.status===204)return null
        if(response.status!==200){report('rejected',{status:response.status,trace});throw Error()}
        return await response.json()
      }finally{clearTimeout(timeout);pending.delete(abort)}
    }
    const ad=await send({requestId:uuid(),...(category?{context:{category}}:{})})
    if(!ad)return hide('empty')
    const sample=preview||ad.preview===true
    if(!ad.creative?.title||!ad.eventToken||!allowedImage(ad.creative.image)||(!sample&&!safeUrl(ad.clickUrl)))throw Error()
    const ids={}
    event=async type=>{
      const body={type,eventToken:ad.eventToken,eventId:ids[type]??=uuid()}
      let result
      try{result=await send(body)}catch(error){
        if(closed||!host?.isConnected||error.name!=='AbortError'&&error.name!=='TypeError')throw error
        result=await send(body)
      }
      if(!result?.accepted)throw Error()
      return result
    }
    host=document.createElement('aside')
    host.setAttribute('aria-label','广告')
    host.style.cssText='display:block;max-width:100%;min-width:0'
    const root=host.attachShadow({mode:'open'})
    root.innerHTML=`<style>
      :host{color-scheme:light;container-type:inline-size}
      *{box-sizing:border-box}
      article{background:#fff;color:#16273e;display:grid;grid-template-columns:clamp(98px,25%,224px) 1fr;align-items:stretch;font:14px/1.5 system-ui,"Microsoft YaHei",sans-serif;border:1px solid #dae3eb;border-radius:16px;overflow:hidden}
      img{width:100%;height:100%;min-height:140px;max-height:244px;object-fit:cover;background:#eaf0f7}
      .content{display:flex;flex-direction:column;justify-content:center;padding:14px 18px 16px;gap:8px;min-width:0}
      .line{display:flex;gap:8px;align-items:center;justify-content:space-between;flex-wrap:wrap}
      small{font-size:12px;color:#516479;overflow-wrap:anywhere}
      b{font-size:clamp(16px,4cqw,22px);line-height:1.38;overflow-wrap:anywhere}
      a,button{font:inherit;cursor:pointer;line-height:1.5;display:inline-block;background:none;border:none;color:inherit;padding:0;text-decoration:none}
      .cta{background:#1c4bb8;color:white;border-radius:20px;font-weight:600;padding:8px 18px;text-align:center}
      .cta[aria-disabled=true],button:disabled{opacity:.55;cursor:wait;pointer-events:none}
      .x{font-size:18px;border-radius:9px;width:30px;height:30px;background:#f2f5f9}
      .why{color:#526479;font-size:12px;padding:5px 0}
      [hidden]{display:none}
      .vertical{grid-template-columns:1fr}.vertical img{max-height:360px;aspect-ratio:4/3}
      @container(max-width:340px){article{grid-template-columns:1fr}img{height:158px}}
      @media(max-width:400px){.content{padding:12px}}
    </style><article><img alt="" referrerpolicy="no-referrer"><div class="content"><div class="line"><small class="brand"></small><button type="button" aria-label="关闭广告" class="x">×</button></div><b></b><div class="line"><span></span><button class="why" aria-expanded="false" type="button">为什么看到此广告</button></div><small class="reason" hidden></small></div></article>`
    const $=sel=>root.querySelector(sel)
    if(layout==='vertical')$('article').className='vertical'
    $('.brand').textContent='广告 · '+(sample?'聚量演示 · 不计费':String(ad.advertiser||'推广'))
    $('b').textContent=ad.creative.title
    $('.reason').textContent=(ad.reason||'普通广告')+'。此组件不读取你的浏览历史。'
    $('.why').onclick=()=>{
      $('.reason').hidden=!$('.reason').hidden
      $('.why').setAttribute('aria-expanded',String(!$('.reason').hidden))
    }
    $('.x').onclick=()=>hide('closed')
    const cta=document.createElement(sample?'button':'a')
    cta.className='cta'
    cta.setAttribute('aria-disabled','true')
    cta.textContent=sample?'测试点击':'查看详情 ↗'
    if(sample){cta.type='button';cta.disabled=true}
    else{cta.rel='noopener noreferrer sponsored';cta.target='_blank'}
    $('span').append(cta)
    cta.onclick=async e=>{
      if(!confirmed||busy||closed||!e.isTrusted){e.preventDefault();return}
      e.preventDefault()
      // Reserve a tab during the gesture. Confirmation must reach the platform before the shop receives the visit.
      const tab=sample?null:window.open('about:blank','_blank')
      if(!sample&&!tab){
        cta.textContent='允许弹窗后重试'
        report('unconfirmed',{step:'popup'})
        return
      }
      busy=true
      cta.textContent=sample?'正在回传…':'正在打开…'
      cta.setAttribute('aria-disabled','true')
      try{
        if(tab){
          tab.opener=null
          const ref=tab.document.createElement('meta')
          ref.name='referrer';ref.content='no-referrer';tab.document.head.append(ref)
          tab.document.title='正在打开商品'
          tab.document.body.textContent='正在确认广告链接…'
        }
        const result=await event('CLICK')
        if(!sample&&!closed&&!tab.closed)tab.location.replace(ad.clickUrl)
        else if(tab&&!tab.closed)tab.close()
        cta.textContent=sample?'点击已回传':'查看详情 ↗'
        report('clicked',{held:!!result.held})
      }catch{
        if(tab&&!tab.closed)tab.close()
        cta.textContent=sample?'重试':'打开失败，重试 ↗'
        report('unconfirmed',{step:'click'})
      }finally{busy=false;cta.removeAttribute('aria-disabled')}
    }
    const img=$('img')
    await new Promise((resolve,reject)=>{
      const id=setTimeout(()=>reject(Error()),9000)
      img.onload=()=>{clearTimeout(id);resolve()}
      img.onerror=()=>{clearTimeout(id);reject(Error())}
      img.src=ad.creative.image
    })
    if(closed||!tag.isConnected)return
    tag.after(host)
    if(!host.isConnected||host.getBoundingClientRect().width===0)return hide('hidden')
    window.addEventListener('pagehide',stop,{once:true})
    detach=new MutationObserver(()=>{if(!host.isConnected)stop()})
    detach.observe(document.documentElement,{subtree:true,childList:true})
    await event('DISPLAY')
    if(closed||!host.isConnected)return
    confirmed=true
    cta.removeAttribute('aria-disabled')
    if(sample)cta.disabled=false
    else cta.href=ad.clickUrl
    report('displayed',{preview:sample})
    if('IntersectionObserver' in window){
      observer=new IntersectionObserver(([entry])=>{
        visible=entry.isIntersecting&&entry.intersectionRatio>=.5&&entry.intersectionRect.width>0&&entry.intersectionRect.height>0
        visibility()
      },{threshold:[.5]})
      document.addEventListener('visibilitychange',visibility)
      observer.observe(host)
    }
  }
  run().catch(()=>{if(!closed)hide('unavailable')})
})()
