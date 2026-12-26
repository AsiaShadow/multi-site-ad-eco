<script setup lang="ts">
import {defineAsyncComponent,nextTick,ref,computed,onMounted,watch,shallowRef} from 'vue'
import {Activity, LayoutDashboard, Megaphone, Wallet, Newspaper, MonitorPlay, UsersRound, SlidersHorizontal, ScanSearch, ShieldCheck, LogOut, Menu, Search, ChevronRight, ChevronDown, ArrowRight, ArrowUpRight, CircleCheck, MousePointer2, ChartNoAxesCombined, Layers, X, Plus, Download, RefreshCw, Eye, EyeOff, Clock3, BadgeCheck, Store, Link2, Radio, AlertCircle, CalendarDays, Check, UserRound, LockKeyhole, ExternalLink, Banknote, PanelsTopLeft, Image as ImageIcon} from 'lucide-vue-next'
const Trend=defineAsyncComponent(()=>import('./Trend.vue'))
type Row=Record<string,any>
const categories:Row={sports:'运动跑步',audio:'音频设备',camera:'摄影器材',outdoor:'户外露营'}
const sites:Row={mall:'星选商城',news:'潮汐资讯',reels:'光年视界',ads:'聚量智投'}
const roles:Row={ADMIN:'平台管理员',ADVERTISER:'广告投放商',PUBLISHER:'媒体主',USER:'个人用户'}
const states:Row={PENDING:'待审核',APPROVED:'已通过',REJECTED:'已驳回',PAUSED:'已暂停',REVOKED:'权限已收回'}
const demos=[['admin','管理员'],['advertiser','投放商'],['news','新闻媒体'],['reels','视频媒体'],['user','个人用户']]
const hash=ref(location.hash)
const connection=computed(()=>hash.value.startsWith('#/connect?'))
const query=computed(()=>new URLSearchParams(hash.value.split('?')[1]))
const user=ref<Row>({}),data=shallowRef<Row>({}),loading=ref(true),busy=ref(false)
const name=ref(connection.value?'user':'admin'),password=ref('Demo@2026'),show=ref(false),auto=ref(false),remember=ref(false)
const popup=ref(''),msg=ref(''),failure=ref(false),loginError=ref(''),navOpen=ref(false),page=ref('概览')
const team=ref(''),registering=ref(false),syncing=ref(false),syncError=ref(''),updated=ref('')
const role=computed(()=>team.value||user.value.role),admin=computed(()=>role.value==='ADMIN'),pub=computed(()=>role.value==='PUBLISHER'),advertiser=computed(()=>role.value==='ADVERTISER')
const nav=computed(()=>[
 ['概览',LayoutDashboard],
 ...(!pub.value?[[admin.value?'广告审核':'投放计划',Megaphone]]:[]),
 ...(admin.value? [['会员管理',UsersRound],['兴趣档案',SlidersHorizontal],['投放诊断',ScanSearch]]:[]),
 ...(!advertiser.value?[['广告位',PanelsTopLeft]]:[]),
 ['数据报表',ChartNoAxesCombined],['结算明细',Wallet]
] as [string,any][])
const days=ref(7),site=ref(''),plan=ref(''),state=ref(''),keyword=ref(''),slice=ref(1),form=ref<Row>({}),current=ref<Row>({}),err=ref('')
const showName=computed(()=>pub.value?data.value.owner?.name:roles[role.value])
const currency=(n:number)=>'¥'+Number(n||0).toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2})
const unit=(n:number)=>currency(n/1e6)
const fmt=(n:number)=>Number(n||0).toLocaleString('zh-CN')
const pct=(a:number,b:number)=>b?(a/b*100).toFixed(2)+'%':'—'
const metric=computed(()=>pub.value?'income':admin.value?'fee':'amount')
let timer:number
function notify(text:string,bad=false){failure.value=bad;msg.value=text;clearTimeout(timer);timer=window.setTimeout(()=>msg.value='',3400)}
async function api(path:string,body?:Row){
 const res=await fetch('/ads/api/'+path,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{cache:'no-store'})
 const j=await res.json().catch(()=>({error:'接口响应异常'}))
 if(!res.ok){if(res.status===401&&path!=='login'){user.value={};team.value='';popup.value='';data.value={}};throw Error(j.error||'加载失败')}
 return j
}
let version=0
function switchWorkspace(target=''){
 team.value=target;data.value={};site.value='';plan.value='';popup.value='';go('概览');refresh()
}
function switchLogin(){
 registering.value=!registering.value;name.value='';password.value='';loginError.value='';auto.value=false;remember.value=false
}
async function refresh(){
 if(!user.value.id||connection.value)return
 const v=++version;syncing.value=true;syncError.value=''
 try{const j=await api('console/dashboard?'+new URLSearchParams({workspace:team.value?'team':'',days:String(days.value),site:site.value,plan:plan.value}));if(v===version){data.value=j;updated.value=new Date().toLocaleTimeString('zh-CN',{hour12:false})}}
 catch(e:any){if(v===version){data.value={};syncError.value=e.message}}
 finally{if(v===version)syncing.value=false}
}
async function init(){
 try{user.value=await api('me');if(user.value.remembered)name.value=user.value.remembered;await refresh()}
 catch(e:any){loginError.value=e.message}finally{loading.value=false}
}
async function login(resume=false){
 busy.value=true;loginError.value=''
 try{
  user.value=await api(resume?'resume':registering.value?'register':'login',{username:name.value,password:password.value,auto:auto.value,remember:remember.value})
  registering.value=false;switchWorkspace()
 }catch(e:any){loginError.value=e.message}finally{busy.value=false}
}
async function logout(){
 await api('logout',{});user.value={};data.value={};version++;team.value='';site.value='';plan.value='';state.value='';popup.value='';password.value='';navOpen.value=false
}
async function authorize(){
 try{const j=await api('console/authorize',{site:query.value.get('site'),state:query.value.get('state')});location.assign(j.url)}
 catch(e:any){notify(e.message,true)}
}
function go(p:string){page.value=p;popup.value='';memberTab.value=false;navOpen.value=false;keyword.value='';state.value='';slice.value=1;window.scrollTo(0,0)}
function modal(title:string,row:Row={},fields:Row={}){
 lastFocus=document.activeElement as HTMLElement
 current.value=row;form.value={...fields};popup.value=title;err.value='';placement.value=(row.media||fields.media)==='reels'?'reels':'news'
}
const products=shallowRef<Row[]>([]),fetchingProducts=ref(false)
async function newPlan(x?:Row){
 const p=x||{productId:1,category:'sports',image:'/mall/images/prod-1-shoe.jpg',mode:'CPC',price:.5,budget:500,daily:50,media:'all'}
 modal('新建投放计划',{}, {...p,requestId:crypto.randomUUID()})
 const target=form.value
 fetchingProducts.value=true;products.value=[]
 try{
  const response=await fetch('/mall/api/local/products?pageSize=100',{signal:AbortSignal.timeout(5000)})
  const items=(await response.json()).data.items
  if(!items?.length)throw Error()
  if(form.value!==target)return
  products.value=items
  if(!items.some((item:Row)=>item.id===target.productId))target.productId=items[0].id
  if(!x||target.productId!==x.productId)selectProduct()
 }catch{if(target===form.value)err.value='暂时没有可选商品，请检查商城在售列表'}
 finally{if(target===form.value)fetchingProducts.value=false}
}
async function action(path:string,body:Row,text='已保存'){
 if(busy.value)return
 busy.value=true;err.value=''
 try{await api('console/'+path+(team.value?'?workspace=team':''),body);popup.value='';await refresh();notify(text)}
 catch(e:any){if(popup.value)err.value=e.message;else notify(e.message,true)}
 finally{busy.value=false}
}
function sum(rows:Row[]){
 const t:Row={};for(const key of ['requests','filled','displays','views','clicks','matchedClicks','matchedViews','fee','income','amount'])t[key]=rows.reduce((a,x)=>a+Number(x[key]||0),0)
 return t
}
const memberTab=ref(false),placement=ref('news'),trend=ref(0)
const applications=computed<Row[]>(()=>data.value.applications||[])
const incoming=computed(()=>applications.value.filter(x=>x.status==='PENDING').length)
const sample=computed(()=>popup.value==='计划详情'?current.value:form.value)
const picture=computed(()=>placement.value==='reels'&&sample.value.reelsImage||sample.value.image)
const stats=computed<Row[]>(()=>data.value.stats||[])
const totals=computed(()=>sum(stats.value))
const daily=computed(()=>Array.from({length:days.value},(_,i)=>{
 let day=new Date();day.setDate(day.getDate()-days.value+1+i)
 const date=[day.getFullYear(),String(day.getMonth()+1).padStart(2,'0'),String(day.getDate()).padStart(2,'0')].join('-')
 return {date,...sum(stats.value.filter(x=>x.day===date))} as Row
}))
const cards=computed(()=>[
 ['有效曝光',fmt(totals.value.views),Eye,'可见率',pct(totals.value.matchedViews,totals.value.displays)],
 ['广告点击',fmt(totals.value.clicks),MousePointer2,'点击率',pct(totals.value.matchedClicks,totals.value.displays)],
 ['广告请求',fmt(totals.value.requests),Radio,'填充率',pct(totals.value.filled,totals.value.requests)],
 [admin.value?'平台收入':pub.value?'媒体收入':'广告消耗',unit(totals.value[metric.value]),Wallet,admin.value?'总消耗':'账户余额',unit(admin.value?totals.value.amount:data.value.owner?.balance)]
] as [string,string,any,string,string][])
const series=computed(()=>[
 {keys:['views','displays'],labels:['有效曝光','展示'],color:'#395fed'},
 {keys:['clicks'],labels:['广告点击'],color:'#8a58db'},
 {keys:['requests','filled'],labels:['广告请求','填充'],color:'#008975'},
 {keys:[metric.value],labels:[cards.value[3][0]+'（元）'],color:'#c77917'}
])
function spark(i:number){
 const values=daily.value.map(x=>x[series.value[i].keys[0]] as number)
 const max=Math.max(...values,1)
 return values.map((x,j)=>(j*84/(values.length-1))+','+(28-25*x/max)).join(' ')
}
const plans=computed<Row[]>(()=>data.value.plans||[])
const pending=computed(()=>plans.value.filter(p=>p.status==='PENDING').length)
const filtered=computed(()=>plans.value.filter(x=>(!state.value||x.status===state.value)&&(!keyword.value||(x.title+x.id).includes(keyword.value))))
const bySite=computed(()=>['news','reels'].map(key=>({key,...sum(stats.value.filter(x=>x.site===key))} as Row)).filter(x=>!pub.value||x.key===data.value.owner?.site))
const content=computed<Row[]>(()=>({
 '结算明细':data.value.ledger,'投放诊断':data.value.requests?.filter((x:Row)=>[x.id,x.slot,x.campaign,x.reason].join(' ').toLowerCase().includes(keyword.value.toLowerCase())),'数据报表':[...daily.value].reverse(),'兴趣档案':data.value.profiles,'会员管理':memberTab.value?applications.value:data.value.members,'广告位':data.value.slots
} as Row)[page.value]||filtered.value)
const rows=computed(()=>content.value.slice((slice.value-1)*10,slice.value*10))
function csv(){
 const source:Row[]=page.value==='结算明细'?content.value.map(x=>({流水号:x.id,时间:x.created,媒体:sites[x.site],计划:x.campaign,事件:x.kind,金额微元:x[metric.value]})):daily.value.map(x=>({日期:x.date,请求:x.requests,填充:x.filled,展示:x.displays,可见曝光:x.views,点击:x.clicks,已关联展示的点击:x.matchedClicks,点击率:pct(x.matchedClicks,x.displays),金额微元:x[metric.value]}))
 if(!source.length)return notify('当前没有可导出的记录',true)
 const txt=[Object.keys(source[0]),...source.map(Object.values)].map(row=>row.join(',')).join('\r\n')
 const link=document.createElement('a');link.href=URL.createObjectURL(new Blob(['\ufeff'+txt],{type:'text/csv;charset=utf-8'}));link.download=page.value+'.csv';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),2000)
}
const processing=ref(false)
async function upload(e:Event){
 const input=e.target as HTMLInputElement,file=input.files?.[0];if(!file)return
 const target=form.value,key=placement.value==='reels'?'reelsImage':'image'
 input.value='';err.value='';processing.value=true
 try{
  if(file.size>8388608||!['image/jpeg','image/png','image/webp'].includes(file.type))throw Error('请选择 8 MB 以内的 JPG、PNG 或 WebP 素材')
  const img=await createImageBitmap(file)
  const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d')!
  const scale=Math.min(1,1440/Math.max(img.width,img.height))
  canvas.width=Math.max(1,Math.round(img.width*scale));canvas.height=Math.max(1,Math.round(img.height*scale))
  ctx.fillStyle='#ffffff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(img,0,0,canvas.width,canvas.height);img.close()
  for(const q of [.88,.74,.59,.42]){
    const encoded=canvas.toDataURL('image/jpeg',q)
    if(encoded.length<950000){target[key]=encoded;return}
  }
  throw Error('图片压缩后仍过大，请降低分辨率')
 }catch(ex:any){err.value=ex.name==='InvalidStateError'?'文件损坏，请重新选择':ex.message}
 finally{processing.value=false}
}
let lastFocus:HTMLElement|null
watch(popup,async value=>{
 document.body.style.overflow=value?'hidden':''
 await nextTick()
 if(value)document.querySelector<HTMLElement>('.dialog')?.focus()
 else lastFocus?.focus({preventScroll:true})
})
watch(memberTab,()=>slice.value=1)
watch(()=>form.value.media,v=>{if(v==='reels'||v==='news')placement.value=v})
function trap(e:KeyboardEvent){
 const nodes=Array.from(document.querySelectorAll<HTMLElement>('.dialog :is(a,button,input,select,textarea):not(:disabled)'))
 if(!nodes.length)return
 if(e.shiftKey&&(document.activeElement===nodes[0]||document.activeElement?.matches('.dialog'))){e.preventDefault();nodes[nodes.length-1]?.focus()}
 else if(!e.shiftKey&&document.activeElement===nodes[nodes.length-1]){e.preventDefault();nodes[0].focus()}
}
function selectProduct(){
 const product=products.value.find(item=>item.id===form.value.productId)
 if(product)Object.assign(form.value,{image:product.coverImage,category:product.category,reelsImage:'',title:product.title})
}
watch([days,site,plan],()=>{slice.value=1;refresh()})
watch([state,keyword],()=>slice.value=1)
onMounted(()=>{
 init();window.addEventListener('hashchange',()=>{hash.value=location.hash;refresh()})
 window.addEventListener('keydown',e=>{if(e.key==='Tab'&&popup.value)trap(e);if(e.key==='Escape'){popup.value='';navOpen.value=false}})
 window.addEventListener('focus',()=>{if(!popup.value&&!busy.value)refresh()})
})
</script>
<template>
<div v-if="loading" class="center"><Activity/> 正在连接聚量智投…</div>
<div v-else-if="!user.id" class="welcome">
  <section class="art"><div class="brand"><i><Activity/></i> 聚量智投 <small>AdPulse</small></div>
    <div class="intro"><span class="eyebrow">ADPULSE　 /　 MEDIA NETWORK</span><h1>让每一次展示<br/>都贴近兴趣<span>。</span></h1><p>从选品到投放，连接商城、资讯与短视频。</p></div>
    <svg viewBox="0 0 680 380" class="waves" aria-hidden="true">
      <defs><linearGradient id="pulse"><stop stop-color="#4896ff"/><stop offset=".55" stop-color="#7de9cf"/><stop offset="1" stop-color="#5c72fb"/></linearGradient></defs>
      <path v-for="n in 38" :key="n" :d="'M-30 '+(185+n*4)+' C145 '+(120-n*4)+',222 '+(445-n*7)+',355 '+(200-n*2)+' S490 '+(90+n*10)+',730 '+(68+n*3)" fill="none" stroke="url(#pulse)" :opacity=".24+n*.013" stroke-width="1.4"/>
    </svg>
    <div class="artLinks"><a v-for="(n,s) in {mall:'星选商城',news:'潮汐资讯',reels:'光年视界'}" :href="'/'+s+'/'" :key="s">{{n}} <ArrowUpRight/></a></div>
  </section>
  <section class="sign"><form @submit.prevent="login()">
    <div class="compact brand"><i><Activity/></i>聚量智投</div>
    <h2>{{registering?'创建个人账号':connection?'关联个性化推荐':'登录工作台'}}</h2>
    <p>{{registering?'账号至少 3 个字符，密码至少 8 位。':connection?'请使用个人账号登录，再确认是否授权。':'选择演示身份，或输入你的平台账号。'}}</p>
    <div class="demo" v-if="!registering"><button v-for="x in (connection?[['user','个人用户 A'],['buyer','个人用户 B']]:demos)" type="button" :class="{picked:name===x[0]}" @click="name=x[0];password='Demo@2026'" :key="x[0]">{{x[1]}}</button></div>
    <label>账号<div class="input"><UserRound/><input v-model="name" required autocomplete="username" placeholder="账号"/></div></label>
    <label>密码<div class="input"><LockKeyhole/><input v-model="password" :type="show?'text':'password'" required :autocomplete="registering?'new-password':'current-password'" placeholder="请输入密码"/><button type="button" @click="show=!show" aria-label="显示或隐藏密码"><EyeOff v-if="show"/><Eye v-else/></button></div></label>
    <div class="checks" v-if="!registering"><label><input type="checkbox" v-model="remember"/> 记住我</label><label><input type="checkbox" v-model="auto"/> 自动登录</label></div>
    <p class="error" v-if="loginError">{{loginError}}</p>
    <button class="primary wide" :disabled="busy">{{busy?'处理中…':registering?'注册并登录':'登录'}}<ArrowRight/></button>
    <button class="link wide" type="button" @click="switchLogin">{{registering?'已有账号，返回登录':'注册个人账号 · 申请运营权限'}}</button>
    <button v-if="!registering&&user.remembered" type="button" class="link wide" @click="login(true)">以 {{user.remembered}} 快速登录</button>
    <div class="muted hint"><ShieldCheck/> 本地演示环境，所有资金均为模拟金额</div>
  </form></section>
