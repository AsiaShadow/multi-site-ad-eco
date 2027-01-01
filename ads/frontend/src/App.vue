<script setup lang="ts">
import {reportExamples} from './reportExamples'
import CommerceAccess from './CommerceAccess.vue'
import FilterSearch from './FilterSearch.vue'
import InterestCenter from './InterestCenter.vue'
import MerchantSignupModal from './MerchantSignupModal.vue'
import NoCodeCampaignForm from './NoCodeCampaignForm.vue'
import PublisherEmbedModal from './PublisherEmbedModal.vue'
import SiteAccess from './SiteAccess.vue'
import SiteCenter from './SiteCenter.vue'
import {Globe2,Network,Presentation} from 'lucide-vue-next'
import {defineAsyncComponent,nextTick,ref,computed,onMounted,watch,shallowRef} from 'vue'
import {Activity, LayoutDashboard, Megaphone, Wallet, Newspaper, MonitorPlay, UsersRound, SlidersHorizontal, ScanSearch, ShieldCheck, LogOut, Menu, ChevronRight, ChevronDown, ArrowRight, ArrowUpRight, CircleCheck, MousePointer2, ChartNoAxesCombined, Layers, X, Plus, Download, RefreshCw, Eye, EyeOff, Clock3, BadgeCheck, Store, Link2, Radio, AlertCircle, CalendarDays, Check, UserRound, LockKeyhole, ExternalLink, Banknote, PanelsTopLeft, Image as ImageIcon} from 'lucide-vue-next'
const Operations=defineAsyncComponent(()=>import('./Operations.vue'))
const Measurement=defineAsyncComponent(()=>import('./Measurement.vue'))
const Reconciliation=defineAsyncComponent(()=>import('./Reconciliation.vue'))
const SitePolicy=defineAsyncComponent(()=>import('./SitePolicy.vue'))
const managing=ref(false)
const SiteAddresses=defineAsyncComponent(()=>import('./SiteAddresses.vue'))
const addressDirty=ref(false)
function leaveAddresses(){
 return !addressDirty.value||window.confirm('有尚未保存的站点地址，确定放弃修改？')
}
const DeveloperCenter=defineAsyncComponent(()=>import('./DeveloperCenter.vue'))
const CommerceApply=defineAsyncComponent(()=>import('./CommerceApply.vue'))
const DraftInvite=defineAsyncComponent(()=>import('./DraftInvite.vue'))
const CommerceReview=defineAsyncComponent(()=>import('./CommerceReview.vue'))
const CommerceLaunch=defineAsyncComponent(()=>import('./CommerceLaunch.vue'))
const Trend=defineAsyncComponent(()=>import('./Trend.vue'))
type Row=Record<string,any>
const categories:Row={sports:'运动跑步',audio:'音频设备',camera:'摄影器材',outdoor:'户外露营'}
const marketplaces:Row={TAOBAO:'淘宝',TMALL:'天猫',JD:'京东',AMAZON:'Amazon'}
const reviewPresets=['落地页无法访问或商品已下架','推广素材不清晰或含违规引导','店铺名称与商品详情不一致','请补充商品合法推广说明']
const builtins:Row={mall:'星选商城',news:'潮汐资讯',reels:'光年视界',ads:'聚量智投'}
const sites=computed<Row>(()=>({...builtins,...Object.fromEntries((data.value.directory||[]).map((s:Row)=>[s.site,s.name]))}))
const mediaDirectory=computed<Row[]>(()=>(data.value.directory||[]).filter((s:Row)=>s.kind==='PUBLISHER'))
const mediaKeys=computed<string[]>(()=>mediaDirectory.value.map(s=>s.site))
const availableMedia=computed(()=>mediaDirectory.value.filter(m=>m.status==='ACTIVE'))
const merchantProfile=computed<Row|null>(()=>data.value.merchant||null)
const buyerReady=computed(()=>advertiser.value && Boolean(data.value.owner?.site||merchantProfile.value))
const externalBuyer=computed(()=>buyerReady.value && Boolean(merchantProfile.value))
const shopSite=computed(()=>advertiser.value&&data.value.commerceLaunch)
const roles:Row={ADMIN:'平台管理员',ADVERTISER:'广告主',PUBLISHER:'发布商'}
const organizations=ref<Row[]>([])
const orgKind=ref('PUBLISHER')
const eligible=computed(()=>organizations.value.filter(o=>o.kind===orgKind.value))
// Windows packages use the server build. Their account passwords are generated per installation.
const demoLogin=import.meta.env.MODE!=='server'
const demoPublisher=ref('news')
function selectDemo(key:string){
 if(!demoLogin)return
 name.value=key==='publisher'?demoPublisher.value:key
 password.value='Demo@2026'
}
async function loadOrgs(){
 try{organizations.value=(await api('console/organizations')).items;joinSite.value=eligible.value[0]?.site||''}
 catch(e:any){loginError.value=e.message}
}
watch(orgKind,()=>{joinSite.value=eligible.value[0]?.site||''})
const states:Row={PENDING:'待审核',APPROVED:'已通过',REJECTED:'已驳回',PAUSED:'已暂停',REVOKED:'权限已收回'}
const demos=[['admin','管理员'],['advertiser','广告主'],['publisher','发布商']]
const joinSite=ref('mall'),joinNote=ref(''),joinSent=ref(false)

const user=ref<Row>({}),data=shallowRef<Row>({}),loading=ref(true),busy=ref(false)
const name=ref(''),password=ref(''),show=ref(false),auto=ref(false),remember=ref(false)
const popup=ref(''),msg=ref(''),failure=ref(false),loginError=ref(''),navOpen=ref(false),page=ref('概览')
const registering=ref(false),syncing=ref(false),syncError=ref(''),updated=ref('')
const workspace=ref('')
const demoFocus=ref(0)
function visitInterests(destination:string,id:number){
 demoFocus.value=id
 go(destination)
}
const role=computed(()=>workspace.value?'ADVERTISER':user.value.role),admin=computed(()=>role.value==='ADMIN'),pub=computed(()=>role.value==='PUBLISHER'),advertiser=computed(()=>role.value==='ADVERTISER')
const nav=computed(()=>[
 ['概览',LayoutDashboard],
 ...(!pub.value?[[admin.value?'广告审核':'投放计划',Megaphone]]:[]),
 ...(shopSite.value?[['商城接入',Store]]:[]),
 ...(admin.value? [['会员管理',UsersRound],['兴趣档案',SlidersHorizontal],['演示中心',Presentation],['投放诊断',ScanSearch],['站点地址',Network]]:[]),
 ...(!advertiser.value?[['站点管理',Globe2]]:[]),
 ...(!advertiser.value?[['广告位',PanelsTopLeft],['开发者中心',Activity]]:[]),
 ...(!pub.value?[['转化追踪',MousePointer2]]:[]),
 ...(advertiser.value&&merchantProfile.value?[['我的店铺',Store]]:[]),
 ...(!advertiser.value||data.value.cases?.length?[['流量复核',ShieldCheck]]:[]),
 ...(!pub.value?[[admin.value?'投放复核':'审核记录',Clock3]]:[]),
 ['数据报表',ChartNoAxesCombined],['结算明细',Wallet]
] as [string,any][])
const days=ref(7),site=ref(''),plan=ref(''),state=ref(''),keyword=ref(''),slice=ref(1),form=ref<Row>({}),current=ref<Row>({}),err=ref('')
function labelRows(wrap:HTMLElement){
 const table=wrap.querySelector('table')
 if(!table?.tHead)return
 const headings=Array.from(table.tHead.rows[0].cells,c=>c.textContent||'')
 for(const row of Array.from(table.tBodies[0]?.rows||[])){
   Array.from(row.cells).forEach((cell,i)=>cell.dataset.label=headings[i]||'')
 }
}
const vStack={mounted:labelRows,updated:labelRows}
const feedbackCount=computed(()=>data.value.cases?.filter((x:Row)=>x.unread).length||0)
const siteQueue=computed(()=>data.value.intakes?.filter((x:Row)=>x.status==='PENDING').length||0)
const onSites=computed(()=>page.value==='站点管理')
const activeSites=computed(()=>mediaDirectory.value.filter(x=>x.status==='ACTIVE'))
const hasChildPublishers=(siteCode:string)=>Boolean((data.value.members||[]).some((m:Row)=>m.publisher_site===siteCode))
function openCommerceBySite(siteCode:string){
 const found=(data.value.members||[]).find((m:Row)=>m.site===siteCode)
 modal('电商接入',found||current.value)
}
async function refreshCommerceMember(){
 const targetSite=current.value.site
 await refresh()
 if(targetSite){
  const latest=(data.value.members||[]).find((m:Row)=>m.site===targetSite)
  if(latest)current.value=latest
 }
}
async function toggleCommercePrivacy(enabled:boolean){
 await action('partner-privacy',{site:current.value.site,enabled},enabled?'已开通合作广告权限':'已停用合作广告权限')
}
function openRotateFromCommerce(){
 modal('轮换凭证',current.value)
}
function visitSite(key:string,target:string){popup.value='';site.value=key;go(target)}
function finishSite(message:string){popup.value='';notify(message);refresh()}
function returnShopLogin(account:string){
 popup.value='';name.value=account;password.value='';loginError.value=''
}
async function issueShopKeys(){
 if(busy.value||!shopSite.value?.ownerAccess)return
 busy.value=true
 const site=shopSite.value.site
 try{
   const result=await api('console/commerce-keys',{site})
   if(shopSite.value?.site!==site)return
   modal('保存接入凭证',{site,kind:'ADVERTISER',origin:shopSite.value.origin,shop:true})
   secret.value=result.key;sandboxSecret.value=result.sandboxKey
   await refresh()
 }catch(e:any){notify(e.message,true)}
 finally{busy.value=false}
}
const showName=computed(()=>pub.value?data.value.owner?.name:(merchantProfile.value?.name||roles[role.value]))
const rejectedPlansCount=computed(()=>plans.value.filter(p=>p.status==='REJECTED').length)
const currency=(n:number)=>'¥'+Number(n||0).toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2})
const unit=(n:number)=>currency(n/1e6)
const fmt=(n:number)=>Number(n||0).toLocaleString('zh-CN')
const pct=(a:number,b:number)=>b?(a/b*100).toFixed(2)+'%':'—'
const metric=computed(()=>pub.value?'income':admin.value?'fee':'amount')
let timer:number
function notify(text:string,bad=false){failure.value=bad;msg.value=text;clearTimeout(timer);timer=window.setTimeout(()=>msg.value='',3400)}
async function api(path:string,body?:Row){
 const headers=new Headers()
 if(workspace.value&&path.startsWith('console/'))headers.set('X-Workspace',workspace.value)
 if(body)headers.set('Content-Type','application/json')
 const res=await fetch('/ads/api/'+path,{headers,method:body?'POST':'GET',body:body?JSON.stringify(body):undefined,cache:'no-store'})
 const j=await res.json().catch(()=>({error:'接口响应异常'}))
 if(!res.ok){if(res.status===401&&path!=='login'){user.value={};popup.value='';data.value={}};throw Error(j.error||'加载失败')}
 return j
}
let version=0
function switchWorkspace(next=''){
 workspace.value=next
 products.value=[];form.value={};current.value={}
 data.value={};site.value='';plan.value='';popup.value='';go('概览');refresh()
}
function switchLogin(){
 if(!registering.value)loadOrgs()
 joinSent.value=false;registering.value=!registering.value;name.value='';password.value='';loginError.value='';auto.value=false;remember.value=false
}
async function refresh(){
 if(!user.value.id)return
 const v=++version;syncing.value=true;syncError.value=''
 try{const j=await api('console/dashboard?'+new URLSearchParams({days:String(days.value),site:site.value,plan:plan.value}));if(v===version){data.value=j;updated.value=new Date().toLocaleTimeString('zh-CN',{hour12:false})}}
 catch(e:any){if(v===version){data.value={};syncError.value=e.message}}
 finally{if(v===version)syncing.value=false}
}
async function init(){
 try{user.value=await api('me');if(user.value.remembered)name.value=user.value.remembered;await refresh()}
 catch(e:any){loginError.value=e.message}finally{loading.value=false}
 if(!user.value.id){
   const join:Record<string,string>={'#join-publisher':'网站入驻','#join-commerce':'电商平台入驻','#join-merchant':'商家开户投放'}
   if(join[location.hash]){modal(join[location.hash]);history.replaceState(null,'',location.pathname+location.search)}
 }
}
async function login(resume=false){
 busy.value=true;loginError.value=''
 try{
  if(registering.value){
    await api('console/enroll',{username:name.value,password:password.value,site:joinSite.value,note:joinNote.value})
    switchLogin();joinSent.value=true;joinNote.value='';return
  }
  user.value=await api(resume?'resume':'login',{username:name.value,password:password.value,auto:auto.value,remember:remember.value})
  registering.value=false;switchWorkspace()
 }catch(e:any){loginError.value=e.message}finally{busy.value=false}
}
async function onMerchantRegistered(payload:{username:string;password:string;site:string;name:string}){
 popup.value=''
 busy.value=true;loginError.value=''
 try{
  user.value=await api('login',{username:payload.username,password:payload.password,auto:false,remember:false})
  registering.value=false;switchWorkspace()
  notify(`欢迎加入聚量智投，${payload.name} 已开通自助投放工作台`)
 }catch(e:any){
  name.value=payload.username
  loginError.value=e.message||'账号已开通，请使用刚注册的账号登录'
 }finally{busy.value=false}
}
async function finishNoCodePlan(message:string){
 popup.value=''
 await refresh()
 notify(message)
}
async function logout(){
 if(!leaveAddresses())return
 await api('logout',{});workspace.value='';user.value={};data.value={};version++;site.value='';plan.value='';state.value='';popup.value='';form.value={};products.value=[];fetchingProducts.value=false;password.value='';navOpen.value=false
}

