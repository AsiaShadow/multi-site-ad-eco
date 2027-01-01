<script setup lang="ts">
import {ref,computed} from 'vue'
import {Globe2, KeyRound, Plus, Radio, Search, X, ArrowUpRight, CheckCircle2, PanelsTopLeft, ClipboardList, Code2, ChevronRight} from 'lucide-vue-next'
type Row=Record<string,any>
const props=defineProps<{data:Row;admin:boolean}>()
const emit=defineEmits(['open','visit'])
const filter=ref(''),status=ref(''),tab=ref('sites')
const searchInput=ref<HTMLInputElement|null>(null)
function clearFilter(){filter.value='';searchInput.value?.focus()}
const sites=computed<Row[]>(()=>props.data.directory||[])
const requests=computed<Row[]>(()=>[
 ...(props.data.commerceIntakes||[]).map((s:Row)=>({...s,commerce:true,mediaType:'电商平台',displayStatus:s.status==='VERIFIED'?'已验权':s.status==='RETURNED'?'待补件':s.status==='PENDING'?'待验证':'已通过',status:['PENDING','VERIFIED'].includes(s.status)?'PENDING':s.status==='RETURNED'?'REJECTED':s.status,phase:s.status})),
 ...(props.data.intakes||[])
].sort((a,b)=>Number(b.status==='PENDING')-Number(a.status==='PENDING')))
const queue=computed(()=>props.admin||tab.value==='requests')
const visible=computed(()=> (queue.value?requests:sites).value.filter(r=>
 (!status.value||r.status===status.value)&&[r.site,r.name,r.origin,r.username,r.mediaType].join(' ').toLowerCase().includes(filter.value.trim().toLowerCase())))
const pending=computed(()=>requests.value.filter(r=>r.status==='PENDING').length)
const money=(n:number)=>'¥'+(Number(n||0)/1e6).toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2})
function switchTab(view:string){tab.value=view;filter.value='';status.value=''}
</script>
<template>
<section class="hub">
 <div class="hub-bar panel">
   <div class="h-icon"><Globe2/></div>
   <div class="hub-label">
    <h3>{{admin?'第三方站点入驻':data.owner?.name}}</h3>
    <p v-if="admin">待审核 {{pending}} 份 · 核对机构和网站归属后批准。通过后可在“已接入站点”管理。</p>
    <p v-else>{{sites.length}} 个站点　·　{{sites.reduce((n,r)=>n+Number(r.liveSlots),0)}} 个启用广告位　·　合计余额 {{money(sites.reduce((n,r)=>n+Number(r.balance),0))}}</p>
   </div>
   <button v-if="!admin&&data.manager" class="primary" @click="emit('open','申请接入站点')"><Plus/>添加站点</button>
   <button v-if="admin" class="btn" @click="emit('open','签发草稿验证码')">签发草稿验证码</button>
   <button v-if="admin" class="btn" @click="emit('open','接入站点',{},{kind:'PUBLISHER',mediaType:'其他',creativeFormat:'STANDARD'})"><Plus/>直接登记</button>
 </div>
 <div class="hub-controls">
   <div class="segment" v-if="!admin&&data.manager">
     <button :aria-pressed="!queue" @click="switchTab('sites')">我的站点</button>
     <button :aria-pressed="queue" @click="switchTab('requests')">接入申请 {{pending?' · '+pending:''}}</button>
   </div>
   <div class="input search"><Search/><input ref="searchInput" type="search" aria-label="搜索站点" v-model="filter" placeholder="名称、代号或域名" @keydown.esc="clearFilter"/><button v-if="filter" type="button" class="search-clear" aria-label="清空搜索" @click="clearFilter"><X/></button></div>
   <select v-model="status" aria-label="筛选状态"><option value="">全部状态</option>
    <template v-if="queue"><option value="PENDING">待审核</option><option value="APPROVED">已通过</option><option value="REJECTED">已驳回</option></template>
    <template v-else><option value="ACTIVE">正常</option><option value="FROZEN">已冻结</option></template>
   </select>
 </div>
 <div v-if="!visible.length" class="panel empty">
  <ClipboardList/><h3>{{filter||status?'未找到匹配的站点':'暂无接入申请'}}</h3>
  <button v-if="filter||status" class="link" @click="filter='';status=''">重置筛选</button>
  <small v-else>{{admin?'新的发布商及旗下站点申请将在这里显示。':'点击「添加站点」提交新的域名。'}}</small>
 </div>
 <div v-else-if="queue" class="requests panel">
   <div v-for="r in visible" class="rq" :key="(r.commerce?'c':'p')+r.id">
   <div class="rq-title"><b>{{r.name}}</b><small>{{r.origin}}</small></div>
   <div><span>{{r.commerce?(r.isClaim?'认领商城':'新商城'):r.publisher?'旗下站点 · '+r.publisher:'新发布商'}}</span><small>{{r.mediaType}} · {{r.username}}</small></div>
   <div><span class="pill" :class="r.status">{{r.displayStatus||(r.status==='APPROVED'?'已通过':r.status==='PENDING'?'待审核':'已驳回')}}</span><small>{{r.created}}</small></div>
   <button v-if="!admin&&r.status==='REJECTED'" class="link" @click="emit('open','申请接入站点',r)">修改重提</button>
   <button class="link" @click="emit('open',r.commerce?'审核商城':admin?'审核站点':'申请详情',r.commerce?{...r,status:r.phase}:r)">{{admin&&r.status==='PENDING'?'审核':'详情'}}<ChevronRight/></button>
  </div>
 </div>
 <div v-else class="site-list">
  <section v-for="x in visible" :key="x.site" :data-site="x.site" class="panel sitecard">
   <div class="head">
    <div class="h-icon"><Globe2 v-if="x.origin"/><Radio v-else/></div>
    <div><h3>{{x.name}}</h3><small>{{x.site}} · {{x.mediaType}} · {{x.creativeFormat==='VERTICAL'?'竖版优先':'通用版'}}</small></div>
    <span class="pill" :class="x.status">{{x.status==='ACTIVE'?'正常':'已冻结'}}</span>
   </div>
   <div class="address">{{x.origin||'平台内置接入'}}</div>
   <div class="nums"><div><small>账户余额</small><strong>{{money(x.balance)}}</strong></div><div><small>启用广告位</small><strong>{{x.liveSlots}}</strong></div></div>
   <p class="health"><CheckCircle2/>{{!x.origin?'已接入 · 极简投放与深度接入':!x.liveSlots?'先启用一个广告位':x.status!=='ACTIVE'?'站点已冻结':x.checkedAt?'网页与后端接入 · 已联调':'极简投放 · 复制代码即可接入'}}</p>
   <div class="card-actions">
    <button class="link" @click="emit('visit',x.site,'概览')">查看收益<ArrowUpRight/></button>
    <button class="link" @click="emit('visit',x.site,'开发者中心')">开发者中心</button>
    <button class="btn" @click="emit('visit',x.site,'广告位')"><PanelsTopLeft/>广告位</button>
    <button class="primary" @click="emit('open','接入广告',x)"><Code2/>接入广告</button>
    <button v-if="x.origin&&data.manager&&x.status==='ACTIVE'" class="btn" @click="emit('open','轮换凭证',{...x,first:!x.issuedAt})"><KeyRound/>{{x.issuedAt?'轮换凭证':'生成凭证'}}</button>
   </div>
  </section>
 </div>