</div>
<div v-else-if="connection||role==='USER'" class="center">
  <section class="panel connect">
    <div class="brand"><i><Activity/></i> 聚量智投</div>
    <h2>{{connection?'授权'+(sites[query.get('site')||'']||'本站'):'个性化推荐管理'}}</h2>
    <p v-if="connection">授权后，平台会依据商城浏览与收藏记录，在你关联的新闻和视频站推荐商品。站点各自使用独立标识，随时可以解除关联。</p>
    <p>当前身份 · {{user.username}}　<button class="link" @click="logout">切换账号</button></p>
    <template v-if="connection">
      <button v-if="role==='USER'" class="primary wide" @click="authorize"><Link2/>同意并返回</button>
      <button v-else class="primary wide" @click="logout();name='user';password='Demo@2026'">切换至个人用户授权</button>
      <a class="btn wide" :href="'/'+(sites[query.get('site')||'']?query.get('site'):'ads')+'/'">暂不授权</a>
    </template>
    <template v-else><p>已关联 · {{(data.links||[]).map((x:Row)=>sites[x.site]).join('、')||'暂无'}}</p>
      <div class="row"><a v-for="s in ['mall','news','reels']" :href="'/'+s+'/'" class="btn" :key="s">{{sites[s]}}<ExternalLink/></a></div>
      <button class="btn wide danger" @click="modal('撤回全部授权')">解除全部关联并清空兴趣</button>
      <div class="teamBlock">
       <h3><UsersRound/> 站点运营权限</h3>
       <p v-if="data.application">{{sites[data.application.site]}} · {{states[data.application.status]}} <br v-if="data.application.reason"/>{{data.application.reason}}</p>
       <button v-if="data.application?.status==='APPROVED'" class="primary wide" @click="switchWorkspace(data.application.site==='mall'?'ADVERTISER':'PUBLISHER')">进入运营工作台<ArrowRight/></button>
       <button v-else-if="data.application?.status==='PENDING'" class="btn wide" @click="refresh">刷新审批进度</button>
       <button v-else class="btn wide" @click="modal('申请运营权限',{},{site:'mall'})">申请加入站点团队<ArrowRight/></button>
       <p v-if="syncError" class="error">{{syncError}}</p>
      </div>
    </template>
  </section>
