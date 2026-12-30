// Shared by isolated site builds. No identity or state is stored in browser storage.
const site=location.pathname.split('/')[1]
const mall=site==='mall'
type Grant={id:number;phase:'WAIT'|'CLAIMED'|'ACTIVE';target:string;expires:string}
const names:Record<string,string>={news:'潮汐资讯',reels:'光年视界',mall:'星选商城'}
const labels={WAIT:'等待输入配对码',CLAIMED:'待商城确认',ACTIVE:'已授权'}
export function bindPrivacy(refresh:()=>Promise<unknown>){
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
  .card{padding:12px;background:#f4f6f8;border-radius:12px;margin-top:10px}.card button{font-size:13px;padding:6px 11px}
  </style><main>
  <header><h2>隐私与推荐</h2><button id="close" aria-label="关闭">✕</button></header>
  <p>浏览足迹与内容推荐可在本站历史页单独管理。</p>
  <div id="error" role="alert"></div><div id="body" hidden>
  ${mall?'':`<section><label class="row"><h3>本站广告兴趣</h3><input type="checkbox" id="interest"></label><p>允许根据最近浏览的内容类别选择广告。关闭后仍可按页面主题展示广告。</p></section>`}
  <section>
  <header><h3>跨站商品兴趣</h3><button id="refresh">刷新</button></header>
  <p>${mall?'仅将确认后的商品编号和类目用于所选网站的广告匹配。请在目标网站的隐私设置中输入配对码，再回到这里刷新并确认。':'仅在你主动配对后，使用星选商城新产生的商品兴趣。请在商城隐私设置中生成配对码，输入后回商城确认。'} 授权 30 天有效，任一端均可撤销。</p>
  <form class="row">${mall?'<select aria-label="目标网站" id="target"><option value="reels">光年视界</option><option value="news">潮汐资讯</option></select><button class="main">生成配对码</button>':'<input aria-label="配对码" type="text" placeholder="12 位配对码" maxlength="12" required><button class="main">提交配对</button>'}</form>
  <div id="token" role="status"></div><div id="list" aria-live="polite"></div>
  </section></div></main>`
  // Dialog owns its focus trap. Content is mounted in a separate shadow host.
  document.body.append(modal)
  const get=(s:string)=>host.querySelector<HTMLElement>(s)!
  const error=get('#error'),body=get('#body'),token=get('#token'),list=get('#list')
  let busy=false
  const sync=async(action='status',params:Record<string,unknown>={})=>{
    if(busy)return
    busy=true;error.textContent=''
    host.querySelectorAll<HTMLButtonElement>('button:not(#close)').forEach(b=>b.disabled=true)
    try{
      const res=await fetch('/'+site+'/api/local/privacy',action==='status'?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,...params})})
      const data=await res.json()
      if(!res.ok)throw Error(res.status===401?'请先登录本站账号。':data.error||'操作失败，请重试')
      body.hidden=false
      if(!mall)(get('#interest') as HTMLInputElement).checked=data.interest
      token.textContent=data.code?data.code+' · 5 分钟有效':''
      list.replaceChildren()
      for(const grant of data.items as Grant[]){
        const div=document.createElement('div');div.className='card'
        const title=document.createElement('strong')
        title.textContent=(mall?names[grant.target]:names.mall)+' · '+labels[grant.phase]
        const row=document.createElement('div');row.className='row'
        const expiry=document.createElement('small');expiry.textContent='截止 '+grant.expires.slice(0,16)
        row.append(expiry)
        const button=(label:string,cmd:string)=>{
          const b=document.createElement('button');b.textContent=label
          b.onclick=()=>sync(cmd,{id:grant.id});row.append(b)
        }
        if(mall&&grant.phase==='CLAIMED')button('确认授权','confirm')
        button(grant.phase==='ACTIVE'?'撤回':'取消','revoke')
        div.append(title,row);list.append(div)
      }
      if(!data.items.length)list.textContent='当前没有跨站授权'
      if(action!=='status')await refresh()
    }catch(e){error.textContent=(e as Error).message;if(action==='interest')(get('#interest') as HTMLInputElement).checked=!params.value}
    finally{busy=false;host.querySelectorAll<HTMLButtonElement>('button').forEach(b=>b.disabled=false)}
  }
  get('form').onsubmit=e=>{e.preventDefault();if(mall)sync('issue',{target:(get('#target') as HTMLSelectElement).value})
    else{const input=get('input[type=text]') as HTMLInputElement;sync('claim',{code:input.value.trim()});input.value=''}}
  get('#refresh').onclick=()=>sync()
  get('#close').onclick=()=>modal.close()
  if(!mall)get('#interest').onchange=e=>sync('interest',{value:(e.target as HTMLInputElement).checked})
  const open=()=>{body.hidden=true;modal.showModal();sync()}
  window.addEventListener('open-privacy',open)
  return ()=>{window.removeEventListener('open-privacy',open);modal.remove()}
}