function go(p:string){if(p!==page.value&&!leaveAddresses())return;page.value=p;popup.value='';memberTab.value=false;navOpen.value=false;keyword.value='';state.value='';slice.value=1;window.scrollTo(0,0)}
function modal(title:string,row:Row={},fields:Row={}){
 lastFocus=document.activeElement as HTMLElement
 current.value=row;form.value={...fields};popup.value=title;err.value='';placement.value=mediaDirectory.value.find(d=>d.site===(row.media||fields.media))?.creativeFormat==='VERTICAL'?'reels':'news'
}
const products=shallowRef<Row[]>([]),fetchingProducts=ref(false)
async function newPlan(x?:Row,preferred?:number){
 if(!buyerReady.value)return
 fetchingProducts.value=false;products.value=[]
 if(externalBuyer.value){
  modal('新建投放计划',x||{}, {})
  return
 }
 if(shopSite.value){
  const shop=shopSite.value
  const available=shop.items.filter((item:Row)=>shop.checkedAt||item.manual&&shop.ownerAccess&&shop.manualAccess)
  if(!shop.planAccess||!available.length){
   go('商城接入');notify(!shop.planAccess?'请联系管理员核对投放权限':'请先录入商品或完成接口同步');return
  }
  products.value=available
  const product=available.find((item:Row)=>item.id===(preferred??x?.productId))||available[0]
  modal('新建投放计划',{}, {
   productId:product.id,category:product.category,title:product.title,landing:product.landing,
   image:'',mode:'CPC',price:.5,budget:500,daily:50,media:'all',policy:'BROAD',
   ...(x&&x.productId===product.id?{title:x.title,image:x.image,reelsImage:x.reelsImage,media:x.media,price:x.price,budget:x.budget,daily:x.daily,previousId:x.id}:{}),
   requestId:crypto.randomUUID()
  })
  return
 }
 const p=x||{productId:1,category:'sports',image:'/mall/images/prod-1-shoe.jpg',mode:'CPC',price:.5,budget:500,daily:50,media:'all'}
 modal('新建投放计划',{}, {...p,requestId:crypto.randomUUID()})
 const target=form.value
 fetchingProducts.value=true
 try{
  const split=data.value.mallOrigin&&data.value.mallOrigin!==location.origin
  let items:Row[]
  if(split){
   const response=await fetch('/ads/mall-products.jsp',{headers:workspace.value?{'X-Workspace':workspace.value}:{},cache:'no-store',signal:AbortSignal.timeout(9000)})
   const result=await response.json().catch(()=>({}))
   if(!response.ok)throw Error(result.error||'商城连接失败，请检查聚量智投更新和商城证书')
   items=result.items
  }else{
   const response=await fetch('/mall/api/local/products?pageSize=100',{signal:AbortSignal.timeout(7000)})
   if(!response.ok)throw Error('商城商品加载失败，请稍后重试')
   items=(await response.json()).data.items
  }
  if(!items?.length)throw Error('商城暂无在售商品，请先在商城上架商品')
  if(form.value!==target)return
  products.value=items
  if(!items.some((item:Row)=>item.id===target.productId))target.productId=items[0].id
  if(!x||target.productId!==x.productId)selectProduct()
 }catch(e){if(target===form.value)err.value=e instanceof Error?e.message:'商品列表加载失败，请稍后重试'}
 finally{if(target===form.value)fetchingProducts.value=false}
}
async function action(path:string,body:Row,text='已保存'){
 if(busy.value)return
 busy.value=true;err.value=''
 try{await api('console/'+path,body);popup.value='';await refresh();notify(text)}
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
function unavailableImage(e:Event){
 const img=e.target as HTMLImageElement
 img.alt='素材暂不可用'
 img.src='data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 100"><rect width="160" height="100" fill="#e8edf5"/><path d="M65 48l7-8 11 13 6-5 8 9H65z" fill="#7889a5"/><text x="80" y="75" text-anchor="middle" font-size="11" fill="#465875">素材暂不可用</text></svg>')
}
function asset(url:string){return url?.startsWith('/mall/images/')?(data.value.assetsBase||'')+url:url}
const picture=computed(()=>placement.value==='reels'&&sample.value.reelsImage||sample.value.image)
const showingExamples=ref(false)
const builtInPublisher=computed(()=>pub.value&&['news','reels'].includes(data.value.owner?.site))
const allowExamples=computed(()=>['概览','数据报表'].includes(page.value)&&(admin.value||builtInPublisher.value||(advertiser.value&&data.value.owner?.site==='mall')))
const exampleMode=computed(()=>showingExamples.value&&allowExamples.value)
function toggleExamples(){
 showingExamples.value=!showingExamples.value
 if(showingExamples.value){site.value='';plan.value='';days.value=30}
 slice.value=1;reportQuery.value=''
}
watch([role,workspace,()=>user.value.id],()=>{showingExamples.value=false})
watch(page,p=>{if(p!=='概览'&&p!=='数据报表')showingExamples.value=false})
const stats=computed<Row[]>(()=>exampleMode.value?
 reportExamples(days.value,builtInPublisher.value?data.value.owner.site:site.value,plan.value):data.value.stats||[])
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
 [admin.value?'平台收入':pub.value?'发布商收入':'广告消耗',unit(totals.value[metric.value]),Wallet,admin.value?'总消耗':'账户余额',unit(admin.value?totals.value.amount:pub.value?data.value.balance:data.value.owner?.balance)]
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
const filtered=computed(()=>{
 const q=keyword.value.normalize('NFKC').trim().toLowerCase()
 const id=q.match(/^#?\s*(\d+)$/)?.[1]
 return plans.value.filter(x=>(!state.value||x.status===state.value)&&
  (!q||(id!==undefined?String(x.id)===id.replace(/^0+(?=\d)/,''):String(x.title).normalize('NFKC').toLowerCase().includes(q))))
})
const bySite=computed(()=>mediaDirectory.value.map((m,i)=>({key:m.site,color:['#3566ef','#27b99e','#ee8755','#9a67d9','#de5072'][i]||'hsl('+(i*137%360)+' 60% 52%)',...sum(stats.value.filter(x=>x.site===m.site))} as Row)).filter(x=>x.requests||pub.value||mediaDirectory.value.find(m=>m.site===x.key)?.status==='ACTIVE'))
const donut=computed(()=>{
 if(!totals.value.views)return '#e8ecf6'
 let end=0
 return 'conic-gradient('+bySite.value.map(x=>{
 const start=end
 end+=x.views*100/totals.value.views
 return x.color+' '+start+'% '+end+'%'
 }).join(',')+')'
})
const dimensions={day:'日期',site:'站点',slot:'广告位',campaign:'计划'}
const dimension=ref<keyof typeof dimensions>('day')
const reportQuery=ref('')
const orderKey=ref('default')
const reportMetric=ref('views')
const reportMetrics:Record<string,string>={views:'有效曝光',clicks:'点击',requests:'请求'}
const groupsForReport=computed<Row[]>(()=>{
 if(dimension.value==='day')return [...daily.value].reverse()
 const groups=new Map<string,Row[]>()
 for(const x of stats.value){
   const key=dimension.value==='slot'?x.site+' / '+x.slot:String(x[dimension.value]??'')
   const rows=groups.get(key)||[]
   rows.push(x);groups.set(key,rows)
 }
 return [...groups].map(([key,rows])=>{
   const label=dimension.value==='site'?sites.value[key]||key:dimension.value==='campaign'?
      key?'#'+key+' '+(plans.value.find(p=>String(p.id)===key)?.title||''):'未填充':key
   return {key,date:label,...sum(rows)} as Row
 }).sort((a,b)=>b.views-a.views||b.requests-a.requests)
})
const reportRows=computed<Row[]>(()=>{
 const q=reportQuery.value.trim().toLowerCase()
 const group=groupsForReport.value.filter(x=>String(x.date).toLowerCase().includes(q))
 const sort=orderKey.value
 const score=(x:Row)=>sort==='rate'?x.displays?x.matchedClicks/x.displays:-1:sort==='money'?x[metric.value]:x[sort]
 return sort==='default'?group:group.sort((a,b)=>score(b)-score(a))
})
const subtotal=computed(()=>sum(reportRows.value))
const focused=ref<string|null>(null)
const activeReport=computed(()=>reportRows.value.find(r=>(r.key??r.date)===focused.value))
function scrollReport(){
 nextTick(()=>document.querySelector('.tableWrap .selected-report')?.scrollIntoView({block:'center',behavior:'smooth'}))
}
watch([dimension,days,site,plan,page],()=>{slice.value=1;focused.value=null;reportQuery.value='';orderKey.value='default';reportMetric.value='views'})
watch([orderKey,reportQuery],()=>{slice.value=1;focused.value=null})
const diagnoses=computed<string[]>(()=>Array.from(new Set<string>((data.value.requests||[]).map((x:Row)=>x.reason).filter(Boolean))))
const content=computed<Row[]>(()=>({
 '结算明细':data.value.ledger,'投放诊断':data.value.requests?.filter((x:Row)=>(!state.value||x.reason===state.value)&&[x.id,x.slot,x.campaign,x.reason].join(' ').toLowerCase().includes(keyword.value.toLowerCase())),'数据报表':reportRows.value,'会员管理':(memberTab.value?applications.value:data.value.members)?.filter((x:Row)=>[x.site,x.name,x.origin,x.username,x.publisher_site].join(' ').toLowerCase().includes(keyword.value.toLowerCase())),'广告位':data.value.slots?.filter((x:Row)=>[x.code,x.label,x.site].join(' ').toLowerCase().includes(keyword.value.toLowerCase()))
} as Row)[page.value]||filtered.value)
const rows=computed(()=>content.value.slice((slice.value-1)*10,slice.value*10))
function csv(){
 const source:Row[]=page.value==='结算明细'?content.value.map(x=>({流水号:x.id,时间:x.created,媒体:sites.value[x.site],计划:x.campaign,事件:x.kind,金额微元:x[metric.value]})):reportRows.value.map(x=>({[dimensions[dimension.value]]:x.date,请求:x.requests,填充:x.filled,展示:x.displays,可见曝光:x.views,点击:x.clicks,已关联展示的点击:x.matchedClicks,点击率:pct(x.matchedClicks,x.displays),金额微元:x[metric.value]}))
 if(!source.length)return notify('当前没有可导出的记录',true)
 const escapeCell=(v:unknown)=>{const s=String(v??'');return '"'+(/^[\s]*[=+@-]/.test(s)?"'":'')+s.replaceAll('"','""')+'"'}
 if(exampleMode.value)source.forEach(row=>{row.数据来源='教学示例（未计入账本）'})
 const txt=[Object.keys(source[0]),...source.map(Object.values)].map(row=>row.map(escapeCell).join(',')).join('\r\n')
 const link=document.createElement('a');link.href=URL.createObjectURL(new Blob(['\ufeff'+txt],{type:'text/csv;charset=utf-8'}));link.download=(exampleMode.value?'示例数据-':'')+page.value+'-'+(site.value||'all')+'-'+days.value+'d.csv';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),2000)
}
async function saveSlot(){
 const target=form.value.site
 await action('slot',form.value)
 if(!popup.value)site.value=target
}
const secret=ref(''),sandboxSecret=ref('')
async function provision(){
  if(busy.value)return
  busy.value=true;err.value=''
  try{
    const op=popup.value==='轮换凭证'?'rotate':'partner'
    const prev=current.value
    const result=await api('console/'+op,op==='rotate'?{site:prev.site}:form.value)
    secret.value=result.key;sandboxSecret.value=result.sandboxKey||''
    current.value={
      site:result.site||prev.site,
      name:op==='rotate'?prev.name:form.value.name,
      kind:op==='rotate'?prev.kind:form.value.kind,
      origin:op==='rotate'?prev.origin:form.value.origin,shop:!!shopSite.value
    }
    popup.value='保存接入凭证'
    await refresh()
  }catch(e:any){err.value=e.message}finally{busy.value=false}
}
watch(popup,v=>{if(v!=='保存接入凭证'){secret.value='';sandboxSecret.value=''}})
const processing=ref(false)
const creativeFile=ref<HTMLInputElement|null>(null)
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
    if(encoded.length<950000){target[key]=encoded;if(!target.image&&shopSite.value)target.image=encoded;return}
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
watch(memberTab,()=>{slice.value=1;keyword.value=''})
watch(()=>form.value.media,v=>{
 if(v)placement.value=mediaDirectory.value.find(s=>s.site===v)?.creativeFormat==='VERTICAL'?'reels':'news'
})
function trap(e:KeyboardEvent){
 const nodes=Array.from(document.querySelectorAll<HTMLElement>('.dialog :is(a,button,input,select,textarea):not(:disabled)'))
 if(!nodes.length)return
 if(e.shiftKey&&(document.activeElement===nodes[0]||document.activeElement?.matches('.dialog'))){e.preventDefault();nodes[nodes.length-1]?.focus()}
 else if(!e.shiftKey&&document.activeElement===nodes[nodes.length-1]){e.preventDefault();nodes[0].focus()}
}
function selectProduct(){
 const product=products.value.find(item=>item.id===form.value.productId)
 if(product)Object.assign(form.value,{image:product.coverImage||'',category:product.category,reelsImage:'',title:product.title,...(shopSite.value?{landing:product.landing}:{})})
}
watch([days,site,plan],()=>{slice.value=1;refresh()})
watch([state,keyword],()=>slice.value=1)
onMounted(()=>{
 init()
 window.addEventListener('keydown',e=>{if(e.key==='Tab'&&popup.value)trap(e);if(e.key==='Escape'){popup.value='';navOpen.value=false}})
 window.addEventListener('focus',()=>{if(!popup.value&&!busy.value)refresh()})
})
</script>
<template>
<div v-if="loading" class="center"><Activity/> 正在连接聚量智投…</div>
<div v-else-if="!user.id" class="welcome">
  <section class="art"><div class="brand"><i><Activity/></i> 聚量智投 <small>AdPulse</small></div>
    <div class="intro"><span class="eyebrow">ADPULSE　 /　 MEDIA NETWORK</span><h1>让每一次展示<br/>都贴近兴趣<span>。</span></h1><p>管理投放计划、发布商接入与广告收益。</p></div>
    <svg viewBox="0 0 680 380" class="waves" aria-hidden="true">
      <defs><linearGradient id="pulse"><stop stop-color="#4896ff"/><stop offset=".55" stop-color="#7de9cf"/><stop offset="1" stop-color="#5c72fb"/></linearGradient></defs>
      <path v-for="n in 38" :key="n" :d="'M-30 '+(185+n*4)+' C145 '+(120-n*4)+',222 '+(445-n*7)+',355 '+(200-n*2)+' S490 '+(90+n*10)+',730 '+(68+n*3)" fill="none" stroke="url(#pulse)" :opacity=".24+n*.013" stroke-width="1.4"/>
    </svg>

  </section>
  <section class="sign"><form @submit.prevent="login()">
    <div class="compact brand"><i><Activity/></i>聚量智投</div>
    <h2>{{registering?'申请运营席位':'登录工作台'}}</h2>
    <p>{{registering?'由平台管理员核验机构与职责，获批后可登录。':demoLogin?'输入机构账号，或选择下方演示身份。':'请输入工作台账号和密码。'}}</p>
    <template v-if="registering">
      <label>机构角色<select v-model="orgKind"><option value="PUBLISHER">发布商</option><option value="ADVERTISER">广告主</option></select></label>
      <label>所属机构<select v-model="joinSite" required><option value="" disabled>请选择已接入的机构</option><option v-for="o in eligible" :key="o.site" :value="o.site">{{o.name}}{{o.mediaType?' · '+o.mediaType:''}}</option></select></label>
      <label>岗位及申请说明<textarea v-model.trim="joinNote" maxlength="180" required placeholder="请描述职责及核验方式，请勿填写密码"></textarea></label>
    </template>
    <p v-if="joinSent" role="status" class="joinSent">申请已送交管理员审核，通过后可使用申请账号登录。</p>
    <template v-if="demoLogin&&!registering">
     <div class="demo" aria-label="演示身份"><button v-for="x in demos" type="button" :class="{picked:x[0]==='publisher'?['news','reels'].includes(name):name===x[0]}" @click="selectDemo(x[0])" :key="x[0]">{{x[1]}}</button></div>
     <label v-if="['news','reels'].includes(name)">演示发布商<select :value="name" @change="demoPublisher=($event.target as HTMLSelectElement).value;selectDemo('publisher')"><option value="news">潮汐资讯</option><option value="reels">光年视界</option></select></label>
    </template>
    <label>账号<div class="input"><UserRound/><input v-model="name" required autocomplete="username" placeholder="请输入机构账号" minlength="3" maxlength="40"/></div></label>
    <label>密码<div class="input"><LockKeyhole/><input v-model="password" :type="show?'text':'password'" required :autocomplete="registering?'new-password':'current-password'" placeholder="请输入密码" :minlength="registering?8:1"/><button type="button" @click="show=!show" aria-label="显示或隐藏密码"><EyeOff v-if="show"/><Eye v-else/></button></div></label>
    <div class="checks" v-if="!registering"><label><input type="checkbox" v-model="remember"/> 记住我</label><label><input type="checkbox" v-model="auto"/> 自动登录</label></div>
    <p class="error" v-if="loginError">{{loginError}}</p>
    <button class="primary wide" :disabled="busy">{{busy?'处理中…':registering?'提交审核':'登录'}}<ArrowRight/></button>
    <section class="join-choice" v-if="!registering" aria-label="选择入驻方式">
     <div><strong>第一次使用？</strong><a href="/ads/connect/" target="_blank" rel="noopener">接入指南与工具 <ArrowUpRight :size="14"/></a></div>
     <button class="merchant-entry" type="button" @click="modal('商家开户投放')"><Store/><span>个人 / 企业商家注册投放<small>有店铺或商品链接，想买广告</small></span><ChevronRight/></button>
     <button class="onboard" type="button" @click="modal('电商平台入驻')"><Layers/><span>电商平台入驻<small>有独立商城，录入或同步商品</small></span><ChevronRight/></button>
     <button class="onboard" type="button" @click="modal('网站入驻')"><Globe2/><span>第三方网站入驻<small>提供广告位赚取收益，或查询发布商进度</small></span><ChevronRight/></button>
    </section>
    <button class="link wide" type="button" @click="switchLogin">{{registering?'返回登录':'申请机构运营席位'}}</button>
    <button v-if="!registering&&user.remembered" type="button" class="link wide" @click="login(true)">以 {{user.remembered}} 快速登录</button>
    <div class="muted hint"><ShieldCheck/> {{demoLogin?'本地演示环境，所有资金均为模拟金额':'平台金额仅用于模拟结算'}}</div>
  </form></section>