</div>
<div v-else class="workspace">
 <div class="shade" v-if="navOpen" @click="navOpen=false"></div>
 <aside :class="{open:navOpen}">
  <div class="brand"><i><Activity/></i> 聚量智投</div>
  <div class="account"><div class="avatar">{{user.username?.slice(0,1).toUpperCase()}}</div><div><strong>{{showName}}</strong><small>{{user.username}}</small></div></div>
  <small class="sectionName">工作台</small>
  <nav><button v-for="[label,icon] in nav" :key="label" :class="{active:page===label}" @click="go(label)"><component :is="icon"/>{{label}}<em v-if="label==='广告审核'&&pending">{{pending}}</em><em v-if="label==='会员管理'&&incoming">{{incoming}}</em></button></nav>
  <small class="sectionName">关联站点</small>
  <nav><a v-for="[s,icon] in ([['mall',Store],['news',Newspaper],['reels',MonitorPlay]] as [string,any][])" :href="'/'+s+'/'" target="_blank" :key="s"><component :is="icon"/>{{sites[s]}}<ArrowUpRight class="away"/></a></nav>
  <button v-if="team" class="exit" @click="switchWorkspace()"><UserRound/>返回个人中心</button>
  <button class="exit" @click="logout"><LogOut/>退出登录</button>
 </aside>
 <main>
  <header><button class="mobile" @click="navOpen=true" aria-label="展开菜单"><Menu/></button><span>聚量智投</span><ChevronRight/><b>{{page}}</b><div class="grow"></div><button v-if="admin" class="reviewShortcut" @click="go('广告审核');state='PENDING'"><Clock3/>待审核 <b>{{pending}}</b></button><span class="status"><i/>模拟数据 <span>{{updated}}</span></span><button @click="refresh" :disabled="syncing" aria-label="刷新数据" title="刷新数据"><RefreshCw :class="{rotating:syncing}"/></button><span class="avatar">{{user.username?.slice(0,1).toUpperCase()}}</span></header>
  <article>
   <div class="title"><div><h1>{{page==='概览'?'投放概览':page}}</h1><small v-if="page==='概览'">{{pub?showName:sites[site]||'全部媒体'}}　/　{{daily[0].date}} 至 {{daily[daily.length-1].date}}</small></div>
    <div class="row">
     <button v-if="advertiser" class="btn" @click="modal('模拟充值',{}, {amount:500})"><Banknote/>充值</button>
     <button v-if="advertiser" class="primary" @click="newPlan()"><Plus/>新建计划</button>
     <button v-if="pub&&page==='广告位'" class="primary" @click="modal('新增广告位')"><Plus/>新增广告位</button>
     <template v-if="['概览','结算明细','数据报表'].includes(page)">
      <select v-if="!pub" v-model="site" aria-label="媒体"><option value="">全部媒体</option><option value="news">潮汐资讯</option><option value="reels">光年视界</option></select>
      <select v-if="!pub" v-model="plan" aria-label="计划"><option value="">全部计划</option><option v-for="p in plans" :key="p.id" :value="p.id">{{p.title}}</option></select>
      <select v-model="days" aria-label="日期"><option :value="1">今天</option><option v-for="i in [7,14,30]" :value="i" :key="i">近 {{i}} 天</option></select>
      <button v-if="page!=='概览'" class="primary" @click="csv"><Download/>导出 CSV</button>
     </template>
    </div>
   </div>
   <div v-if="syncError" class="panel empty"><AlertCircle/>{{syncError}} <button class="link" @click="refresh">重试</button></div>
   <template v-else>
   <template v-if="page==='概览'">
    <div class="metrics"><button class="panel metric" v-for="([label,value,icon,sub,v],i) in cards" :key="i" :aria-pressed="trend===i" :style="{'--accent':series[i].color}" @click="trend=i"><div><span>{{label}}</span><i :class="'m'+i"><component :is="icon"/></i></div><strong>{{value}}</strong><small :title="i < 2?'仅统计可与展示记录匹配的事件':''">{{sub}}　<b>{{v}}</b></small><svg v-if="days>1" class="spark" viewBox="0 0 84 32" aria-hidden="true"><polyline :points="spark(i)" stroke="currentColor" fill="none" stroke-linejoin="round" stroke-width="2"/></svg></button></div>
    <div class="feature">
     <section class="panel trend"><div class="chartTitle"><h3>投放趋势</h3><div class="segment"><button v-for="(label,i) in ['曝光','点击','请求','金额']" :key="i" :aria-pressed="trend===i" @click="trend=i">{{label}}</button></div></div><Trend :rows="daily" :config="series[trend]" :money="trend===3"/></section>
     <section class="panel media"><h3>媒体表现</h3><small>按有效曝光占比</small>
      <div class="donut" :style="{background:totals.views?'conic-gradient(#3566ef '+100*bySite[0].views/totals.views+'%,#27b99e 0)':'#e8ecf6'}"><div><small>有效曝光</small><strong>{{fmt(totals.views)}}</strong></div></div>
      <button v-for="x in bySite" :key="x.key" class="legend" :disabled="pub" :aria-pressed="site===x.key" @click="site=site===x.key?'':x.key"><i/>{{sites[x.key]}}<b>{{fmt(x.views)}}</b><span>{{pct(x.views,totals.views)}}</span></button>
     </section>
    </div>
   </template>
   <section class="panel tablepanel">
    <div class="tabtitle" v-if="page==='概览'"><h3>{{pub?'广告位表现':admin?'最近提交':'投放计划'}}</h3><button class="link" @click="go(pub?'广告位':admin?'广告审核':'投放计划')">查看全部 <ChevronRight/></button></div>
    <div class="tabtitle" v-else-if="['广告审核','投放计划'].includes(page)">
      <div class="row"><button v-for="x in ['','PENDING','APPROVED','PAUSED','REJECTED']" :key="x" :class="['tab',{picked:state===x}]" @click="state=x">{{states[x]||'全部'}}</button></div>
      <div class="input search"><Search/><input placeholder="搜索标题或编号" v-model="keyword"/></div>
    </div>
    <div class="tabtitle" v-else-if="page==='会员管理'"><div class="segment"><button :aria-pressed="!memberTab" @click="memberTab=false">站点会员</button><button :aria-pressed="memberTab" @click="memberTab=true">运营申请 · {{incoming}} 待审</button></div></div>
    <div class="tabtitle" v-else-if="page==='投放诊断'"><small>最近 100 次广告请求</small><div class="input search"><Search/><input v-model="keyword" placeholder="搜索请求、广告位或结果"/></div></div>
    <div class="tableWrap" tabindex="0" aria-label="可横向滚动查看表格">
     <table v-if="(page==='概览'&&!pub)||['广告审核','投放计划'].includes(page)">
      <thead><tr><th>广告计划</th><th>审核状态</th><th>计费方式</th><th>日限额</th><th>消耗 / 总预算</th><th>操作</th></tr></thead>
      <tbody><tr v-for="p in (page==='概览'?filtered.slice(0,4):rows)" :key="p.id">
       <td><button class="creative" @click="modal('计划详情',p)"><img :src="p.image" alt=""/><div><b>{{p.title}}</b><small>#{{p.id}}　{{categories[p.category]}}</small></div></button></td>
       <td><span class="pill" :class="p.status">{{states[p.status]}}</span></td><td>{{p.mode}} · {{currency(p.price)}}</td><td>{{currency(p.daily)}}</td><td>{{currency(p.spent)}} / {{currency(p.budget)}}<progress :value="p.spent" :max="p.budget" aria-label="预算使用比例"></progress></td>
       <td><button class="link" @click="modal('计划详情',p)">{{admin&&p.status==='PENDING'?'审核':'查看'}}</button>
       <button v-if="advertiser&&!p.reason&&['APPROVED','PAUSED'].includes(p.status)" class="link" @click="action('toggle',{id:p.id})">{{p.status==='PAUSED'?'继续':'暂停'}}</button>
       <button v-if="advertiser&&p.status==='REJECTED'" class="link" @click="newPlan(p)">修改重提</button></td>
      </tr></tbody>
     </table>
     <table v-else-if="page==='会员管理'&&memberTab"><thead><tr><th>申请编号</th><th>账号</th><th>站点</th><th>申请时间</th><th>状态</th><th>操作</th></tr></thead>
     <tbody><tr v-for="x in rows" :key="x.id"><td>#{{x.id}}</td><td>{{x.username}}</td><td>{{sites[x.site]}}</td><td>{{x.created}}</td><td><span class="pill" :class="x.status">{{states[x.status]}}</span></td><td><button class="link" @click="modal('运营申请',x)">{{x.status==='PENDING'?'审批':'详情'}}</button></td></tr></tbody></table>
     <table v-else-if="page==='会员管理'"><thead><tr><th>会员</th><th>类型</th><th>账户余额</th><th>状态</th><th>操作</th></tr></thead>
      <tbody><tr v-for="x in rows" :key="x.site"><td>{{x.name}}</td><td>{{x.site==='mall'?'电商':'媒体'}}</td><td>{{unit(x.balance)}}</td><td>{{x.status==='ACTIVE'?'正常':'已冻结'}}</td><td><button class="link" @click="modal('变更会员状态',x)">{{x.status==='ACTIVE'?'冻结':'恢复'}}</button></td></tr></tbody></table>
     <table v-else-if="page==='兴趣档案'"><thead><tr><th>用户代号</th><th>类目</th><th>行为数</th><th>兴趣分</th><th>最近更新</th><th>操作</th></tr></thead><tbody><tr v-for="x in rows" :key="x.uid+x.category"><td>U-{{x.uid}}</td><td>{{categories[x.category]}}</td><td>{{x.activity}}</td><td>{{x.score}}</td><td>{{x.updated}}</td><td><button class="link" @click="modal('调整兴趣权重',x,{weight:Math.round(x.score)})">修正</button></td></tr></tbody></table>
     <table v-else-if="page==='投放诊断'"><thead><tr><th>请求编号</th><th>请求时间</th><th>广告位</th><th>用户</th><th>命中计划</th><th>匹配结果</th><th>操作</th></tr></thead><tbody><tr v-for="x in rows" :key="x.id"><td>#{{x.id}}</td><td>{{x.created}}</td><td>{{x.slot}}</td><td>{{x.uid?'U-'+x.uid:'未关联'}}</td><td>{{x.campaign||'—'}}</td><td>{{x.reason}}</td><td><button class="link" @click="modal('请求详情',x)">追踪</button></td></tr></tbody></table>
     <table v-else-if="page==='结算明细'"><thead><tr><th>流水号</th><th>时间</th><th>广告位</th><th>计划</th><th>事件</th><th>请求编号</th><th v-if="!pub">消耗</th><th v-if="!advertiser">媒体收入</th><th v-if="admin">平台收入</th></tr></thead>
      <tbody><tr v-for="x in rows" :key="x.id"><td>{{x.id}}</td><td>{{x.created}}</td><td>{{x.slot}}</td><td>#{{x.campaign}}</td><td>{{x.kind==='CLICK'?'点击':'可见曝光'}}</td><td>{{x.request_id}}</td><td v-if="!pub">{{x.amount/1e6}}</td><td v-if="!advertiser">{{x.income/1e6}}</td><td v-if="admin">{{x.fee/1e6}}</td></tr></tbody></table>
     <table v-else-if="page==='数据报表'"><thead><tr><th>日期</th><th>请求</th><th>填充率</th><th>展示</th><th>有效曝光</th><th>点击</th><th>点击率</th><th>{{cards[3][0]}}</th></tr></thead><tbody><tr v-for="x in rows" :key="x.date"><td>{{x.date}}</td><td>{{fmt(x.requests)}}</td><td>{{pct(x.filled,x.requests)}}</td><td>{{fmt(x.displays)}}</td><td>{{fmt(x.views)}}</td><td>{{fmt(x.clicks)}}</td><td>{{pct(x.matchedClicks,x.displays)}}</td><td>{{unit(x[metric])}}</td></tr></tbody></table>
     <table v-else><thead><tr><th>广告位</th><th>标识</th><th>所属媒体</th><th>状态</th><th>有效曝光</th><th>操作</th></tr></thead><tbody><tr v-for="x in (page==='概览'?data.slots:rows)" :key="x.code"><td>{{x.label}}</td><td>{{x.code}}</td><td>{{sites[x.site]}}</td><td>{{x.enabled?'启用':'暂停'}}</td><td>{{fmt(sum(stats.filter(s=>s.slot===x.code)).views)}}</td><td><button class="link" @click="modal('广告位接入',x)">接入</button><button v-if="pub" class="link" @click="action('slot',{code:x.code})">{{x.enabled?'暂停':'启用'}}</button></td></tr></tbody></table>
    </div>
    <div class="empty" v-if="page!=='概览'&&!rows.length"><Layers/>暂无匹配记录</div>
    <div class="pager" v-if="page!=='概览'&&content.length>10"><small>共 {{content.length}} 条</small><button class="btn" :disabled="slice===1" @click="slice--">上一页</button>{{slice}} / {{Math.ceil(content.length/10)}}<button class="btn" :disabled="slice*10>=content.length" @click="slice++">下一页</button></div>
   </section>
   </template>
  </article>
 </main>
