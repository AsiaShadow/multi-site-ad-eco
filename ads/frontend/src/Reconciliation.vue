<script setup lang="ts">
import {computed,ref,watch} from 'vue'
import {ChevronDown,Download,Search,Scale} from 'lucide-vue-next'
type Row=Record<string,any>
const props=defineProps<{api:(path:string)=>Promise<any>,days:number,site:string,plan:string|number,admin:boolean,pub:boolean,version:Row}>()
const active=ref(false),reports=ref(false),busy=ref(false),message=ref(''),search=ref(''),applied=ref('')
const records=ref<Row[]>([]),next=ref(0),size=ref(8),exporting=ref(false)
const labels:Row={NO_ACCESS:'未授权',MISSING:'尚未回传',ZERO:'明确零成交',REPORTED:'已回传',BOOKED:'已入账',UNBILLED:'未计费',PENDING:'待核',INVALID:'无效',SIMULATED:'模拟结算',DECLARED:'合作方声明'}
const metric=computed(()=>props.pub?'income':'amount')
const money=(v:any)=>'¥'+(Number(v||0)/1e6).toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:6})
const sum=(k:string)=>records.value.reduce((n,x)=>n+Number(x[k]||0),0)
const counts=computed(()=>reports.value?['NO_ACCESS','MISSING','ZERO','REPORTED'].map(k=>[labels[k],records.value.filter(x=>x.reportState===k).length+' 天']):[
 ['有效可见',sum('validView')],['有效点击',sum('validClick')],[props.pub?'本站分成':'广告花费',money(sum(metric.value))],
 props.admin?['账单差异',sum('mismatch')]:props.pub?['待复核',records.value.filter(r=>r.billState==='PENDING').length]:['核验到站',records.value.filter(r=>r.arrived).length]
])
function query(before:number){
 const q=new URLSearchParams({days:String(props.days),site:reports.value?'':props.site,plan:String(props.plan||''),mode:reports.value?'reports':'events',request:reports.value?'':applied.value,before:String(before)})
 return props.api('console/reconcile?'+q)
}
let serial=0
async function load(more=false){
 const id=++serial
 message.value=''
 if(!more){records.value=[];next.value=0;size.value=8}
 if(!active.value){busy.value=false;return}
 busy.value=true
 try{
  const res=await query(more?next.value:0)
  if(id!==serial)return
  records.value=more?[...records.value,...res.rows]:res.rows
  next.value=res.next
  if(more)size.value+=8
 }catch(e:any){if(id===serial)message.value=e.message}
 finally{if(id===serial)busy.value=false}
}
watch(()=>[props.version,props.days,props.site,props.plan,reports.value,active.value],()=>load())
function find(){applied.value=search.value.replace(/^#/,'');load()}
function record(x:Row):Row{
 if(reports.value)return {日期:x.reportDate,计划:x.campaign,广告主:x.advertiser,来源:'合作方按日汇总',报表状态:labels[x.reportState],报表订单:x.ordersCount??''}
 return {请求编号:x.requestId,时间:x.created,站点:x.site,广告位:x.slot,计划:x.campaign,展示时间:x.displayAt,有效可见:x.validView,有效点击:x.validClick,
   结算状态:labels[x.billState],流水号:x.ledgerId,计费依据:x.billedAs,待核原因:x.holdReason,
   ...(props.pub?{}:{广告主:x.payer,广告花费微元:x.amount,核验到站:x.arrived,待核到站:x.arrivalState,模拟结算分:x.orderSource==='SIMULATED'?x.orderCents:'',合作方声明分:x.orderSource==='DECLARED'?x.orderCents:''}),
   ...(props.pub||props.admin?{分成版本:x.shareVersion,分成百分比:x.sharePct,发布商分成微元:x.income}:{}),
   ...(props.admin?{平台收入微元:x.fee,账单差异:x.mismatch?'有差异':'无'}:{})}
}
const cell=(v:any)=>{
 let s=String(v??'')
 if(/^[\s]*[=+\-@]/.test(s))s="'"+s
 return '"'+s.replaceAll('"','""')+'"'
}
async function exportAll(){
 if(exporting.value||!records.value.length)return
 const id=serial
 exporting.value=true;message.value=''
 try{
  const lines:string[]=[]
  let before=0
  do{
   const data=await query(before)
   if(id!==serial)throw Error('筛选已更改，请重新导出')
   for(const row of data.rows){
    const m=record(row)
    if(!lines.length)lines.push(Object.keys(m).map(cell).join(','))
    lines.push(Object.values(m).map(cell).join(','))
   }
   before=data.next
  }while(before)
  if(!lines.length)throw Error('暂无记录')
  const a=document.createElement('a')
  const url=URL.createObjectURL(new Blob(['\uFEFF'+lines.join('\r\n')],{type:'text/csv;charset=utf-8'}))
  a.href=url;a.download=(reports.value?'合作方按日汇总':'请求对账')+'-'+props.days+'天.csv';a.click()
  setTimeout(()=>URL.revokeObjectURL(url),1200)
 }catch(e:any){message.value=e.message}
 finally{exporting.value=false}
}
</script>
<template>
<section class="panel reconcile">
 <button class="heading" type="button" :aria-expanded="active" @click="active=!active"><Scale/><span>对账与核验<small>按请求号查看计费依据{{pub?'及分成':'和效果来源'}}</small></span><ChevronDown :class="{up:active}"/></button>
 <div v-if="active" class="inner">
  <div class="bar">
   <div v-if="!pub" class="segment">
    <button type="button" :aria-pressed="!reports" @click="reports=false">按请求对账</button>
    <button type="button" :aria-pressed="reports" @click="reports=true">外部按日汇总</button>
   </div>
   <form v-if="!reports" @submit.prevent="find"><input aria-label="对账请求编号" v-model.trim="search" maxlength="19" pattern="#?[0-9]{0,18}" type="search" placeholder="输入请求编号" @search="find"><button class="btn" type="submit"><Search/>查询</button></form>
   <button class="link export" :disabled="busy||exporting||!records.length" @click="exportAll"><Download/>{{exporting?'正在生成…':'导出完整对账 CSV'}}</button>
  </div>
  <p>{{reports?'只统计外部链接投放的日汇总。按计划和日期核对，无法拆分到媒体或单次点击。':'按请求日期核对已匹配广告。未计费、待核与无效事件不会进入账单。'}}{{!pub&&!reports?'商城模拟结算与外站订单声明分别展示，两者都不证明真实付款。':''}}</p>
  <p v-if="message" role="alert">{{message}}</p>
  <p v-if="!records.length" role="status">{{busy?'正在查询…':message?'可调整筛选后重试。':'当前范围暂无记录。'}}</p>
  <template v-else>
   <div class="totals"><div v-for="[name,value] in counts" :key="name"><small>{{name}}</small><b>{{value}}</b></div></div>
   <p class="caption">小计基于已加载的 {{records.length}} 条{{next?'，还有后续记录，导出会读取全部匹配数据':''}}。</p>
   <div class="scroll">
    <div class="entry" v-for="x in records.slice(0,size)" :key="x.requestId||x.campaign+'-'+x.reportDate">
     <template v-if="reports">
      <div><b>计划 #{{x.campaign}}</b><small>{{x.advertiser}} · {{x.reportDate}}</small></div>
      <span>{{labels[x.reportState]}}</span><span>报表订单 {{x.ordersCount??'—'}}</span>
     </template>
     <template v-else>
      <div><b>请求 #{{x.requestId}} · 计划 #{{x.campaign}}</b><small>{{x.created}} · {{x.site}} / {{x.slot}}</small></div>
      <div><span>{{x.displayAt?'已展示':'未展示'}} · 可见 {{x.validView}} · 点击 {{x.validClick}}</span>
       <small v-if="!pub">{{x.arrived?'核验到站 '+x.arrived:x.arrivalState==='WAITING'?'到站待复核':'无核验到站'}} · {{x.orderSource?labels[x.orderSource]+' ¥'+(x.orderCents/100).toFixed(2):'无订单回执'}}</small>
       <small v-if="pub">分成快照 {{x.sharePct}}% · 第 {{x.shareVersion}} 版</small>
      </div>
      <div><b>{{labels[x.billState]}} {{x.ledgerId?money(x[metric]):''}}</b>
       <small v-if="x.ledgerId">流水 #{{x.ledgerId}} · {{x.billedAs==='CLICK'?'点击计费':'可见曝光计费'}}</small>
       <small v-if="admin&&x.ledgerId">发布商 {{money(x.income)}} · 平台 {{money(x.fee)}} · {{x.mismatch?'有差异':'相符'}}</small>
       <small v-if="x.holdReason">{{x.holdReason}}</small>
      </div>
     </template>
    </div>
   </div>
   <button v-if="size<records.length||next" type="button" :disabled="busy" class="link" @click="size<records.length?size+=8:load(true)">显示更多记录</button>
  </template>
 </div>
</section>
</template>
<style scoped>
.reconcile{padding:16px 20px;margin-bottom:18px;min-width:0}.heading,.bar,.bar form{display:flex;align-items:center;gap:12px}
.heading{background:none;justify-content:flex-start;border:0;width:100%;text-align:left;font-size:16px;color:var(--ink);font-weight:680;padding:0}.heading span{flex:1}.heading svg{color:var(--blue)}.up{transform:rotate(180deg)}
.inner{display:grid;gap:12px;margin-top:14px}.inner>*{min-width:0}.bar{flex-wrap:wrap;justify-content:space-between}.bar input{min-width:90px;max-width:190px;flex:1}
.bar form{max-width:100%}.bar button{white-space:nowrap}.bar .segment{max-width:100%;flex-wrap:wrap}
p,small{font-size:13px;line-height:1.65;color:var(--sub);font-weight:400;display:block;margin:0}
small{font-size:12px}.totals{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px}.totals>div{background:#f3f7fc;border-radius:12px;padding:13px}.totals b{font-size:20px;overflow-wrap:anywhere}
.scroll{max-height:460px;overflow:auto}.entry{display:grid;grid-template-columns:1fr 1fr 1fr;gap:12px;border-top:1px solid var(--line);padding:12px 0;font-size:13px;line-height:1.75;overflow-wrap:anywhere}.entry>*{min-width:0}.entry>div:last-child{text-align:right}.caption{font-size:12px}
@media(max-width:800px){.reconcile{padding:14px}.totals{grid-template-columns:1fr 1fr}.entry{grid-template-columns:1fr;gap:6px}.entry>div:last-child{text-align:left}.bar .segment button{padding:7px 9px;font-size:13px}}
</style>