</section>
</template>
<style scoped>
.hub{display:grid;gap:20px;min-width:0;grid-template-columns:minmax(0,1fr)}.hub-bar,.head,.hub-controls,.card-actions,.rq,.health,.nums{display:flex;align-items:center;gap:14px}
.hub-bar{padding:24px;flex-wrap:wrap;border-left:4px solid #2554f0}.hub-label,.rq-title,.head>div:nth-child(2){flex:1;min-width:0;overflow-wrap:anywhere}
.hub-label p,.address,.health{font-size:13px;color:#657693;margin:6px 0 0}.h-icon{width:44px;height:44px;display:grid;place-items:center;border-radius:13px;background:#ebf1ff;color:#2554f0;flex:none}.h-icon svg{width:23px;height:23px}
.hub-controls{flex-wrap:wrap;gap:10px}.hub-controls .search{margin-left:auto;max-width:100%}.hub-controls .search input::-webkit-search-cancel-button{-webkit-appearance:none;appearance:none;display:none}.hub-controls .search-clear{width:20px;height:20px;border-radius:50%;color:#66758f;background:#e6ecf5;flex:none}.hub-controls .search-clear svg{width:13px;height:13px}.hub-controls .search-clear:hover{background:#d7e0ef;color:#0f1b33}.hub-controls .segment{background:#e7ecf5}
.site-list{display:grid;gap:18px;grid-template-columns:repeat(auto-fit,minmax(min(100%,420px),1fr))}
.sitecard{padding:23px;min-width:0;max-width:800px}.head{align-items:flex-start}.hub small{display:block;margin-top:5px;overflow-wrap:anywhere}
.address{margin-top:18px;overflow-wrap:anywhere;font-family:var(--mono)}.nums{margin:18px 0;background:#f5f8fc;padding:17px;border-radius:12px}.nums>div{flex:1}.nums strong{display:block;font-size:21px;margin-top:4px}.health{gap:6px}.health svg{color:#078a71}
.card-actions{flex-wrap:wrap;gap:8px;margin-top:18px;border-top:1px solid #e6ebf4;padding-top:17px}.card-actions .link{margin-right:auto}
.rq{padding:18px 22px;gap:22px;font-size:14px;flex-wrap:wrap}.rq+.rq{border-top:1px solid #e6ebf4}.rq>div{min-width:145px}
@media(max-width:600px){.hub-bar,.sitecard,.rq{padding:16px}.hub-controls .search{margin:0;flex:1;min-width:140px}.hub-controls .segment{width:100%}.hub-label{min-width:150px}.hub-bar button{width:100%}.card-actions .link{margin-right:auto}.card-actions{justify-content:space-between}.head{gap:9px}.rq{gap:12px}.rq-title{flex-basis:100%}}
</style>