</div>
<div class="overlay" v-if="popup" @click.self="popup=''"><section class="dialog panel" tabindex="-1" :aria-label="popup" role="dialog" aria-modal="true">
 <div class="tabtitle"><h3>{{popup}}</h3><button @click="popup=''" aria-label="关闭"><X/></button></div>
 <div class="body">
  <template v-if="popup==='计划详情'||popup==='新建投放计划'">
   <div class="chartTitle"><b>素材预览</b><div class="segment"><button v-for="s in ['news','reels']" :key="s" :aria-pressed="placement===s" :disabled="sample.media!=='all'&&sample.media!==s" @click="placement=s">{{sites[s]}}</button></div></div>
   <div :class="['preview',placement]"><img :src="picture" alt="广告素材"/><div><small>广告 · 星选商城</small><h3>{{sample.title||'在这里预览推广文案'}}</h3><a class="link" target="_blank" :href="'/mall/#/product/'+sample.productId">查看商品 <ArrowUpRight/></a></div></div>
  </template>
  <template v-if="popup==='申请运营权限'">
    <form @submit.prevent="action('apply',form,'申请已提交')"><label>申请站点<select v-model="form.site"><option v-for="s in ['mall','news','reels']" :value="s" :key="s">{{sites[s]}}</option></select></label>
    <label>职责与申请理由<textarea maxlength="180" v-model.trim="form.note" placeholder="请说明你的工作内容，供管理员核实" required></textarea></label>
    <small>审批通过后可管理该站点的{{form.site==='mall'?'投放计划、模拟余额':'广告位'}}及报表。个人推荐授权保持独立。</small>
    <button class="primary wide" :disabled="busy||!form.note">提交申请</button></form>
  </template>
  <template v-else-if="popup==='运营申请'">
   <h3>{{current.username}} · {{sites[current.site]}}</h3><p>{{current.note}}</p>
   <p>{{states[current.status]}}　{{current.reviewed||current.created}} {{current.reason}}</p>
   <template v-if="['APPROVED','PENDING'].includes(current.status)">
    <small>批准后可操作该站的{{current.site==='mall'?'投放计划和模拟余额':'广告位'}}并查看账单。请先核实申请人身份。</small>
    <label>处理意见<textarea v-model.trim="form.reason" maxlength="180" placeholder="驳回或收回权限时必填"></textarea></label>
    <div class="row"><button class="btn danger" :disabled="busy||!form.reason" @click="action('application',{id:current.id,status:current.status==='APPROVED'?'REVOKED':'REJECTED',reason:form.reason})">{{current.status==='APPROVED'?'收回权限':'驳回'}}</button>
    <button v-if="current.status==='PENDING'" class="primary" :disabled="busy" @click="action('application',{id:current.id,status:'APPROVED'})">批准加入</button></div>
   </template>
  </template>
  <template v-else-if="popup==='请求详情'">
    <h3>{{sites[current.site]}} · #{{current.id}}</h3><p>{{current.created}}　{{current.slot}}</p><p>{{current.reason}}　{{plans.find(x=>x.id===current.campaign)?.title}}</p>
    <div class="eventRow"><span v-for="(label,key) in {DISPLAY:'展示',VIEWABLE:'可见曝光',CLICK:'点击'}" :key="key" :class="['pill',{'APPROVED':current.steps?.includes(key)}]">{{label}} · {{current.steps?.includes(key)?'已回传':'未回传'}}</span></div>
    <p>{{current.kind?'已结算 '+(current.amount/1e6)+' 元':'暂无结算流水'}}</p>
  </template>
  <template v-else-if="popup==='计划详情'">
    <p>{{categories[current.category]}}　{{current.mode}} {{currency(current.price)}}　{{states[current.status]}}</p>
    <p>投放媒体　{{sites[current.media]||'全部媒体'}}　　日限额 {{currency(current.daily)}}</p>
    <p>投放日期　{{current.startDate||'即日起'}} ～ {{current.endDate||'不限期'}}</p>
    <p>累计消耗　{{currency(current.spent)}} / {{currency(current.budget)}}</p>
    <p v-if="current.reason" class="error">{{current.reason}}</p>
    <template v-if="admin&&['PENDING','APPROVED'].includes(current.status)">
      <label>处理理由（驳回、下线时必填）<input v-model="form.reason" maxlength="180" placeholder="填写具体原因，方便商家修正"/></label>
      <div class="row"><button class="btn danger" @click="action('review',{id:current.id,status:current.status==='PENDING'?'REJECTED':'PAUSED',reason:form.reason})">{{current.status==='PENDING'?'驳回':'紧急下线'}}</button>
      <button class="primary" v-if="current.status==='PENDING'" @click="action('review',{id:current.id,status:'APPROVED'})"><Check/>审核通过</button></div>
    </template>
  </template>
  <form v-else-if="popup==='新建投放计划'" @submit.prevent="action('create',form,'已提交审核')">
   <label>广告标题<input v-model="form.title" maxlength="80" required placeholder="输入推广文案"/></label>
   <div class="pair"><label>商城在售商品<select v-model="form.productId" required @change="selectProduct"><option v-for="item in products" :key="item.id" :value="item.id">#{{item.id}} {{item.title}}</option></select></label>
   <label>兴趣类目<select v-model="form.category"><option v-for="(v,k) in categories" :key="k" :value="k">{{v}}</option></select></label></div>
   <label>{{placement==='news'?'通用素材':'视频站专用素材'}} · {{processing?'压缩中…':'JPG / PNG / WebP，最多 8 MB'}}<input type="file" :disabled="processing" accept="image/jpeg,image/png,image/webp" @change="upload"/></label>
   <small v-if="placement==='reels'"><button type="button" v-if="form.reelsImage" class="link" @click="form.reelsImage=''">恢复通用素材</button><template v-else>未上传时沿用通用素材</template></small>
   <div class="pair">
    <label>计费方式<select v-model="form.mode"><option>CPC</option><option>VCPM</option></select></label>
    <label>{{form.mode==='CPC'?'每次点击':'每千次可见曝光'}}（元）<input required type="number" v-model="form.price" step="0.01" min=".01"/></label>
    <label>日限额（元）<input required type="number" v-model="form.daily" step="0.01" min=".01"/></label>
    <label>总预算（元）<input required type="number" v-model="form.budget" step="0.01" min=".01"/></label>
    <label>开始日期<input type="date" v-model="form.startDate"/></label>
    <label>结束日期<input type="date" v-model="form.endDate"/></label>
   </div>
   <label>投放媒体<select v-model="form.media"><option value="all">全部媒体</option><option value="news">潮汐资讯</option><option value="reels">光年视界</option></select></label>
   <button class="primary wide" :disabled="busy||processing||fetchingProducts||!products.length">提交审核</button>
  </form>
  <template v-else-if="popup==='调整兴趣权重'"><p>用户 U-{{current.uid}} · {{categories[current.category]}}</p><label>新权重（0 表示清除该类目）<input type="number" v-model="form.weight" min="0" max="100"/></label><button class="primary wide" @click="action('profile',{uid:current.uid,category:current.category,...form})">确认修正</button></template>
  <template v-else-if="popup==='模拟充值'"><label>充值金额（元）<input type="number" v-model="form.amount" min="1"/></label><button class="primary wide" @click="action('fund',form,'已计入模拟余额')">确认模拟充值</button></template>
  <template v-else-if="popup==='新增广告位'"><label>名称<input v-model="form.label" placeholder="例如 频道首屏"/></label><label>调用标识<input v-model="form.code" placeholder="例如 NEWS_HOME"/></label><button class="primary wide" @click="action('slot',form)">保存</button></template>
  <template v-else-if="popup==='广告位接入'"><p>在 {{sites[current.site]}} 引入 /{{current.site}}/sdk.js 后，通过以下代码获取素材。</p><pre>const ad = await Eco.request('{{current.code}}')
if (ad) {
  const cleanup = Eco.observe(el, ad)
  el.onclick = () => Eco.click(ad)
}</pre><small>挂载素材后开始观察，卸载时调用 cleanup()。空结果隐藏广告位。</small></template>
  <template v-else-if="popup==='变更会员状态'"><p>{{current.status==='ACTIVE'?'冻结后将停止相关广告投放。':'恢复后可继续使用投放服务。'}}请确认变更 {{current.name}} 的状态。</p><button class="primary wide" @click="action('member',{site:current.site,status:current.status==='ACTIVE'?'FROZEN':'ACTIVE'})">确认变更</button></template>
  <template v-else-if="popup==='撤回全部授权'"><p>全部站点将停止使用现有兴趣档案，该档案将被清空。</p><button class="primary wide" @click="action('forget',{})">确认撤回</button></template>
  <p class="error" v-if="err">{{err}}</p>
 </div>
</section></div>
<div v-if="msg" class="toast" role="status"><AlertCircle v-if="failure"/><CircleCheck v-else/>{{msg}}</div>
</template>