</div>

<div v-else class="workspace">
 <div class="shade" v-if="navOpen" @click="navOpen=false"></div>
 <aside :class="{open:navOpen}">
  <div class="brand"><i><Activity/></i> 聚量智投</div>
  <button v-if="workspace||data.linkedSite" class="btn workspace-toggle" @click="switchWorkspace(workspace?'':data.linkedSite)">{{workspace?'返回发布商工作台':'切换至广告主 · '+data.linkedSite}}</button>
  <div class="account"><div class="avatar">{{user.username?.slice(0,1).toUpperCase()}}</div><div><strong>{{showName}}</strong><small>{{pub?'发布商 · ':''}}{{user.username}}</small></div></div>
  <small class="sectionName">工作台</small>
  <nav><button v-for="[label,icon] in nav" :key="label" :class="{active:page===label}" @click="go(label)"><component :is="icon"/>{{label}}<em v-if="label==='流量复核'&&feedbackCount">{{feedbackCount}}</em><em v-if="label==='广告审核'&&pending">{{pending}}</em><em v-if="label==='会员管理'&&incoming">{{incoming}}</em></button></nav>
  <small class="sectionName">关联站点</small>
  <nav><a v-for="[s,icon] in ([['mall',Store],['news',Newspaper],['reels',MonitorPlay]] as [string,any][])" :href="data.siteOrigins?.[s] ? data.siteOrigins[s]+'/'+s+'/' : undefined" :title="data.siteOrigins?.[s]" target="_blank" rel="noopener noreferrer" :key="s"><component :is="icon"/>{{sites[s]}}<ArrowUpRight class="away"/></a></nav>

  <button class="exit" @click="logout"><LogOut/>退出登录</button>
 </aside>
 <main>
  <header><button class="mobile" @click="navOpen=true" aria-label="展开菜单"><Menu/></button><span>聚量智投</span><ChevronRight/><b>{{page}}</b><div class="grow"></div><button v-if="admin" class="reviewShortcut" @click="go('广告审核');state='PENDING'"><Clock3/>待审核 <b>{{pending}}</b></button><span class="status"><i/>模拟数据 <span>{{updated}}</span></span><button @click="refresh" :disabled="syncing" aria-label="刷新数据" title="刷新数据"><RefreshCw :class="{rotating:syncing}"/></button><span class="avatar">{{user.username?.slice(0,1).toUpperCase()}}</span></header>
  <article>
   <div class="title"><div><h1>{{page==='概览'?(pub?'发布商概览':'投放概览'):page}}</h1><small v-if="page==='概览'">{{pub?(site?sites[site]:'全部站点'):(sites[site]||'全部发布商')}}　/　{{daily[0].date}} 至 {{daily[daily.length-1].date}}</small></div>
    <div class="row">
     <button v-if="advertiser" class="btn" @click="modal('模拟充值',{}, {amount:500})"><Banknote/>充值</button>
     <button v-if="advertiser" class="primary" :disabled="!buyerReady" @click="newPlan()"><Plus/>新建计划</button>
     <select v-if="pub&&!onSites&&page!=='开发者中心'&&page!=='流量复核'" v-model="site" aria-label="查看站点"><option value="">全部站点</option><option v-for="m in mediaDirectory" :value="m.site" :key="m.site">{{m.name}} · {{m.site}}</option></select>
     <button v-if="pub&&page==='广告位'" :disabled="!activeSites.length" class="primary" @click="modal('新增广告位',{}, {layout:'',site:activeSites.find(x=>x.site===site)?.site||activeSites[0]?.site})"><Plus/>新增广告位</button>
     <template v-if="['概览','结算明细','数据报表'].includes(page)">
      <select v-if="!pub" v-model="site" aria-label="媒体"><option value="">全部发布商</option><option v-for="k in mediaKeys" :value="k" :key="k">{{sites[k]}}</option></select>
      <select v-if="!pub" v-model="plan" aria-label="计划"><option value="">全部计划</option><option v-for="p in (exampleMode?plans.filter(p=>p.id>=1&&p.id<=4):plans)" :key="p.id" :value="p.id">{{p.title}}</option></select>
      <select v-model="days" aria-label="日期"><option :value="1">今天</option><option v-for="i in [7,14,30]" :value="i" :key="i">近 {{i}} 天</option></select>
      <button v-if="page!=='概览'" class="primary" @click="csv"><Download/>导出 CSV</button>
     </template>
    </div>
   </div>
   <div v-if="allowExamples" class="example-switch" :class="{sampled:exampleMode}">
    <div><b>{{exampleMode?'示例数据':'投放记录'}}</b><span>{{exampleMode?'仅图表和报表采用模拟数据，计划、余额和账本保持原值。':'可切换查看 30 天的新闻与视频广告样例。'}}</span></div>
    <button type="button" class="btn" :aria-pressed="exampleMode" @click="toggleExamples">{{exampleMode?'返回投放记录':'查看示例数据'}}</button>
   </div>
   <SiteAddresses v-if="admin&&page==='站点地址'" :api="api" :names="builtins" @dirty="addressDirty=$event" @saved="refresh"/>
   <InterestCenter v-else-if="admin&&['兴趣档案','演示中心'].includes(page)" :key="page" :api="api" :version="data" :lab="page==='演示中心'" :initial="demoFocus" :categories="categories" :sites="sites" @open="visitInterests" @notify="notify"/>
   <div v-else-if="syncError" class="panel empty"><AlertCircle/>{{syncError}} <button class="link" @click="refresh">重试</button></div>
   <Operations v-else-if="['我的店铺','投放复核','流量复核','审核记录'].includes(page)" :key="workspace+page" :page="page" :data="data" :api="api" :admin="admin" @changed="finishSite"/>
   <Measurement v-else-if="page==='转化追踪'&&!pub" :key="workspace" :version="data" :api="api" :admin="admin"/>
   <DeveloperCenter v-else-if="page==='开发者中心'&&mediaDirectory.length" :sites="mediaDirectory" :initial="site" :api="api" :version="data" @visit="visitSite" @open="modal"/>
   <CommerceLaunch :api="api" v-else-if="shopSite&&page==='商城接入'" :key="shopSite.site" :data="data" :busy="busy||syncing" @refresh="refresh" @issue="issueShopKeys" @open="modal" @plan="newPlan(undefined,$event)" @plans="go('投放计划')" @notify="notify"/>
   <template v-else-if="onSites">
    <div class="site-views" v-if="admin">
     <div class="segment">
      <button type="button" :aria-pressed="!managing" @click="managing=false">入驻审核</button>
      <button type="button" :aria-pressed="managing" @click="managing=true">已接入站点</button>
     </div>
     <a class="link" href="/ads/connect/" target="_blank" rel="noopener">第三方接入指南 <ArrowUpRight/></a>
    </div>
    <SitePolicy v-if="admin&&managing" :rows="data.sitePolicies||[]" :api="api" @saved="finishSite"/>
    <SiteCenter v-else :admin="admin" :data="data" @visit="visitSite" @open="modal"/>
   </template>
   <template v-else>
   <CommerceLaunch :api="api" v-if="shopSite&&page==='概览'" :data="data" :busy="busy||syncing" compact @guide="go('商城接入')"/>
   <template v-if="!admin&&page==='概览'">
    <p class="commerce-next-note" v-for="link in data.commerceAffiliations" :key="link.advertiser">同一机构 · 广告主 {{link.advertiser}} 与发布商 {{link.publisher}} 的账户权限、凭证及结算账本各自独立。</p>
   </template>
   <div v-if="externalBuyer&&['概览','投放计划','数据报表'].includes(page)" class="merchant-banner panel">
    <div class="mb-info">
     <span class="mb-kind">{{merchantProfile?.kind==='COMPANY'?'企业广告主':'个人商家'}}</span>
     <strong>{{merchantProfile?.name||data.owner?.name||user.username}}</strong>
     <small v-if="merchantProfile?.contact">{{merchantProfile.contact}}</small>
     <span class="mb-attr" title="外链商品不抓取电商平台订单或私有浏览数据">未接入站外转化追踪 · 仅计曝光与有效点击</span>
    </div>
    <div class="mb-actions">
     <button v-if="rejectedPlansCount" class="btn danger sm" @click="go('投放计划');state='REJECTED'">{{rejectedPlansCount}} 条待修改重提</button>
     <button class="link" @click="newPlan()"><Plus/>快速新建外链推广</button>
    </div>
   </div>
   <template v-if="page==='概览'">
    <div v-if="pub&&data.manager" class="hub-quick">
     <span><Globe2/>已接入 {{mediaDirectory.length}} 个站点</span>
     <span v-if="siteQueue">{{siteQueue}} 项待审核</span>
     <span class="caliber-inline">口径：主站统一收款，子站收益按分站独立统计</span>
     <button class="link" @click="go('站点管理')">站点管理 <ChevronRight/></button>
    </div>
    <div class="metrics"><button class="panel metric" v-for="([label,value,icon,sub,v],i) in cards" :key="i" :aria-pressed="trend===i" :style="{'--accent':series[i].color}" @click="trend=i"><div><span>{{label}}</span><i :class="'m'+i"><component :is="icon"/></i></div><strong>{{value}}</strong><small :title="i < 2?'仅统计可与展示记录匹配的事件':''">{{sub}}　<b>{{v}}</b></small><svg v-if="days>1" class="spark" viewBox="0 0 84 32" aria-hidden="true"><polyline :points="spark(i)" stroke="currentColor" fill="none" stroke-linejoin="round" stroke-width="2"/></svg></button></div>
    <div class="feature">
     <section class="panel trend"><div class="chartTitle"><h3>{{exampleMode?'投放趋势 · 示例':'投放趋势'}}</h3><div class="segment"><button v-for="(label,i) in ['曝光','点击','请求','金额']" :key="i" :aria-pressed="trend===i" @click="trend=i">{{label}}</button></div></div><Trend :rows="daily" :config="series[trend]" :money="trend===3"/></section>
     <section class="panel media"><h3>{{pub?'站点表现':'发布商表现'}}</h3><small>按有效曝光占比</small>
      <div class="donut" :style="{background:donut}"><div><small>有效曝光</small><strong>{{fmt(totals.views)}}</strong></div></div>
      <button v-for="x in bySite" :key="x.key" class="legend" :aria-pressed="site===x.key" @click="site=site===x.key?'':x.key"><i :style="{background:x.color}"/>{{sites[x.key]}}<b>{{fmt(x.views)}}</b><span>{{pct(x.views,totals.views)}}</span></button>
     </section>
    </div>
   </template>
   <section v-if="page==='数据报表'" class="panel breakdown">
     <div class="tabtitle"><h3>{{reportMetrics[reportMetric]}}分布</h3>
       <div class="segment"><button v-for="(title,key) in dimensions" :key="key" :aria-pressed="dimension===key" @click="dimension=key">{{title}}</button></div>
     </div>
     <div class="report-tools">
      <FilterSearch v-model="reportQuery" :placeholder="'查找'+dimensions[dimension]"/>
      <select aria-label="报表排序" v-model="orderKey"><option value="default">默认顺序</option><option v-for="(name,k) in reportMetrics" :key="k" :value="k">{{name}}从高到低</option><option value="rate">点击率从高到低</option><option value="money">金额从高到低</option></select>
      <span>共 {{reportRows.length}} 项 · 导出当前结果</span>
     </div>
     <p v-if="!advertiser" class="caliber-inline">结算口径：发布商主站统一收款，旗下子站收益按分站独立统计。</p>
     <div class="report-kpis" aria-label="选择分布指标">
      <button v-for="(label,k) in reportMetrics" :key="k" :aria-pressed="reportMetric===k" @click="reportMetric=String(k);orderKey=String(k)">
       <small>{{label}}</small><strong>{{fmt(subtotal[k])}}</strong>
      </button>
      <div><small>{{cards[3][0]}}</small><strong>{{unit(subtotal[metric])}}</strong></div>
     </div>
     <small v-if="reportRows.length">当前排序的前 5 项 · 占筛选后{{reportMetrics[reportMetric]}}总量 · 点击定位明细</small>
     <button v-else-if="reportQuery" class="link" @click="reportQuery=''">未找到匹配项，清除筛选</button>
     <small v-else>该范围内暂无统计数据</small>
     <button v-for="(r,i) in reportRows.slice(0,5)" :key="r.key||r.date" class="barline" @click="slice=1;focused=r.key??r.date;scrollReport()">
      <span :title="r.date">{{r.date}}</span><i><b :style="{width:100*r[reportMetric]/Math.max(1,subtotal[reportMetric])+'%'}"/></i>
      <strong>{{fmt(r[reportMetric])}}</strong><small>{{pct(r[reportMetric],subtotal[reportMetric])}}</small>
     </button>
     <div class="report-readout" v-if="activeReport" aria-live="polite">
       <b>{{activeReport.date}}</b>
       <span>未填充 {{fmt(activeReport.requests-activeReport.filled)}} 次</span>
       <span>可见率 {{pct(activeReport.matchedViews,activeReport.displays)}}</span>
       <span>关联展示的点击 {{fmt(activeReport.matchedClicks)}} 次</span>
       <button class="link" @click="focused=null">收起</button>
     </div>
   </section>
   <Reconciliation v-if="page==='结算明细'" :key="workspace+role" :api="api" :version="data" :site="site" :days="days" :plan="plan" :admin="admin" :pub="pub"/>
   <section class="panel tablepanel">
    <div class="tabtitle" v-if="page==='概览'"><h3>{{pub?'广告位表现':admin?'最近提交':'投放计划'}}</h3><button class="link" @click="go(pub?'广告位':admin?'广告审核':'投放计划')">查看全部 <ChevronRight/></button></div>
    <div class="tabtitle" v-else-if="['广告审核','投放计划'].includes(page)">
      <div class="row"><button v-for="x in ['','PENDING','APPROVED','PAUSED','REJECTED']" :key="x" :class="['tab',{picked:state===x}]" @click="state=x">{{states[x]||'全部'}}</button></div>
      <FilterSearch v-model="keyword" placeholder="搜索标题或编号"/>
    </div>
    <div class="tabtitle" v-else-if="page==='会员管理'"><div class="segment"><button :aria-pressed="!memberTab" @click="memberTab=false">站点会员</button><button :aria-pressed="memberTab" @click="memberTab=true">运营申请 · {{incoming}} 待审</button></div><button class="primary" @click="modal('接入站点',{},{kind:'PUBLISHER',mediaType:'其他',creativeFormat:'STANDARD'})"><Plus/> 接入站点</button></div>
    <div class="tabtitle" v-else-if="page==='投放诊断'"><small>最近 100 次广告请求</small><select v-model="state" aria-label="匹配结果"><option value="">全部结果</option><option v-for="reason in diagnoses" :key="reason">{{reason}}</option></select><FilterSearch v-model="keyword" placeholder="搜索请求、广告位或结果"/></div>
    <div v-if="page==='广告位'||page==='会员管理'" class="list-tools">
      <FilterSearch v-model="keyword" :placeholder="page==='广告位'?'搜索广告位或站点':'搜索机构、账号或域名'"/>
      <small>{{content.length}} 条记录</small>
      <button class="link" v-if="page==='广告位'&&pub" @click="go('站点管理')">管理站点 <ChevronRight/></button>
     </div>
    <div v-if="page==='会员管理'&&!memberTab" class="caliber-bar" role="note">
      <span><b>结算口径：</b>发布商主站统一收款，子站收益在报表与明细按分站独立统计。</span>
      <span><b>第三方电商接入：</b>先完成 v3 live 联调（不传 slot）更新核验时间，再审批开通合作广告；轮换密钥后需重新联调核准。</span>
    </div>
    <div v-else-if="page==='结算明细'&&!advertiser" class="caliber-bar" role="note">
      <span><b>收款与统计口径：</b>发布商旗下子站流水按所属分站独立展示与统计，实际收益统一归集至主站账户收款。</span>
    </div>
    <div v-stack class="tableWrap" tabindex="0" aria-label="可横向滚动查看表格">
     <table v-if="(page==='概览'&&!pub)||['广告审核','投放计划'].includes(page)">
      <thead><tr><th>广告计划</th><th>审核状态</th><th>计费方式</th><th>日限额</th><th>消耗 / 总预算</th><th>操作</th></tr></thead>
      <tbody><tr v-for="p in (page==='概览'?filtered.slice(0,4):rows)" :key="p.id">
       <td><button class="creative" :data-media="p.media" @click="modal('计划详情',p)"><img :src="asset(p.image)" alt="" @error="unavailableImage"/><div><b>{{p.title}}</b><small>#{{p.id}}　{{categories[p.category]}}<template v-if="p.marketplace||p.store"> · {{marketplaces[p.marketplace]||p.marketplace||'外链'}}{{p.store?' · '+p.store:''}}{{p.externalId?' · '+p.externalId:''}}</template></small><small v-if="p.status==='REJECTED'&&p.reason" class="rej-inline">驳回：{{p.reason}}</small></div></button></td>
       <td><span class="pill" :class="p.status">{{states[p.status]}}</span></td><td>{{p.mode}} · {{currency(p.price)}}</td><td>{{currency(p.daily)}}</td><td>{{currency(p.spent)}} / {{currency(p.budget)}}<progress :value="p.spent" :max="p.budget" aria-label="预算使用比例"></progress></td>
       <td><button class="link" @click="modal('计划详情',p)">{{admin&&p.status==='PENDING'?'审核':'查看'}}</button>
       <button v-if="advertiser&&!p.reason&&['APPROVED','PAUSED'].includes(p.status)" class="link" @click="action('toggle',{id:p.id})">{{p.status==='PAUSED'?'继续':'暂停'}}</button>
       <button v-if="advertiser&&p.status==='REJECTED'" class="link" @click="newPlan(p)">修改重提</button></td>
      </tr></tbody>
     </table>
     <table v-else-if="page==='会员管理'&&memberTab"><thead><tr><th>申请编号</th><th>账号</th><th>站点</th><th>申请时间</th><th>状态</th><th>操作</th></tr></thead>
     <tbody><tr v-for="x in rows" :key="x.id"><td>#{{x.id}}</td><td>{{x.username}}</td><td>{{sites[x.site]}}</td><td>{{x.created}}</td><td><span class="pill" :class="x.status">{{states[x.status]}}</span></td><td><button class="link" @click="modal('运营申请',x)">{{x.status==='PENDING'?'审批':'详情'}}</button></td></tr></tbody></table>
     <table v-else-if="page==='会员管理'"><thead><tr><th>机构</th><th>角色</th><th>媒体形式</th><th>账户余额</th><th>状态</th><th>操作</th></tr></thead>
      <tbody><tr v-for="x in rows" :key="x.site"><td>{{x.name}}<small class="affiliation">{{x.site}}{{x.publisher_site?' · 隶属 '+sites[x.publisher_site]:''}}{{x.kind==='ADVERTISER'&&x.origin?' · 第三方电商':''}}</small></td><td>{{roles[x.kind]}}</td><td><button v-if="x.kind==='PUBLISHER'" class="link" @click="modal('发布商设置',x,{site:x.site,mediaType:x.media_type,creativeFormat:x.creative_format,share:x.share})">{{x.media_type}} · {{x.creative_format==='VERTICAL'?'竖版':'通用'}} <SlidersHorizontal :size="13"/></button><template v-else-if="x.kind==='ADVERTISER'&&x.origin"><button class="link commerce-status-btn" @click="modal('电商接入',x)">{{x.privacyEnabled?'合作广告已开通':x.checked_at?'live 已联调 · 待核准':'待 live 联调'}}</button><small v-if="x.checked_at" class="affiliation">核验 {{String(x.checked_at).slice(0,16)}}</small></template><span v-else>—</span></td><td>{{unit(x.balance)}}<small v-if="x.kind==='PUBLISHER'&&x.publisher_site" class="affiliation">主站 {{sites[x.publisher_site]||x.publisher_site}} 统一收款 · 分站统计</small><small v-else-if="x.kind==='PUBLISHER'&&hasChildPublishers(x.site)" class="affiliation">主站统一收款 · 子站分站统计</small></td><td>{{x.status==='ACTIVE'?'正常':'已冻结'}}</td><td><button class="link" @click="modal('变更会员状态',x)">{{x.status==='ACTIVE'?'冻结':'恢复'}}</button> <button v-if="x.kind==='PUBLISHER'&&!x.publisher_site" class="link" @click="modal('关联广告主',x,{site:x.site,advertiser:x.linkedSite||''})">双业务授权</button> <button v-if="x.origin&&x.kind==='ADVERTISER'" class="link" @click="modal('电商接入',x)">电商接入</button> <button v-if="x.kind==='PUBLISHER'||(x.origin&&x.checked_at)" class="link" @click="modal('合作广告权限',x)">{{x.privacyEnabled?'停用合作广告':'授权合作广告'}}</button> <button v-if="x.origin" class="link" @click="modal('轮换凭证',x)">轮换凭证</button> <button v-if="x.origin&&x.kind==='ADVERTISER'" class="link" @click="modal('划入测试金',x)">划入测试金</button></td></tr></tbody></table>
     <table v-else-if="page==='投放诊断'"><thead><tr><th>请求编号</th><th>请求时间</th><th>广告位</th><th>用户</th><th>命中计划</th><th>匹配结果</th><th>操作</th></tr></thead><tbody><tr v-for="x in rows" :key="x.id"><td>#{{x.id}}</td><td>{{x.created}}</td><td>{{x.slot}}</td><td>{{x.uid?'U-'+x.uid:'未关联'}}</td><td>{{x.campaign||'—'}}</td><td>{{x.reason}}</td><td><button class="link" @click="modal('请求详情',x)">追踪</button></td></tr></tbody></table>
     <table v-else-if="page==='结算明细'"><thead><tr><th>流水号</th><th>时间</th><th>站点</th><th>广告位</th><th>计划</th><th>事件</th><th>请求编号</th><th v-if="!pub">消耗</th><th v-if="!advertiser">发布商收入</th><th v-if="admin">平台收入</th></tr></thead>
      <tbody><tr v-for="x in rows" :key="x.id"><td>{{x.id}}</td><td>{{x.created}}</td><td>{{sites[x.site]}}</td><td>{{x.slot}}</td><td>#{{x.campaign}}</td><td>{{x.kind==='CLICK'?'点击':'可见曝光'}}</td><td>{{x.request_id}}</td><td v-if="!pub">{{x.amount/1e6}}</td><td v-if="!advertiser">{{x.income/1e6}}</td><td v-if="admin">{{x.fee/1e6}}<small v-if="x.share_version" class="affiliation">{{x.payer}} → {{x.payee}} · 分成 {{x.share_pct}}% · v{{x.share_version}}</small></td></tr></tbody></table>
     <table v-else-if="page==='数据报表'"><thead><tr><th>{{dimensions[dimension]}}</th><th>请求</th><th>填充率</th><th>展示</th><th>有效曝光</th><th>点击</th><th>点击率</th><th>{{cards[3][0]}}</th></tr></thead><tbody><tr v-for="x in rows" :key="x.key||x.date" :class="{'selected-report':focused===(x.key??x.date)&&focused!==null}"><td>{{x.date}}</td><td>{{fmt(x.requests)}}</td><td>{{pct(x.filled,x.requests)}}</td><td>{{fmt(x.displays)}}</td><td>{{fmt(x.views)}}</td><td>{{fmt(x.clicks)}}</td><td>{{pct(x.matchedClicks,x.displays)}}</td><td>{{unit(x[metric])}}</td></tr></tbody></table>
     <table v-else><thead><tr><th>广告位</th><th>标识</th><th>所属发布商</th><th>状态</th><th>有效曝光</th><th>操作</th></tr></thead><tbody><tr v-for="x in (page==='概览'?data.slots:rows)" :key="x.code"><td>{{x.label}}<small class="affiliation" v-if="x.layout||x.width_px">{{x.layout==='VERTICAL'?'竖版':x.layout?'通用':'跟随站点'}} {{x.width_px?x.width_px+' × '+x.height_px:'自适应'}}</small></td><td>{{x.code}}</td><td>{{sites[x.site]}}</td><td><span class="pill" :class="x.enabled?'ACTIVE':'PAUSED'">{{x.enabled?'启用':'暂停'}}</span></td><td>{{fmt(sum(stats.filter(s=>s.slot===x.code)).views)}}</td><td><button class="link" @click="modal('接入广告',x)">接入</button><button v-if="pub" class="link" @click="action('slot',{code:x.code,site:x.site})">{{x.enabled?'暂停':'启用'}}</button></td></tr></tbody></table>
    </div>
    <div class="empty" v-if="page!=='概览'&&!rows.length"><Layers/>暂无匹配记录</div>
    <div class="pager" v-if="page!=='概览'&&content.length>10"><small>共 {{content.length}} 条</small><button class="btn" :disabled="slice===1" @click="slice--">上一页</button>{{slice}} / {{Math.ceil(content.length/10)}}<button class="btn" :disabled="slice*10>=content.length" @click="slice++">下一页</button></div>
   </section>
   </template>
  </article>
 </main>
