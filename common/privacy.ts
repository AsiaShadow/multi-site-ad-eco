// Shared by isolated site builds. No identity or state is stored in browser storage.
const site=location.pathname.split('/')[1]
const mall=site==='mall'
type Grant={id:number;phase:'WAIT'|'CLAIMED'|'ACTIVE';target:string;sourceSite:string;expires:string;remainingSeconds?:number;notice?:string;grantedAt?:string}
const names:Record<string,string>={news:'潮汐资讯',reels:'光年视界',mall:'星选商城'}
const labels={WAIT:'旧版申请待处理',CLAIMED:'待商城确认',ACTIVE:'已授权'}
async function browser(action:string,params:Record<string,unknown>={}){
  const res=await fetch('/'+site+'/api/local/browser',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,...params}),signal:AbortSignal.timeout(3500)})
  if(!res.ok)throw Error('暂时无法确认授权，请稍后重试。')
  return res.json()
}
let blockedUntil=0
async function browserTicket(){
  if(!window.isSecureContext||Date.now()<blockedUntil||location.protocol!=='https:')return
  try{
    const {bridge,challenge}=await browser('challenge')
    if(!challenge)return
    const step=(name:string)=>fetch(bridge+name,{method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify({challenge}),signal:AbortSignal.timeout(1100)})
    if((await step('probe')).status!==200)throw Error()
    const proof=await step('prove')
    if(!proof.ok)throw Error()
    return (await proof.json()).ticket as string
  }catch{blockedUntil=Date.now()+300000}
}
Object.assign(window,{ecoTicket:browserTicket})
export async function guestView(productId:number){
  const ticket=await browserTicket()
  if(ticket)await browser('view',{ticket,productId}).catch(()=>{})
}
export function bindPrivacy(refresh:()=>Promise<unknown>,attachMallPanel?:(mount:HTMLElement,close:()=>void)=>void){
  const modal=document.createElement('dialog')
  modal.style.cssText='border:0;border-radius:22px;padding:0;margin:auto;width:min(94vw,490px);max-height:88dvh;overflow:auto;background:white;box-shadow:0 16px 90px #0004'
  modal.setAttribute('aria-label','隐私与推荐')
  const box=document.createElement('div');modal.append(box)
  const host=box.attachShadow({mode:'open'})
  const theme=site==='reels'?'#cb285a':site==='news'?'#a2232a':'#1c5d49'
  host.innerHTML=`<style>
  :host{display:block;padding:0;border:0;border-radius:22px;background:white;max-width:min(94vw,490px);width:100%;color:#172127;box-shadow:0 16px 90px #0003;margin:auto;line-height:1.6;font:15px/1.6 system-ui,"Microsoft YaHei",sans-serif}
  :host::backdrop{background:#08142477;backdrop-filter:blur(6px)}
  *{box-sizing:border-box}main{padding:24px}button,input,select{color:inherit;font:inherit;border:1px solid #d3dbde;border-radius:10px;padding:9px 13px;background:#fff;min-width:0}
  button{cursor:pointer;font-weight:600;white-space:nowrap}button:hover{filter:brightness(.94)}
  h2,h3,p{margin:0}h2{font-size:22px}h3{font-size:16px}button.main{background:${theme};color:white;border-color:transparent}button:disabled{opacity:.6}
  p,small{color:#5e6975;font-size:13px}section{border-top:1px solid #e7eaed;margin-top:18px;padding-top:16px}
  header,.row{display:flex;justify-content:space-between;align-items:center;gap:10px}.row{margin-top:12px;flex-wrap:wrap}
  select,input[type=text]{flex:1;min-width:145px}input[type=checkbox]{accent-color:${theme};width:20px;height:20px}
  #error{color:#b02b35}#error:not(:empty){margin-top:12px}#token:not(:empty){margin-top:12px;background:#edf3f6;border-radius:10px;padding:12px;font:600 19px monospace;letter-spacing:1px;text-align:center}
  .identity{background:linear-gradient(125deg,#f2f6f8,#f7f9fa);padding:14px;border-radius:16px;border:none}.identity #hint{font-weight:600;overflow-wrap:anywhere;color:${theme};margin:6px 0}.identity button:not(.main){padding:5px 11px;font-size:13px}.identity .card{background:white}.identity #list{margin-top:8px;font-size:13px}.row{flex-wrap:wrap}.card{padding:12px;background:#f4f6f8;border-radius:12px;margin-top:10px}.card button{font-size:13px;padding:6px 11px}
  #scopeSummary{font-size:13px;font-weight:600;color:${theme}}#endAll{color:#a62a34;border-color:#e8cdd1}
  .identity .card{overflow-wrap:anywhere;border:1px solid #dee7ea}.identity .card small{display:block}.identity .row{gap:6px}
  .identity .card button,.identity #refresh,.identity #endAll{min-height:36px}.identity .card .life{height:4px;background:#e9eff2;border-radius:6px;margin:10px 0 6px;overflow:hidden}.life i{display:block;background:${theme};height:100%}
  :host{--accent:${theme};--tint:color-mix(in srgb,var(--accent) 6%,white)}
  button:focus-visible,select:focus-visible,input:focus-visible,summary:focus-visible{outline:3px solid var(--accent);outline-offset:3px}
  :host [hidden]{display:none!important}main>header{position:sticky;top:0;background:white;z-index:1;padding:8px 0}
  .identity{background:var(--tint);border:1px solid color-mix(in srgb,var(--accent) 12%,white)}
  #close{border-radius:50%;width:39px;height:39px;padding:0;border:none;background:#f1f3f6}
  label.row{margin:0 0 5px;cursor:pointer}input.toggle{appearance:none;width:42px;height:25px;border:0;border-radius:30px;padding:3px;background:#abb5c1;cursor:pointer;margin:0;flex-shrink:0}
  input.toggle:before{display:block;content:"";width:19px;height:19px;border-radius:50%;background:white;box-shadow:0 1px 3px #0002;transition:transform .18s}
  input.toggle:checked{background:var(--accent)}input.toggle:checked:before{transform:translateX(17px)}
  #partners label{display:flex;align-items:center;gap:8px;min-height:46px;cursor:pointer}
  #partners label span{display:grid;min-width:0}#partners input{margin:0;flex:none}
  #partners small{font-size:12px;overflow-wrap:anywhere}details{margin-top:15px}
  summary{cursor:pointer;color:var(--accent);font-size:14px;font-weight:600}
  #receipts p{display:flex;justify-content:space-between;flex-wrap:wrap;gap:4px;padding:9px 0;border-bottom:1px solid #e5e8ec}
  #syncState:not(:empty){background:#fff4df;color:#76400b;padding:12px;border-radius:10px;margin-top:15px}
  #measurementHint{display:block;margin-top:5px;color:var(--accent);font-weight:600}
  @media(max-width:500px){main{padding:14px 16px 20px}.identity{padding:12px}.identity .card .row small{width:100%}button{min-height:42px}}
  @media(prefers-reduced-motion:reduce){input.toggle:before{transition:none}}
  </style><main>
  <header><h2>隐私与推荐</h2><button id="close" aria-label="关闭">✕</button></header>
  <p>每项选择相互独立。关闭推荐不会影响浏览。</p>
  ${mall?'<slot name="mallConsent"></slot>':location.protocol==='https:'?'<section><h3>商城推荐</h3><p style="margin:7px 0">可在星选商城的「隐私与推荐」中选择合作网站，或撤回授权。支持自动匹配时，浏览后无需点击广告。下方的双向授权单独管理。</p></section>':''}
  <section id="guest" hidden>
    <header><h3>${mall?'旧版双向授权':'合作网站广告'}</h3><strong id="state" style="color:${theme};font-size:13px"></strong></header>
    <p style="margin-top:8px">${mall?'仅供仍需在双方网站分别确认的广告位使用。开启后，聚量智投可根据此后浏览的商品编号、类别和时间，在选定网站推荐广告。':'允许聚量智投在本站使用你已授权的商城商品兴趣。本站不会收到你的购买或浏览记录。'}</p>
    <div class="card"><strong style="font-size:13px">仅限此浏览器的访客</strong><p>持续推荐需要双方同意并允许第三方 Cookie。最多保留 14 天，登录即停止。共用设备建议关闭。拒绝不影响正常使用。</p>
    <div id="partners" style="overflow-wrap:anywhere;font-size:13px;margin-top:6px"></div></div>
    <p id="note" aria-live="polite" style="margin-top:12px"></p>
    <div class="row"><button id="deny" style="flex:1">保持关闭</button><button class="main" id="allow" style="flex:1">同意并开启</button><button id="retryGuest" hidden style="flex:1">重新查询</button></div>
  </section>
  <div id="error" role="alert"></div><div id="body" hidden>
  <p id="syncState" role="status"></p>
  ${mall?`<section><label class="row"><h3>广告效果统计</h3><input type="checkbox" class="toggle" role="switch" id="measurement"></label><p>仅将本账号后续的广告到站凭证、商品编号和来源交给聚量智投核对，最多 30 天。模拟结算时仍需另行同意才会回传金额。</p><small id="measurementHint"></small></section>`:`<section><label class="row"><h3>本站广告兴趣</h3><input type="checkbox" class="toggle" role="switch" id="interest"></label><p>允许本站根据近 14 天的浏览足迹，向聚量智投提供一个兴趣类别。关闭后仍可按页面主题展示广告。</p></section>`}
  <section class="identity"><header><h3>跨设备推荐</h3><button type="button" id="refresh">刷新</button></header>
  <p id="hint"></p><p>每个合作网站分别确认，30 天后失效。聚量智投仅使用授权后的商品兴趣。撤回会清除共享兴趣，保留本站足迹。</p>
  <label id="sourceLabel" hidden style="margin-top:12px">选择授权商城<select id="source" style="width:100%;margin-top:5px"></select></label>
  <p id="address" style="overflow-wrap:anywhere"></p>
  <button type="button" hidden id="connect" class="main" style="margin-top:12px;width:100%">前往星选商城确认授权</button>
  <div class="row"><span id="scopeSummary"></span><button hidden type="button" id="endAll">全部撤回</button></div>
  <div id="list" aria-live="polite"></div></section>
  <details id="activity" hidden><summary>近期操作与删除进度</summary><div id="receipts"></div></details>
  <p style="margin-top:14px">可在本站历史页删除足迹。告知版本 V4.0-01</p>
</div></main>`
  // Dialog owns its focus trap. Content is mounted in a separate shadow host.
  document.body.append(modal)
  if(mall&&attachMallPanel){
    const mount=document.createElement('div')
    mount.slot='mallConsent'
    box.append(mount)
    attachMallPanel(mount,()=>modal.close())
  }
  const get=(s:string)=>host.querySelector<HTMLElement>(s)!
  const error=get('#error'),body=get('#body'),list=get('#list')
  let sourceOrigin='',accountName='',popup:Window|null=null
  const link=get('#connect'),hint=get('#hint')
  const selector=get('#source') as HTMLSelectElement
  let expiry=0
  const stopLink=()=>{
    window.clearTimeout(expiry)
    popup?.close()
    popup=null
  }
  const receive=async(e:MessageEvent)=>{
    if(!modal.open||!popup||e.source!==popup||e.origin!==sourceOrigin)return
    if(e.data?.type==='identity-complete'){
      stopLink()
      await sync()
      window.dispatchEvent(new Event('privacy-updated'))
      await refresh()
    }else if(e.data?.type==='identity-ready'){
      const active=popup
      try{
        const res=await fetch('/'+site+'/api/local/privacy',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'start',source:selector.value,expectedAccount:accountName})})
        const result=await res.json()
        if(!res.ok||!result.ticket)throw Error('登录状态已改变，请刷新。')
        if(popup===active)active.postMessage({type:'identity-ticket',ticket:result.ticket},sourceOrigin)
      }catch{stopLink();error.textContent='发起失败，请刷新后重试。'}
    }
  }
  if(!mall){
    link.onclick=()=>{
      stopLink()
      error.textContent=''
      popup=window.open(sourceOrigin+(selector.value==='mall'?'/mall':'')+'/identity.html#'+site,'_blank','popup,width=500,height=680')
      if(!popup)error.textContent='未打开授权窗口，请允许本站弹出窗口后重试。'
      expiry=window.setTimeout(stopLink,120000)
    }
    window.addEventListener('message',receive)
    modal.addEventListener('close',stopLink)
  }
  let busy=false
  const sync=async(action='status',params:Record<string,unknown>={})=>{
    if(busy)return
    busy=true;error.textContent=''
    host.querySelectorAll<HTMLButtonElement|HTMLInputElement>('button:not(#close),.toggle').forEach(b=>b.disabled=true)
    try{
      const res=await fetch('/'+site+'/api/local/privacy',action==='status'?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,...params})})
      const data=await res.json()
      if(!res.ok)throw Error(res.status===401?'请先登录本站账号。':data.error||'操作失败，请重试')
      body.hidden=false
      const previous=selector.value
      selector.replaceChildren()
      for(const item of data.options||[]){
        names[item.site]=item.name
        selector.add(new Option(item.name,item.site))
      }
      if(previous&&Object.hasOwn(data.peers,previous))selector.value=previous
      const choose=()=>{
        stopLink()
        sourceOrigin=data.peers[selector.value]||''
        link.textContent='前往'+(names[selector.value]||'商城')+'确认授权'
        get('#address').textContent=mall||data.linked?'':sourceOrigin
      }
      selector.onchange=choose
      choose()
      get('#sourceLabel').hidden=mall||data.linked||selector.length<2
      accountName=data.accountName
      link.hidden=mall||data.linked||!sourceOrigin||!!data.pending||!!data.offline
      hint.textContent='当前账号 '+accountName+' · '+(data.linked?'已授权':mall?'可从已接入的合作网站发起授权。':'请核对商城地址，授权需在商城确认。')
      if(mall){
        (get('#measurement') as HTMLInputElement).checked=data.measurement
        get('#measurementHint').textContent=data.measurement?'统计至 '+data.measurementExpires.slice(0,16):'当前关闭 · 到站不回传'
      }else (get('#interest') as HTMLInputElement).checked=data.interest
      const receipts=get('#receipts'),activity=get('#activity') as HTMLDetailsElement
      receipts.replaceChildren()
      activity.hidden=!data.tasks?.length
      const actionLabels:Record<string,string>={erase:'删除足迹信号',revoke:'撤回单项',clear:'清除共享兴趣',revokeAll:'全部撤回',measure:'开启效果统计',unmeasure:'停止效果统计',interestOn:'开启本站兴趣',interestOff:'关闭本站兴趣'}
      for(const task of data.tasks||[]){
        const line=document.createElement('p'),time=document.createElement('small')
        line.textContent=(actionLabels[task.action]||'隐私操作')+' · '+(task.done?'已完成':task.overdue?'超时，继续重试':'待同步')
        time.textContent=task.done?task.done.slice(0,16):'已重试 '+task.attempts+' 次'
        line.append(time);receipts.append(line)
      }
      if(data.pending)activity.open=true
      get('#syncState').textContent=data.pending?'本站已暂停发送。平台确认前，其他网站仍可能使用旧授权。系统正在重试，可刷新查看。':data.offline?'暂时无法读取平台授权，稍后可刷新。':''
      const active=(data.items as Grant[]).filter(g=>g.phase==='ACTIVE').length
      get('#scopeSummary').textContent=data.items.length?'生效 '+active+' 项 · 待确认 '+(data.items.length-active)+' 项':''
      get('#endAll').hidden=!data.items.length&&!data.offline
      list.replaceChildren()
      for(const grant of data.items as Grant[]){
        const div=document.createElement('div');div.className='card'
        const title=document.createElement('strong')
        title.textContent=(mall?names[grant.target]||grant.target:names[grant.sourceSite]||grant.sourceSite)+' · '+labels[grant.phase]
        const row=document.createElement('div');row.className='row'
        const expiry=document.createElement('small');expiry.textContent='截止 '+grant.expires.slice(0,16)
        row.append(expiry)
        const button=(label:string,cmd:string)=>{
          const b=document.createElement('button');b.textContent=label
          b.onclick=async()=>{
            if(cmd==='clear'&&!window.confirm('清除这项授权已共享的商品兴趣？保留授权，之后的新行为仍会用于推荐。'))return
            await sync(cmd,{id:grant.id})
            if(cmd==='clear'&&!error.textContent)hint.textContent='已清除这项授权的共享兴趣，授权仍有效。'
          };row.append(b)
        }
        if(mall&&grant.phase==='CLAIMED')button('确认授权','confirm')
        if(grant.phase==='ACTIVE')button('清除共享兴趣','clear')
        button(grant.phase==='ACTIVE'?'撤回':'取消','revoke')
        div.append(title)
        if(grant.grantedAt){
          const notice=document.createElement('small')
          notice.textContent='商品兴趣 · '+grant.grantedAt.slice(0,10)+' 确认 · '+grant.notice
          div.append(notice)
        }
        const peer=data.peers[mall?grant.target:grant.sourceSite]
        if(peer){
          const addr=document.createElement('small'); addr.textContent=peer;div.append(addr)
        }
        if(grant.phase==='ACTIVE'&&grant.remainingSeconds!=null){
          const life=document.createElement('div'),fill=document.createElement('i')
          life.className='life'
          fill.style.width=Math.max(1,Math.min(100,grant.remainingSeconds/25920))+'%'
          life.append(fill);div.append(life)
          expiry.textContent=(grant.remainingSeconds<86400?'不足 1 天':'剩余 '+Math.ceil(grant.remainingSeconds/86400)+' 天')+' · '+expiry.textContent
        }
        div.append(row);list.append(div)
      }
      if(!data.items.length)list.textContent=data.offline?'授权状态待核实':'当前没有跨站授权'
      if(action!=='status'){
        window.dispatchEvent(new Event('privacy-updated'))
        await refresh()
      }
    }catch(e){error.textContent=(e as Error).message;if(action==='interest'||action==='measurement')(get('#'+action) as HTMLInputElement).checked=!params.value}
    finally{busy=false;host.querySelectorAll<HTMLButtonElement|HTMLInputElement>('button,.toggle').forEach(b=>b.disabled=false)}
  }
  get('#endAll').onclick=async()=>{
    if(!window.confirm('撤回当前账号「'+accountName+'」在本站的全部跨设备授权，并取消待确认关联？所有设备将停止使用这些共享兴趣。本站足迹与其他账号不受影响。'))return
    stopLink()
    await sync('revokeAll',{expectedAccount:accountName})
    if(!error.textContent&&!get('#syncState').textContent&&!list.querySelector('.card'))hint.textContent='已撤回全部授权。本站足迹已保留。'
  }
  get('#refresh').onclick=()=>sync()
  get('#close').onclick=()=>modal.close()
  if(!mall)get('#interest').onchange=e=>sync('interest',{value:(e.target as HTMLInputElement).checked})
  else get('#measurement').onchange=e=>sync('measurement',{value:(e.target as HTMLInputElement).checked,expectedAccount:accountName})
  const guest=get('#guest'),allow=get('#allow') as HTMLButtonElement,deny=get('#deny') as HTMLButtonElement
  const retryGuest=get('#retryGuest') as HTMLButtonElement
  let scope='',enabled=false
  const showGuest=async(action:string)=>{
    error.textContent='';allow.disabled=deny.disabled=true;retryGuest.hidden=true
    try{
      const selected=Array.from(host.querySelectorAll<HTMLInputElement>('#partners input:checked'),input=>input.value)
      const state=await browser(action,{scope,...(action==='grant'&&mall?{targets:selected}:{})})
      if(state.account){guest.hidden=true;await sync();return}
      if(action==='revoke'){
        enabled=false;window.dispatchEvent(new Event('privacy-updated'))
        get('#note').textContent=state.pending?'本站已停止使用，正在重试删除。':'授权已撤回，本站不再使用合作兴趣。'
        get('#state').textContent='已关闭';allow.hidden=true;deny.textContent='完成'
        return
      }
      scope=state.scope;enabled=state.active;guest.hidden=false
      get('#state').textContent=enabled?'已开启':'已关闭'
      const partners=get('#partners')
      partners.replaceChildren()
      if(mall&&state.targets.length){
        partners.append(enabled?'已授权接收方':'选择接收方，未勾选的网站不能使用')
        for(const target of state.targets){
          const label=document.createElement('label'),name=document.createElement('span'),origin=document.createElement('small')
          if(!enabled){
            const input=document.createElement('input');input.type='checkbox';input.value=target.site
            input.onchange=()=>allow.disabled=!partners.querySelector('input:checked')
            label.append(input)
          }
          origin.textContent=target.origin;name.textContent=target.name;name.append(origin);label.append(name);partners.append(label)
        }
      }
      allow.hidden=enabled||!state.secure||(mall&&!state.targets.length)
      deny.textContent=enabled?(mall?'撤回并删除共享兴趣':'撤回授权'):'保持关闭'
      get('#note').textContent=enabled?'有效至 '+state.expires.slice(0,16)+'。撤回后停止后续匹配。':!state.secure?'当前为 HTTP 环境，跨站识别已停用。':allow.hidden?'暂无可用的合作网站。':'浏览器限制识别时，将按页面内容展示广告。'
      if(action==='grant'){blockedUntil=0;window.dispatchEvent(new Event('privacy-updated'))}
    }catch{
      error.textContent='暂时无法确认授权状态。请重新查询，或选择停用并撤回。'
      get('#state').textContent='待确认'
      get('#note').textContent=''
      get('#partners').replaceChildren()
      scope='';guest.hidden=false;allow.hidden=true;retryGuest.hidden=false;deny.textContent='停用并撤回';enabled=true
    }
    finally{deny.disabled=false;allow.disabled=mall&&!enabled&&!get('#partners').querySelector('input:checked')}
  }
  retryGuest.onclick=()=>showGuest('status')
  allow.onclick=()=>showGuest('grant')
  deny.onclick=()=>enabled?showGuest('revoke'):modal.close()
  modal.addEventListener('close',()=>window.dispatchEvent(new Event('privacy-closed')))
  const open=()=>{
    if(modal.open)return
    body.hidden=guest.hidden=true
    window.dispatchEvent(new Event('privacy-opened'))
    modal.showModal()
    modal.scrollTop=0
    showGuest('status')
  }
  window.addEventListener('open-privacy',open)
  return ()=>{stopLink();window.removeEventListener("message",receive);window.removeEventListener('open-privacy',open);if(modal.open)modal.close();modal.remove()}
}
