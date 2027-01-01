/*! AdPulse | Approved publisher web placements. Load this file once per page. */
;(() => {
  'use strict'
  const script = document.currentScript
  if (!script?.src || !window.fetch || !window.IntersectionObserver || !window.MutationObserver) return
  const base = new URL('./web/', script.src)
  const key = Symbol.for('adpulse.sdk.' + base.href)
  if (window[key]) { window[key](); return }
  const selector = '.adpulse-ad[data-site][data-slot]'
  const live = new Map()
  // Only a site-bound, expiring random receipt. No shop id, item, account or event credential.
  const choices = new Map()
  function receipt(site, value) {
    const key = 'adpulse.choice.' + base.origin + '.' + site
    if (value !== undefined) {
      choices.set(site,value)
      try { if(value) sessionStorage.setItem(key,value); else sessionStorage.removeItem(key) } catch {}
    }
    if (!choices.has(site)) {
      try { choices.set(site,sessionStorage.getItem(key) || '') } catch {}
    }
    return choices.get(site) || ''
  }
  const signature = el => [el.dataset.site, el.dataset.slot, el.dataset.category || ''].join('|')

  // Run in the publisher's top-level context, never in the cross-site ad frame.
  // Binding is optional. Only an approved sibling shop can attach the single-use pass.
  async function bind(bridge, payload, signal) {
    if (!bridge || window !== top || location.protocol !== 'https:') return
    const control = new AbortController()
    const abort = () => control.abort()
    const timer = setTimeout(abort, 1800)
    signal.addEventListener('abort', abort, {once:true})
    try {
      const url = new URL(bridge)
      if (url.protocol !== location.protocol || url.hostname !== location.hostname ||
          bridge !== url.origin + '/mall/recommend-ticket') return
      await fetch(url, {
        method:'POST', credentials:'include', mode:'cors', cache:'no-store', redirect:'error',
        referrerPolicy:'no-referrer', signal:control.signal, headers:{'Content-Type':'application/json'},
        body:JSON.stringify(payload)
      })
    } catch { /* No ticket means normal contextual delivery. */ }
    finally {
      clearTimeout(timer)
      signal.removeEventListener('abort', abort)
    }
  }

  function dispose(el) {
    const item = live.get(el)
    if (!item) return
    live.delete(el)
    item.stop()
    delete el.dataset.adpulseState
  }
  function mount(el) {
    if (!el.isConnected || !el.matches(selector)) return
    const sig = signature(el)
    if (live.get(el)?.sig === sig) return
    dispose(el)
    const {site, slot, category = ''} = el.dataset
    const controller = new AbortController()
    let frame, monitor, ticket, ready = false, received = false, done = false, timer, expiry
    const item = {sig, stop}
    live.set(el, item)
    function state(name, trace) {
      if (live.get(el) !== item) return
      el.dataset.adpulseState = name
      const detail = {site, slot, state:name}
      if (/^[a-f0-9]{16}$/.test(trace || '')) detail.trace = trace
      el.dispatchEvent(new CustomEvent('adpulse:state', {bubbles:true, detail}))
    }
    function stop() {
      item.closed = true
      done = true
      clearTimeout(timer)
      clearTimeout(expiry)
      monitor?.disconnect()
      controller.abort()
      window.removeEventListener('message', message)
      frame?.remove()
      ticket = null
    }
    function finish(name, trace) {
      if (done) return
      stop()
      state(name, trace)
    }
    function send(data) {
      if (!done && frame?.contentWindow) frame.contentWindow.postMessage({adpulse:1, ...data}, base.origin)
    }
    function watch() {
      const visible = ([entry]) => {
        if (!entry) return
        const rect = entry.boundingClientRect
        const shown = entry.isIntersecting && entry.intersectionRatio >= .5 && rect.width >= 140 && rect.height >= 84 &&
          entry.isVisible !== false && (!frame.checkVisibility || frame.checkVisibility({opacityProperty:true, visibilityProperty:true}))
        send({action:'viewport', shown})
      }
      const full = 'isVisible' in IntersectionObserverEntry.prototype
      try {
        monitor = new IntersectionObserver(visible, {threshold:[0,.5,1], ...(full ? {trackVisibility:true, delay:150} : {})})
      } catch { monitor = new IntersectionObserver(visible, {threshold:[0,.5,1]}) }
      monitor.observe(frame)
    }
    function message(e) {
      if (done || !frame || e.source !== frame.contentWindow || e.origin !== base.origin || e.data?.adpulse !== 1) return
      const {action, trace} = e.data
      if (action === 'ready' && !ready && ticket) {
        ready = true
        send({action:'start', pass:ticket, choice:receipt(site)})
        ticket = null
        return
      }
      if (!ready) return
      if (action === 'choice' && received && (e.data.value === '' || /^[a-f0-9]{64}$/.test(e.data.value))) {
        receipt(site,e.data.value)
        for (const [node,entry] of [...live]) {
          if (node.dataset.site !== site || entry.closed) continue
          dispose(node)
          mount(node)
        }
        return
      }
      if (action === 'expired-choice') receipt(site,'')
      if (['empty','failed','blocked','closed','expired','limited'].includes(action)) return finish(action, trace)
      if (action === 'rendered' && !received) {
        received = true
        clearTimeout(timer)
        expiry = setTimeout(() => finish('expired'), 890000)
        frame.style.display = 'block'
        watch()
      }
      if (['rendered','display','viewable','click','click-failed'].includes(action)) state(action, trace)
    }
    if (!/^[a-z][a-z0-9_]{1,11}$/.test(site) || !/^[A-Z0-9_]{3,32}$/.test(slot) ||
        !['','camera','outdoor','audio','sports'].includes(category)) return finish('invalid')
    if (!/^https:$/.test(base.protocol) && !['localhost','127.0.0.1'].includes(base.hostname)) return finish('blocked')
    state('loading')
    timer = setTimeout(() => finish('failed'), 15000)
    fetch(new URL('open',base), {
      method:'POST', credentials:'omit', mode:'cors', cache:'no-store', referrerPolicy:'no-referrer',
      headers:{'Content-Type':'application/json'}, signal:controller.signal, redirect:'error',
      body:JSON.stringify({site,slot,category})
    }).then(async response => {
      if (!response.ok) return finish(response.status === 429 ? 'limited' : response.status === 403 ? 'blocked' : 'failed', response.headers.get('X-Trace-Id'))
      const packet = await response.json()
      if (done || live.get(el) !== item || !el.isConnected) return
      if (!/^[a-f0-9]{64}$/.test(packet.pass)) return finish('failed')
      if (packet.bridge) {
        await bind(packet.bridge,{site,slot,pass:packet.pass},controller.signal)
        if (done || live.get(el) !== item || !el.isConnected) return
      }
      ticket = packet.pass
      const vertical = packet.layout === 'vertical'
      const link = new URL('frame',base)
      link.search = new URLSearchParams({site, slot}).toString()
      frame = document.createElement('iframe')
      frame.title = '广告 · ' + slot
      frame.referrerPolicy = 'no-referrer'
      frame.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox')
      Object.assign(frame.style,{display:'none',width:'100%',height:vertical?'398px':'154px',maxWidth:vertical?'330px':'760px',margin:'0 auto',border:'0',padding:'0'})
      frame.src = link.href
      frame.addEventListener('error', () => finish('failed'), {once:true})
      window.addEventListener('message', message)
      el.append(frame)
    }).catch(() => finish('failed'))
  }
  function scan(root=document) {
    if (root.nodeType === 1 && root.matches(selector)) mount(root)
    root.querySelectorAll?.(selector).forEach(mount)
  }
  const observer = new MutationObserver(list => {
    for (const el of live.keys()) if (!el.isConnected || !el.matches(selector)) dispose(el)
    for (const m of list) {
      if (m.type === 'attributes') mount(m.target)
      else m.addedNodes.forEach(n => { if (n.nodeType === 1) scan(n) })
    }
  })
  Object.defineProperty(window, key, {value:() => scan()})
  observer.observe(document.documentElement, {childList:true, subtree:true, attributes:true, attributeFilter:['class','data-site','data-slot','data-category']})
  scan()
})()