</div>
<div class="overlay" v-if="popup" @click.self="popup=''"><section class="dialog panel" tabindex="-1" :aria-label="popup" role="dialog" aria-modal="true">
 <div class="tabtitle"><h3>{{popup==='轮换凭证' && current.first?'生成凭证':popup}}</h3><button @click="popup=''" aria-label="关闭"><X/></button></div>
 <div class="body">
  <template v-if="popup==='计划详情'||(popup==='新建投放计划'&&!externalBuyer)">
   <div class="chartTitle"><b>素材预览</b><div class="segment"><button v-for="[s,label] in (popup==='计划详情'?[['news','新闻图文'],['reels','视频竖版'],['banner','博客横幅']]:[['news','通用版'],['reels','竖版']])" :key="s" :aria-pressed="placement===s" @click="placement=s">{{label}}</button></div></div>
   <div :class="['preview',placement]">
    <button v-if="shopSite&&!picture&&popup==='新建投放计划'" class="upload-shop" type="button" @click="creativeFile?.click()"><ImageIcon/>选择广告素材</button>
    <img v-else :src="asset(picture)" alt="广告素材" @error="unavailableImage"/>
    <div><small>广告 · {{sample.store||sites[sample.advertiser]||data.owner?.name||sites.mall}}<template v-if="sample.marketplace"> · {{marketplaces[sample.marketplace]||sample.marketplace}}</template></small><h3>{{sample.title||'在这里预览推广文案'}}</h3><a class="link" target="_blank" rel="noopener noreferrer" :href="sample.landing||(data.mallOrigin||'')+'/mall/#/product/'+sample.productId">{{sample.landing?'核验落地页':'查看商品'}} <ArrowUpRight/></a></div>
   </div>
  </template>

  <MerchantSignupModal v-if="popup==='商家开户投放'" :api="api" @registered="onMerchantRegistered"/>
  <CommerceApply v-else-if="popup==='电商平台入驻'" :api="api" @login="returnShopLogin"/>
  <DraftInvite v-else-if="popup==='签发草稿验证码'&&admin" :api="api"/>
  <CommerceReview v-else-if="popup==='审核商城'&&admin" :api="api" :record="current"
   :publishers="mediaDirectory.filter(s=>s.origin&&!s.publisher&&s.status==='ACTIVE'&&s.origin!==current.origin)"
   :ticket="data.commerceAffiliations?.find((r:Row)=>r.advertiser===current.site)?.ticket" @changed="refresh" @done="finishSite"/>
  <SiteAccess v-else-if="['网站入驻','申请接入站点','申请详情','审核站点'].includes(popup)" :key="popup" :mode="popup==='网站入驻'?'public':popup==='审核站点'?'review':popup==='申请详情'?'detail':'child'" :api="api" :record="current" @update="refresh" @done="finishSite"/>
  <CommerceAccess :ads-origin="data.siteOrigins?.ads" v-else-if="popup==='电商接入'" :member="current" :busy="busy" :syncing="syncing" @toggle-privacy="toggleCommercePrivacy" @rotate="openRotateFromCommerce" @refresh="refreshCommerceMember" @notify="notify"/>
  <PublisherEmbedModal :api="api" @open="modal" @visit="visitSite" :ads-origin="data.siteOrigins?.ads" v-else-if="popup==='接入广告'" :site-key="current.site" :site-name="sites[current.site]||current.name||current.site" :slots="data.slots||[]" :initial-slot="current.code" :categories="categories" @notify="notify"/>
  <template v-else-if="popup==='接入站点'">
    <form @submit.prevent="provision">
      <p>请先线下核验机构和域名归属。外部发布商默认开通一个信息流广告位，广告主计划需逐条审核。</p>
      <label>机构名称<input v-model.trim="form.name" required maxlength="60" placeholder="城市活动日历"></label>
      <label>站点代号<input v-model.trim="form.site" required pattern="[a-z][a-z0-9_]{1,11}" placeholder="calendar"></label>
      <label>接入类型<select v-model="form.kind"><option value="PUBLISHER">发布商 · 提供广告位</option><option value="ADVERTISER">广告主 · 提交计划</option></select></label>
      <template v-if="form.kind==='PUBLISHER'"><label>媒体形式<input v-model.trim="form.mediaType" required maxlength="32" list="formats" placeholder="输入或选择，例如 活动日历"/></label>
      <datalist id="formats"><option v-for="kind in ['新闻资讯','短视频','社区','工具','活动日历','其他']" :value="kind" :key="kind"/></datalist>
      <label>素材版式<select v-model="form.creativeFormat"><option value="STANDARD">通用版</option><option value="VERTICAL">竖版优先</option></select></label></template>
      <label>已核验的站点源地址<input type="url" v-model.trim="form.origin" required placeholder="https://calendar.example.org"></label>
      <small>只填协议、域名和可选端口，不含路径。仅限后端接入。</small>
      <p v-if="form.kind==='ADVERTISER'" class="commerce-next-note">第三方电商生成凭证后，需先由后端使用 live 密钥调用 <code>POST /ads/api/v3/check</code>（JSON 传 <code>{"environment":"live"}</code>，不传 <code>slot</code>）完成联调，再由管理员审批开通合作广告权限。新站目录同步使用 v3/products，访客授权与行为走 v3 <code>consents / behaviors</code>，免输码账号走 <code>v3/identity</code>。</p>
      <button class="primary wide" :disabled="busy">确认并生成凭证</button>
    </form>
  </template>
  <form v-else-if="popup==='关联广告主'" @submit.prevent="action('business-link',form)">
    <h3>{{current.name}}</h3>
    <p>请先确认两个账户同属一家机构。关联后，发布商机构管理员可管理该广告主的计划和预算，单站员工无此权限。两个账户分别记账。</p>
    <label>授权经营的广告主<select v-model="form.advertiser"><option value="">不关联</option><option v-for="m in data.members.filter((m:Row)=>m.kind==='ADVERTISER'&&m.status==='ACTIVE')" :key="m.site" :value="m.site">{{m.name}} · {{m.site}}</option></select></label>
    <button class="primary wide" :disabled="busy">确认授权设置</button>
  </form>
  <form v-else-if="popup==='发布商设置'" @submit.prevent="action('publisher',form)">
    <h3>{{current.name}}</h3><label>媒体形式<input v-model.trim="form.mediaType" required maxlength="32" list="formats" placeholder="输入或选择，例如 活动日历"/></label>
      <datalist id="formats"><option v-for="kind in ['新闻资讯','短视频','社区','工具','活动日历','其他']" :value="kind" :key="kind"/></datalist>
      <label>素材版式<select v-model="form.creativeFormat"><option value="STANDARD">通用版</option><option value="VERTICAL">竖版优先</option></select></label>
    <label>发布商分成比例（%）<input v-model.number="form.share" required type="number" min="0" max="100" step="1"/></label>
    <small>当前规则 v{{current.share_version}}，修改只对新请求生效。</small>
    <button class="primary wide" :disabled="busy">保存设置</button>
  </form>
  <template v-else-if="popup==='合作广告权限'">
    <h3>{{current.name}}</h3><p>{{current.origin}}</p>
    <p v-if="current.checked_at" class="commerce-next-note">最近 live 联调核验：<code>{{current.checked_at}}</code>。轮换密钥后将重置核验状态，需重新完成 live 检查并再次核准。</p>
    <p>{{current.privacyEnabled?'停用会关闭本站现有授权，并从合作接收清单中移除该站。重新开通需要访客再次同意。':'请核验隐私说明、访客同意与撤销入口。开通后仍需访客分别同意，原授权不包含新增站点。'}}</p>
    <button class="primary wide" :disabled="busy" @click="action('partner-privacy',{site:current.site,enabled:!current.privacyEnabled})">{{current.privacyEnabled?'确认停用':'已核验，允许接入'}}</button>
    <button v-if="current.kind==='ADVERTISER'&&current.origin" type="button" class="link wide" @click="modal('电商接入',current)">查看第三方电商接入步骤与无密钥示例</button>
  </template>
  <template v-else-if="popup==='轮换凭证'">
    <p v-if="current.first">为 {{current.name}} 生成沙箱和正式密钥。请提前准备好安全的保存位置。</p><p v-else>即将替换 {{current.name}} 的服务端凭证。旧凭证会立即失效，已授权的跨站推荐也将关闭。</p>
    <p v-if="current.kind==='ADVERTISER'&&current.origin" class="commerce-next-note">轮换后将清空该电商站的 live 联调记录（<code>checked_at</code>）；请使用新 live 密钥重新调用 <code>POST /ads/api/v3/check</code>（不传 <code>slot</code>），再重新审批合作广告权限。</p>
    <button class="primary wide" @click="provision" :disabled="busy">{{current.first?'确认生成':'确认轮换'}}</button>
  </template>
  <template v-else-if="popup==='保存接入凭证'">
    <h3>站点 {{current.site}}</h3><p>以下密钥仅展示一次，请保存在服务端，切勿写入网页。</p>
    <b>模拟结算 · live</b>
    <textarea aria-label="接入密钥" readonly :value="secret" @focus="($event.target as HTMLTextAreaElement).select()"></textarea>
    <template v-if="sandboxSecret"><b>沙箱联调 · sandbox</b><textarea aria-label="沙箱密钥" readonly :value="sandboxSecret" @focus="($event.target as HTMLTextAreaElement).select()"></textarea></template>
    <p v-if="current.shop" class="commerce-next-note">保存后，从「商城接入」按顺序完成沙箱与正式联调。均无需广告位，请勿将密钥写入浏览器代码。</p>
    <p v-else-if="current.kind==='ADVERTISER'&&current.origin" class="commerce-next-note">下一步：在电商后端调用 <code>POST /ads/api/v3/check</code>（头 <code>X-Site</code> / <code>X-Key</code>，先 sandbox 再 live，不传 <code>slot</code>），核验通过后再审批开通合作广告。</p>
    <div v-if="!current.shop&&current.kind==='ADVERTISER'&&current.origin" class="row commerce-save-ops">
      <button type="button" class="btn" @click="openCommerceBySite(current.site)">打开电商接入指引</button>
      <button class="primary" @click="popup=''">已安全保存</button>
    </div>
    <button v-else class="primary wide" @click="popup=''">已安全保存</button>
  </template>
  <template v-else-if="popup==='划入测试金'"><form @submit.prevent="action('credit',{site:current.site,amount:form.amount})"><label>{{current.name}} · 模拟金额（元）<input v-model="form.amount" type="number" min="0.01" step=".01" required></label><button class="primary wide">确认划入</button></form></template>
  <template v-else-if="popup==='运营申请'">
   <h3>{{current.username}} · {{sites[current.site]}}</h3><p>{{current.note}}</p>
   <p>{{states[current.status]}}　{{current.reviewed||current.created}} {{current.reason}}</p>
   <template v-if="['APPROVED','PENDING'].includes(current.status)">
    <small>批准后可操作该站的{{data.directory.find((m:Row)=>m.site===current.site)?.kind==='ADVERTISER'?'投放计划和模拟余额':'广告位'}}并查看账单。请先核实申请人身份。</small>
    <label class="org-check" v-if="current.status==='PENDING'&&mediaDirectory.some(x=>x.site===current.site&&!x.publisher)"><input type="checkbox" v-model="form.orgAccess"/>允许管理旗下全部站点及服务端凭证</label>
    <small v-if="current.status==='APPROVED'">权限范围　{{current.org_access?'全部站点及凭证':'仅所属站点'}}</small>
    <label>处理意见<textarea v-model.trim="form.reason" maxlength="180" placeholder="驳回或收回权限时必填"></textarea></label>
    <div class="row"><button class="btn danger" :disabled="busy||!form.reason" @click="action('application',{id:current.id,status:current.status==='APPROVED'?'REVOKED':'REJECTED',reason:form.reason})">{{current.status==='APPROVED'?'收回权限':'驳回'}}</button>
    <button v-if="current.status==='PENDING'" class="primary" :disabled="busy" @click="action('application',{id:current.id,status:'APPROVED',orgAccess:!!form.orgAccess})">批准加入</button></div>
   </template>
  </template>
  <template v-else-if="popup==='请求详情'">
    <p v-if="current.evidence">{{current.evidence==='BROWSER'?'浏览器凭证已确认':current.evidence==='ACCOUNT'?'账号授权已确认':current.evidence==='LEGACY'?'历史账号授权':'无跨站凭证'}} · {{current.evidence==='LEGACY'?'历史记录未统计事件数':'授权范围内有效事件 '+(current.signalCount||0)+' 条'}}</p>
    <p v-if="current.fallback">{{current.fallback==='NO_PROOF'?'没有有效凭证，未读取跨站兴趣':current.fallback==='NO_SHARED_EVENT'?'授权范围内没有共同浏览事件':'没有符合条件的兴趣计划'}}</p>
    <h3>{{sites[current.site]}} · #{{current.id}}</h3><p>{{current.created}}　{{current.slot}}</p><p>{{current.reason}}　{{plans.find(x=>x.id===current.campaign)?.title}}</p>
    <div class="eventRow"><span v-for="(label,key) in {DISPLAY:'展示',VIEWABLE:'可见曝光',CLICK:'点击'}" :key="key" :class="['pill',{'APPROVED':current.steps?.includes(key)}]">{{label}} · {{current.steps?.includes(key)?'已回传':'未回传'}}</span></div>
    <p>{{current.kind?'已结算 '+(current.amount/1e6)+' 元':'暂无结算流水'}}</p>
  </template>
  <template v-else-if="popup==='计划详情'">
    <div v-if="current.landing||current.marketplace||current.externalId||current.store" class="audit-dest">
     <div class="ad-row">
      <span class="ad-mp">{{marketplaces[current.marketplace]||current.marketplace||'站外目的地'}}</span>
      <strong v-if="current.store">{{current.store}}</strong>
      <code v-if="current.externalId">ID: {{current.externalId}}</code>
      <span class="ad-attr">{{current.marketplace?'未接入转化追踪':'独立商城 · 投放与转化分别核验'}}</span>
     </div>
     <div v-if="current.landing" class="ad-url">
      <span>{{current.landing}}</span>
      <a class="link" :href="current.landing" target="_blank" rel="noopener noreferrer">打开核验 <ExternalLink/></a>
     </div>
    </div>
    <p>{{categories[current.category]}}　{{current.mode}} {{currency(current.price)}}　{{states[current.status]}}</p>
    <p>投放范围　{{sites[current.media]||'全部发布商'}}　　日限额 {{currency(current.daily)}}</p>
    <p>投放日期　{{current.startDate||'即日起'}} ～ {{current.endDate||'不限期'}}</p>
    <p>累计消耗　{{currency(current.spent)}} / {{currency(current.budget)}}</p>
    <p v-if="current.reason" class="error">{{current.reason}}</p>
    <div v-if="advertiser&&current.status==='REJECTED'" class="row">
     <button type="button" class="primary wide" @click="newPlan(current)">按意见修改并重新提交</button>
    </div>
    <template v-if="admin&&['PENDING','APPROVED'].includes(current.status)">
      <div class="preset-chips" aria-label="常用审核意见">
       <button v-for="(txt,i) in reviewPresets" :key="txt" type="button" class="preset-btn" @click="form.reason=txt;form.focus=['landing','image','store','declaration'][i]">{{txt}}</button>
      </div>
      <label>处理理由（驳回、下线时必填）<input v-model="form.reason" maxlength="180" placeholder="填写具体原因，方便商家修正"/></label>
      <div class="row"><button class="btn danger" @click="action('review',{id:current.id,status:current.status==='PENDING'?'REJECTED':'PAUSED',reason:form.reason,focus:form.focus})">{{current.status==='PENDING'?'驳回':'紧急下线'}}</button>
      <button class="primary" v-if="current.status==='PENDING'" @click="action('review',{id:current.id,status:'APPROVED'})"><Check/>审核通过</button></div>
    </template>
  </template>
  <NoCodeCampaignForm
   v-else-if="popup==='新建投放计划'&&externalBuyer"
   :key="String(current.id||'new')"
   :api="api"
   :categories="categories"
   :available-media="availableMedia"
   :merchant="merchantProfile?{...merchantProfile,shops:data.shops}:null"
   :owner="data.owner||null"
   :username="user.username||''"
   :initial-plan="current.id?current:null"
   @submitted="finishNoCodePlan"
   @notify="notify"
  />
  <form v-else-if="popup==='新建投放计划'" @submit.prevent="action('create',form,'已提交审核')">
   <label>广告标题<input v-model="form.title" maxlength="80" required placeholder="输入推广文案"/></label>
   <div class="pair"><label>商城在售商品<select v-model="form.productId" required @change="selectProduct"><option v-for="item in products" :key="item.id" :value="item.id">#{{item.sku||item.id}} {{item.title}}</option></select></label>
   <label>兴趣类目<select v-model="form.category" :disabled="!!shopSite"><option v-for="(v,k) in categories" :key="k" :value="k">{{v}}</option></select></label></div>
   <div v-if="shopSite" class="commerce-next-note">已登记落地页　{{form.landing}}<br/>请上传商品素材，建议首次使用通投验证。提交后等待平台审核。</div>
   <label>{{placement==='news'?'通用素材':'竖版素材'}} · {{processing?'压缩中…':'JPG / PNG / WebP，最多 8 MB'}}<input ref="creativeFile" type="file" :disabled="processing" accept="image/jpeg,image/png,image/webp" @change="upload"/></label>
   <small v-if="placement==='reels'"><button type="button" v-if="form.reelsImage" class="link" @click="form.reelsImage=''">恢复通用素材</button><template v-else>未上传时沿用通用素材</template></small>
   <div class="pair">
    <label>计费方式<select v-model="form.mode"><option>CPC</option><option>VCPM</option></select></label>
    <label>{{form.mode==='CPC'?'每次点击':'每千次可见曝光'}}（元）<input required type="number" v-model="form.price" step="0.01" min=".01"/></label>
    <label>日限额（元）<input required type="number" v-model="form.daily" step="0.01" min=".01"/></label>
    <label>总预算（元）<input required type="number" v-model="form.budget" step="0.01" min=".01"/></label>
    <label>开始日期<input type="date" v-model="form.startDate"/></label>
    <label>结束日期<input type="date" v-model="form.endDate"/></label>
   </div>
   <label>匹配策略<select v-model="form.policy" :disabled="!!shopSite&&!shopSite.checkedAt"><option value="AUTO">允许再营销</option><option value="BROAD">通投 · 不用跨站兴趣</option><option value="RETARGET">仅再营销</option></select></label>
   <label>投放范围<select v-model="form.media"><option value="all">全部发布商</option><option v-for="m in availableMedia" :key="m.site" :value="m.site">{{m.name}} · {{m.mediaType}}</option></select></label>
   <button class="primary wide" :disabled="busy||processing||fetchingProducts||!products.length||Boolean(shopSite&&!form.image)">提交审核</button>
  </form>
  <template v-else-if="popup==='模拟充值'"><label>充值金额（元）<input type="number" v-model="form.amount" min="1"/></label><button class="primary wide" @click="action('fund',form,'已计入模拟余额')">确认模拟充值</button></template>
  <template v-else-if="popup==='新增广告位'"><label>所属站点<select v-model="form.site"><option v-for="m in activeSites" :value="m.site" :key="m.site">{{m.name}} · {{m.site}}</option></select></label><label>名称<input v-model="form.label" placeholder="例如 频道首屏"/></label><label>调用标识<input v-model="form.code" placeholder="例如 NEWS_HOME"/></label>
    <label>素材版式<select v-model="form.layout"><option value="">跟随站点</option><option value="STANDARD">通用</option><option value="VERTICAL">竖版</option></select></label>
    <div class="pair"><label>宽度（px）<input type="number" v-model="form.width" min="1" max="8192" placeholder="自适应"/></label><label>高度（px）<input type="number" v-model="form.height" min="1" max="8192" placeholder="自适应"/></label></div>
    <button class="primary wide" @click="saveSlot" :disabled="busy||!form.label||!form.code">保存</button></template>
  <template v-else-if="popup==='广告位接入'"><p>在 {{sites[current.site]}} 引入 /{{current.site}}/sdk.js 后，通过以下代码获取素材。</p><pre>const ad = await Eco.request('{{current.code}}')
