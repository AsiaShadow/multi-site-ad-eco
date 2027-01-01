(async()=>{
  'use strict'
  const $ = id=>document.getElementById(id)
  const note = text=>{ $('note').textContent=text }
  const site = location.hash.slice(1)
  const embedded = !!site
  const opener=window.opener
  const request=async (action,body={})=>{
    const result=await fetch('/mall/api/local/recommend',{method:'POST',redirect:'error',cache:'no-store',
      headers:{'Content-Type':'application/json'},body:JSON.stringify({action,...body})})
    if(!result.ok) throw Error('unavailable')
    return result.json()
  }
  $('cancel').onclick=()=>{window.close();$('ok').hidden=true;note('已取消，未添加新的授权。')}
  if(top!==window||location.protocol!=='https:'||embedded&&(!opener||!/^[a-z][a-z0-9_]{1,11}$/.test(site))){
    note('请从商城商品详情或广告卡片重新打开。');return
  }
  try{
    const {ads,targets,item,active,automatic=[]}=await request('options',{site})
    const select=$('site')
    if(!embedded&&active.length){
      const title=document.createElement('b')
      title.textContent='有效的单件商品授权'
      $('list').append(title)
      for(const row of active){
        const block=document.createElement('article')
        const label=document.createElement('span')
        label.textContent=row.name+' · 商品 #'+row.productId+(automatic.some(x=>x.site===row.site)?'（同时撤回本站自动推荐）':'')
        const button=document.createElement('button')
        button.textContent='撤回'
        button.onclick=async()=>{
          try{ await request('remove',{site:row.site});block.remove();note('已撤回，下次加载广告时生效。') }
          catch{note('撤回失败，请检查网络后重试。')}
        }
        block.append(label,button);$('list').append(block)
      }
    }
    if(!item){note('未找到最近在售的商品。请在同一浏览器打开商品详情，再回来重试。');$('back').hidden=false;return}
    if(!targets.length){note('当前没有可用的合作网站，仍会展示普通广告。');return}
    for(const row of targets)select.add(new Option(row.name,row.site))
    const current=()=>targets.find(x=>x.site===select.value)
    select.onchange=()=>{ $('origin').textContent=current().origin }
    select.onchange()
    select.disabled=embedded
    $('item').textContent=item.title+' · #'+item.id
    $('box').hidden=false
    let challenge
    if(embedded){
      note('正在核对发起推荐的网站…')
      const fail=setTimeout(()=>note('无法连接原页面，请返回广告卡片重试。'),6500)
      addEventListener('message',e=>{
        if(e.source!==opener||e.origin!==ads||e.data?.site!==site)return
        if(e.data.type==='ad-request'&&e.data.host===current().origin&&/^[a-f0-9]{64}$/.test(e.data.challenge)){
          clearTimeout(fail)
          challenge=e.data.challenge
          $('ok').hidden=false;note('')
        }
        if(e.data.type==='ad-done'&&challenge&&challenge===e.data.challenge)window.close()
      })
      opener.postMessage({site,type:'shop-ready'},ads)
    }else{
      challenge=Array.from(crypto.getRandomValues(new Uint8Array(32)),v=>v.toString(16).padStart(2,'0')).join('')
      $('ok').hidden=false;note('')
    }
    $('ok').onclick=async event=>{
      if(!event.isTrusted||!challenge)return
      const {site:target,origin:host}=current()
      $('ok').disabled=true;select.disabled=true;$('cancel').disabled=true
      try{
        const {code}=await request('grant',{site:target,host,productId:item.id,challenge})
        if(embedded){
          opener.postMessage({type:'shop-grant',site,challenge,code},ads)
          note('正在返回原页面…')
          setTimeout(()=>{note('未收到确认，请关闭后重试。');$('cancel').disabled=false;$('cancel').textContent='关闭'},7500)
        }else{
          const r=await fetch(ads+'/ads/web/remember',{method:'POST',credentials:'include',cache:'no-store',redirect:'error',
            headers:{'Content-Type':'application/json'},body:JSON.stringify({site:target,host,challenge,code})})
          if(!r.ok)throw Error()
          note('已授权。独立网站若无法识别本次授权，可能仍会展示普通广告。刷新本页可管理单件授权。')
          $('ok').hidden=true;$('cancel').textContent='完成'
          $('cancel').disabled=false;$('cancel').onclick=()=>window.close()
        }
      }catch{note('确认失败，商品或站点状态可能已变化。请刷新重试。');$('cancel').disabled=false}
    }
  }catch{note('暂时无法获取合作网站，请稍后重试。')}
})()