if (ad) {
  const cleanup = Eco.observe(el, ad)
  el.onclick = () => Eco.click(ad)
}</pre><small>挂载素材后开始观察，卸载时调用 cleanup()。空结果隐藏广告位。</small></template>
  <template v-else-if="popup==='变更会员状态'"><p>{{current.status==='ACTIVE'?'冻结后将停止相关广告投放。':'恢复后可继续使用投放服务。'}}请确认变更 {{current.name}} 的状态。</p><button class="primary wide" @click="action('member',{site:current.site,status:current.status==='ACTIVE'?'FROZEN':'ACTIVE'})">确认变更</button></template>

  <p class="error" v-if="err">{{err}}</p>
 </div>
</section></div>
<div v-if="msg" class="toast" role="status"><AlertCircle v-if="failure"/><CircleCheck v-else/>{{msg}}</div>
</template>
<style scoped>
.workspace-toggle{margin:8px 12px;padding:9px;border:1px solid currentColor;border-radius:8px;background:transparent;color:inherit;cursor:pointer}
.preview .upload-shop{display:grid;place-items:center;align-content:center;gap:9px;min-width:110px;min-height:116px;flex:0 1 185px;background:var(--blue-soft);border:1px dashed var(--blue-border);border-radius:10px;color:var(--blue);font-weight:600}
.preview .upload-shop:hover{border-color:var(--blue)}.upload-shop svg{width:26px;height:26px}
.sign form .demo {display:grid;grid-template-columns:repeat(3,1fr);gap:6px;margin:22px 0}
.sign .demo button{padding:9px 0;font-size:13px;border-radius:8px}
.sign .demo button:focus-visible,.sign button:focus-visible{outline:3px solid #7792ff;outline-offset:3px}
.sign .joinSent{background:#e1f7ef;border-radius:10px;padding:12px 14px;color:#00664b;font-size:14px}
.sign textarea,.sign select{width:100%;margin-top:8px;font:inherit;padding:10px;border:1px solid #c9d3e1;border-radius:9px;background:white;color:#1d3352}
.sign textarea{min-height:76px;resize:vertical}
@media(max-width:420px){.sign form .demo{grid-template-columns:repeat(3,1fr)}}
.site-views{display:flex;align-items:center;justify-content:space-between;gap:14px;flex-wrap:wrap;margin:0 0 18px}.site-views a{text-decoration:none}
.join-choice{margin-top:20px;display:grid;gap:2px;min-width:0}.join-choice>div,.join-choice a,.sign .join-choice button{display:flex;align-items:center;justify-content:space-between;gap:8px}.join-choice>div{margin-bottom:6px;font-size:13px}.join-choice a{color:var(--blue);text-decoration:none;font-size:13px}
.sign .join-choice button{background:transparent;margin:0;padding:10px 12px;height:auto;border:1px solid transparent;border-radius:12px;text-align:left;color:var(--ink-2);font-size:14px;line-height:1.55;width:100%;gap:12px;white-space:normal}
.sign .join-choice button:hover,.sign .join-choice button:focus-visible{border-color:var(--blue-border);background:var(--blue-soft);color:var(--blue)}
.join-choice button>span{flex:1}.join-choice small{display:block;font-weight:400;font-size:12px;color:var(--sub)}
.sign .join-choice button svg:first-child{height:34px;width:34px;padding:8px;border-radius:10px;color:#234fc1;background:#edf3ff}
.sign .join-choice button:nth-child(3) svg:first-child{color:#097563;background:#e3f6ef}
.sign .join-choice button:nth-child(4) svg:first-child{color:#784594;background:#f6edfb}
.sign .join-choice button svg:last-child{color:var(--sub);width:16px}
@media(max-width:500px){.sign .join-choice button{padding:9px 3px;gap:9px}}
.body .org-check{display:flex;gap:8px;align-items:center}.body .org-check input{width:17px;height:17px;margin:0}.merchant-entry{margin-top:12px;border-color:#c9d8ff;background:#eef3ff;color:#1c44cc}.merchant-entry:hover:not(:disabled){background:#dfe9ff;border-color:#2554f0;color:#1536ad}.onboard{margin-top:9px}
.merchant-banner{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;padding:14px 18px;margin-bottom:16px;border-left:4px solid var(--blue)}
.mb-info{display:flex;align-items:center;gap:9px;flex-wrap:wrap;min-width:0}
.mb-kind{padding:2px 9px;border-radius:999px;background:var(--blue-soft);color:var(--blue);font-size:12px;font-weight:700}
.mb-attr{padding:2px 9px;border-radius:999px;background:var(--amber-soft);border:1px solid var(--amber-border);color:var(--amber);font-size:11.5px;font-weight:600}
.mb-actions{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.mb-actions .btn.sm{min-height:32px;padding:0 11px;font-size:12px}
.rej-inline{display:block;margin-top:3px;color:var(--crimson);font-size:12px}
.audit-dest{display:grid;gap:8px;padding:12px 14px;border-radius:11px;background:var(--surface-subtle);border:1px solid var(--line);margin-bottom:12px}
.ad-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:13px}
.ad-mp{padding:2px 8px;border-radius:999px;background:var(--blue-soft);color:var(--blue);font-size:11.5px;font-weight:700}
.ad-row code{font-family:var(--mono);font-size:12px;background:#fff;border:1px solid var(--line);padding:1px 7px;border-radius:6px;color:var(--ink)}
.ad-attr{margin-left:auto;font-size:11.5px;color:var(--amber);background:var(--amber-soft);padding:2px 8px;border-radius:999px;font-weight:600}
.ad-url{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;font-family:var(--mono);font-size:12px;color:var(--ink-2);word-break:break-all}
.preset-chips{display:flex;flex-wrap:wrap;gap:6px;margin:12px 0 4px}
.preset-btn{padding:4px 10px;border-radius:999px;background:var(--surface-muted);border:1px solid var(--line);color:var(--ink-2);font-size:12px;font-weight:500}
.preset-btn:hover{border-color:var(--blue);color:var(--blue);background:var(--blue-soft)}
.list-tools{display:flex;align-items:center;gap:13px;padding:15px 22px;flex-wrap:wrap}.list-tools .link{margin-left:auto}.list-tools .input{max-width:100%}.affiliation{display:block;margin-top:4px}.media{max-height:445px;overflow-y:auto;scrollbar-width:thin}
.caliber-bar{display:flex;flex-direction:column;gap:5px;margin:0 22px 14px;padding:10px 14px;border-radius:10px;background:var(--surface-subtle);border:1px solid var(--line);font-size:12.5px;line-height:1.55;color:var(--ink-2);overflow-wrap:anywhere}
.caliber-bar b{color:var(--ink)}
.caliber-inline{font-size:12.5px;color:var(--sub);margin:0 0 12px;line-height:1.5}
.hub-quick .caliber-inline{margin:0;padding:2px 9px;border-radius:999px;background:var(--surface-muted);color:var(--ink-2);font-size:12px}
.commerce-status-btn{font-weight:600;text-align:left;justify-content:flex-start;white-space:normal}
.commerce-save-ops{flex-wrap:wrap;justify-content:flex-end}
.commerce-next-note{margin:0;padding:10px 12px;border-radius:10px;background:var(--blue-soft);border:1px solid var(--blue-border);font-size:12.5px;line-height:1.6;color:#1c3a94;overflow-wrap:anywhere}
.commerce-next-note code{font-family:var(--mono);font-size:11.5px;background:#fff;border:1px solid var(--blue-border);padding:1px 5px;border-radius:5px;color:var(--blue);word-break:break-all}
.media .donut,.media .legend{flex-shrink:0}
.media .donut{aspect-ratio:1/1}
.media .legend{min-height:32px}.body pre{white-space:pre-wrap;overflow-wrap:anywhere}
@media(max-width:768px){.media{max-height:none}.list-tools{padding:12px}.list-tools .input{width:100%}.caliber-bar{margin:0 12px 12px;padding:10px 12px;font-size:12px}.title .row select{max-width:100%}}
.account>.avatar{flex:0 0 34px;height:34px}
.hub-quick,.hub-quick span{display:flex;align-items:center;gap:7px}.hub-quick{flex-wrap:wrap;gap:15px;font-size:13px;color:#506480;margin:0 0 15px}.hub-quick button{margin-left:auto}.hub-quick svg{color:#2554f0}
@media(max-width:650px){
.tablepanel .tableWrap table,.tablepanel .tableWrap tbody{display:block;min-width:0;width:100%}
.tableWrap thead{position:absolute;clip-path:inset(50%);width:1px;height:1px;overflow:hidden}
.tableWrap tbody tr{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:13px 12px;padding:16px;border-top:1px solid #e0e6ef}
.tablepanel .tableWrap tbody tr td{position:static;min-width:0;white-space:normal;padding:0;border:0;overflow-wrap:anywhere;box-shadow:none;text-align:left;font-size:14px}
.tableWrap td::before{display:block;content:attr(data-label);color:#687790;font-weight:400;font-size:12px;margin-bottom:4px}
.tableWrap td:first-child,.tableWrap td:has(.creative),.tableWrap td[data-label="操作"]{grid-column:1/-1}
.tableWrap td:first-child{font-weight:700}.tableWrap td[data-label="操作"]{display:flex;gap:12px;flex-wrap:wrap;justify-content:flex-end;align-items:center}
.tableWrap td[data-label="操作"]::before{margin-right:auto}
.tableWrap td[data-label="操作"] .link{padding:6px 0;margin:0}.tableWrap td .creative{max-width:100%}.tableWrap td progress{max-width:100%}
.tableWrap td .creative b{white-space:normal;max-width:100%}
}
.example-switch{display:flex;align-items:center;justify-content:space-between;gap:12px;margin:0 0 16px;padding:12px 16px;border-radius:12px;border:1px solid #dce5f1;color:#52667f;background:#fff;font-size:13px}
.example-switch b{margin-right:12px;color:#213958;font-size:14px}
.example-switch .btn{flex-shrink:0;color:#2453ca;border-color:#c5d4fa;background:white}
.example-switch.sampled{background:#eff5ff;border-color:#bfd3ff;color:#35538b}
.example-switch.sampled b{color:#134cb9}
@media(max-width:630px){.example-switch{padding:12px;flex-wrap:wrap}.example-switch span{display:block;margin-top:3px}}
</style>

<style scoped>
.breakdown{padding:20px 24px;margin-bottom:18px}.breakdown .tabtitle{padding:0;margin:0 0 8px;flex-wrap:wrap;gap:10px}
.breakdown>small{display:block;margin-bottom:12px}.barline{display:grid;align-items:center;text-align:right;width:100%;grid-template-columns:minmax(110px,26%) 1fr 70px 64px;gap:12px;padding:9px 0;font-size:13px;background:transparent;color:inherit;border:0}
.barline span{text-align:left;text-overflow:ellipsis;white-space:nowrap;overflow:hidden}.barline i,.barline b{display:block;height:9px;background:#edf1fa;border-radius:6px}
.barline b{background:linear-gradient(90deg,#4763ec,#7a9dfd);transition:width .3s}.barline:hover span{color:#2455d8}.selected-report td{background:#e9f0ff!important}
@media(max-width:620px){.breakdown{padding:14px}.barline{grid-template-columns:105px 1fr 45px 52px;gap:6px;font-size:12px}}
</style>

<style scoped>
.report-tools,.report-readout{display:flex;align-items:center;gap:12px;flex-wrap:wrap;font-size:13px;color:#525f74}
.report-tools{margin:16px 0}.report-tools span{margin-left:auto}.report-tools select{max-width:100%}
.report-kpis{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;margin-bottom:16px}
.report-kpis>*{padding:12px 16px;border-radius:12px;background:#f6f8fc;border:1px solid transparent;display:grid;text-align:left;gap:6px;overflow-wrap:anywhere}
.report-kpis strong{font-size:clamp(16px,1.55vw,22px);color:#162847;font-variant-numeric:tabular-nums}
.report-kpis [aria-pressed=true]{background:#ecf2ff;border-color:#7998f4}.report-kpis [aria-pressed=true] strong{color:#234dcc}
.report-readout{margin-top:12px;border-radius:9px;padding:12px;background:#eef4ff;overflow-wrap:anywhere}.report-readout .link{margin-left:auto}
@media(max-width:740px){.report-kpis{grid-template-columns:repeat(2,minmax(0,1fr))}.report-tools{gap:6px}.report-tools span{margin:0;font-size:12px}.report-tools .search{width:100%}}
</style>
