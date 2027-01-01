<script setup lang="ts">
import CampaignCompare from './CampaignCompare.vue'
import CampaignCalendar from './CampaignCalendar.vue'
import {computed,ref,watch} from 'vue'
import {ArrowUpRight,ChevronDown,RefreshCw} from 'lucide-vue-next'
type Row=Record<string,any>
const props=defineProps<{admin:boolean;api:(url:string,data?:Row)=>Promise<any>;version:object}>()
const through=ref(''),windowDays=ref(7),query=ref('')
const days=ref(7),filter=ref('all'),rows=ref<Row[]>([]),selected=ref(0),pending=ref(false),busy=ref(false),error=ref(''),code=ref(''),secret=ref(''),check=ref(false)
const labels:Record<string,string>={ACTIVE:'已核准',PENDING:'待核验',REJECTED:'未通过',EXPIRED:'授权到期',REVOKED:'已撤回'}
const filtered=computed(()=>rows.value.filter(x=>(x.title+' #'+x.id+' '+(x.provider||'')).toLowerCase().includes(query.value.trim().toLowerCase())).filter(x=>filter.value==='all'||(filter.value==='review'?x.phase==='PENDING':filter.value==='gap'?(!(x.advertiser==='mall'||+x.connected) && x.phase==='ACTIVE' && Number(x.reports||0)<windowDays.value):filter.value==='shop'?(x.advertiser==='mall'||+x.connected):!(x.advertiser==='mall'||+x.connected))))
const local=computed(()=>rows.value.filter(x=>x.advertiser==='mall'||+x.connected))
const total=(k:string,source='')=>local.value.filter(r=>!source||(r.advertiser==='mall'?'simulated':'declared')===source).reduce((n,r)=>n+Number(r[k]),0)
const selectedRow=computed(()=>rows.value.find(x=>x.id===selected.value))
const stats=computed(()=>[
 ['广告点击',total('clicks'),'已记录的点击事件'],
 ['核验到站',total('arrivals'),'点击后 15 分钟内'],
 ['模拟结算',total('conversions','simulated'),'星选商城 · 7 天内'],
 ['合作方声明',total('conversions','declared'),'外部直连商城 · 不代表实付']
])
let tick=0
function reset(){selected.value=0;code.value='';secret.value='';check.value=false;error.value=''}
function expand(r:Row){const id=selected.value===r.id?0:r.id;reset();selected.value=id}
async function load(){
 const step=++tick
 pending.value=true;error.value=''
 try{
  const requested=days.value
  const data=await props.api('console/measurement?days='+requested)
  if(step===tick){rows.value=data.rows;through.value=data.through;windowDays.value=requested}
 }catch(e:any){if(step===tick){rows.value=[];error.value=e.message}}
 finally{if(step===tick)pending.value=false}
}
async function change(r:Row,operation:string){
 if(busy.value)return
 if(operation==='revoke'&&!window.confirm('撤回后将停止接收新报表，已收汇总保留。确认撤回？'))return
 busy.value=true;error.value=''
 try{
   const res=await props.api('console/report-access',{id:r.id,operation,referenceNo:operation==='request'?code.value.trim():r.referenceNo,verified:check.value})
   code.value='';check.value=false;secret.value=res.secret||''
   await load()
 }catch(e:any){error.value=e.message}
 finally{busy.value=false}
}
watch(()=>props.version,()=>{reset();load()},{immediate:true})
watch(days,load);watch([filter,query],reset)
</script>
<template>
<div class="measure-desk" :aria-busy="pending">
 <section class="measure-top">
  <div><small>效果衡量　/　按点击日统计</small><h2>从广告点击到商品结算</h2></div>
  <div class="right"><select v-model="days" aria-label="归因周期"><option v-for="i in [1,7,14,30]" :key="i" :value="i">{{i===1?'今天':'近 '+i+' 天'}}</option></select>
  <button @click="load" aria-label="刷新效果数据" :disabled="pending"><RefreshCw :size="16"/></button></div>
  <div class="measure-kpis" v-if="local.length">
   <div v-for="s in stats" :key="s[0]"><span>{{s[0]}}</span><b>{{s[1]}}</b><small>{{s[2]}}</small></div>
  </div>
  <p>{{local.length?'核验到站与订单分别计数。星选商城提供模拟结算，外部直连商城提供订单声明，两者分开对账。':'外部商品页仅能确认点击。接入授权报表后可查看来源方提供的按日汇总。'}}</p>
 </section>
 <CampaignCompare v-if="local.length>1 && !pending" :rows="local" :days="windowDays" :through="through" />
 <div class="measure-controls"><h3>计划明细 · {{filtered.length}}</h3><input v-model="query" class="lookup" placeholder="搜索计划、编号或来源" aria-label="搜索转化计划" maxlength="100" :disabled="busy" @keydown.esc="query=''"><select :disabled="busy" v-model="filter" aria-label="计划类别"><option value="all">全部计划</option><option v-if="local.length" value="shop">直连商城</option><option value="outside">外部商品</option><option value="gap">外部缺报</option><option value="review">待核验</option></select></div>
 <p v-if="filter==='gap'">显示授权有效且所选周期内报表不全的外部计划，包含授权前的日期。未上报不等于零单。</p>
 <p v-if="error" role="alert" class="message">{{error}}</p>
 <p v-if="!filtered.length" class="panel">{{pending?'正在载入…':'当前范围没有计划。'}}</p>
 <div class="measure-row" v-for="r in filtered" :key="r.id" :class="{picked:r.id===selected}">
  <button class="plan-heading" :disabled="busy" :aria-expanded="selected===r.id" @click="expand(r)">
   <span class="label"><small>#{{r.id}}　{{r.advertiser==='mall'?'星选商城':+r.connected?r.advertiser+' · 直连':r.provider||'外部商品'}}</small><strong>{{r.title}}</strong></span>
   <span>点击 <b>{{r.clicks}}</b></span>
   <span v-if="r.advertiser==='mall'||+r.connected">到站 {{r.arrivals}} · {{r.advertiser==='mall'?'模拟结算':'合作方声明'}} {{r.conversions}}</span>
   <span v-else>{{labels[r.phase]||'未接入转化追踪'}}<small v-if="r.phase==='ACTIVE'">报表 {{r.reports||0}} / {{windowDays}} 天</small></span>
   <ChevronDown :size="17"/>
  </button>
  <div v-if="r.id===selected && selectedRow" class="measure-detail">
   <CampaignCalendar v-if="through&&r.daily" :row="r" :days="windowDays" :through="through" />
   <template v-if="r.advertiser==='mall'||+r.connected"><b>{{r.advertiser==='mall'?'模拟结算':'合作方订单声明'}}</b><p>只核对点击、到站和回执关联，无法证明真实支付。对应金额 ¥{{(r.cents/100).toFixed(2)}}，不参与广告扣费或分账。</p></template>
   <template v-else>
    <b>外部报表 · {{r.orders==null?(r.phase==='ACTIVE'?'尚未回传':'未授权'):r.orders+' 笔订单（覆盖 '+r.reports+' 天）'}}</b>
    <p>按来源方的报表日期统计，无法逐笔证明到站或成交。授权仅限当前计划，不会自动连接电商账号。</p>
    <p v-if="r.referenceNo">报表编号 {{r.referenceNo}}　{{r.phase==='ACTIVE'?'截止 '+r.expires:''}}</p>
    <div v-if="admin && r.phase==='PENDING'" class="actions">
     <label><input type="checkbox" v-model="check"> 已线下核验该店铺授权、推广商品与报表来源</label>
     <button :disabled="busy||!check||r.status!=='APPROVED'" class="ok" @click="change(r,'approve')">核准 30 天</button>
     <button :disabled="busy" @click="change(r,'reject')">拒绝</button>
    </div>
    <p v-if="secret" class="issued">仅显示一次，请交给受信的服务端适配器。<code>{{secret}}</code><button @click="secret=''">已妥善保存</button></p>
    <button v-if="['PENDING','ACTIVE'].includes(r.phase)" :disabled="busy" @click="change(r,'revoke')">撤回申请或授权</button>
    <form v-else-if="!admin && r.status==='APPROVED'" class="actions" @submit.prevent="change(r,'request')">
     <input v-model="code" required pattern="[A-Za-z0-9_\-]{4,72}" maxlength="72" placeholder="外部报表项目编号" aria-label="外部报表项目编号">
     <button class="ok" :disabled="busy">申请接入报表 <ArrowUpRight :size="16"/></button>
    </form>
    <p v-else-if="!admin">计划审核通过并启用后可申请接入。</p>
   </template>
  </div>
 </div>
</div>
</template>
<style scoped>
.measure-desk{display:grid;gap:12px;min-width:0;overflow-wrap:anywhere;color:#172942}.measure-top,.measure-controls,.actions,.right{display:flex;align-items:center;gap:10px;flex-wrap:wrap}.measure-top,.measure-controls{justify-content:space-between}.measure-top{background:linear-gradient(115deg,#112348,#204389);padding:clamp(18px,3vw,30px);border-radius:20px;color:#fff}.measure-top h2{color:white;font-size:clamp(19px,2vw,26px);margin:6px 0}.measure-top small,.measure-top p{color:#d4e2fc}.measure-desk p{font-size:13px;line-height:1.7;margin:6px 0}.measure-top p{width:100%}.measure-kpis{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px;width:100%;margin-top:8px}.measure-kpis div{background:#ffffff10;border:1px solid #ffffff26;padding:16px;border-radius:14px}.measure-kpis b{display:block;color:#fff;font-size:clamp(20px,2vw,28px);margin:8px 0;font-variant-numeric:tabular-nums}.measure-kpis div:nth-child(3) b{color:#90f3d9}.measure-desk small{display:block;font-size:12px}.measure-desk button,.measure-desk select,.actions input:not([type=checkbox]){border:1px solid #dbe3f3;border-radius:10px;background:#fff;padding:9px 12px;min-height:38px;max-width:100%;color:#233f67;cursor:pointer;display:inline-flex;align-items:center;gap:6px;font:inherit}.measure-desk button:disabled{opacity:.55}.measure-controls h3{margin:8px 0}.measure-desk .measure-row{width:100%;margin:0;padding:0;max-width:none;border-radius:14px;background:#fff;border:1px solid #dde5f2;min-width:0}.measure-desk .measure-row:hover,.measure-desk .picked{border-color:#719cf5}.measure-desk .plan-heading{display:grid;text-align:left;grid-template-columns:minmax(0,1fr) 16% 25% 22px;border:0;padding:17px;width:100%;border-radius:14px;font-size:14px}.label small{color:#637598;margin-bottom:4px}.picked .plan-heading svg{transform:rotate(180deg)}.measure-detail{background:#f6f9ff;border-radius:12px;margin:0 10px 10px;padding:16px}.measure-detail p{color:#526588}.actions{margin-top:12px}.actions label{width:100%;font-size:14px}.actions input[type=checkbox]{width:17px;height:17px;vertical-align:middle}.actions .ok{background:#2455e9;color:white}.issued code{display:block;user-select:all;padding:10px;background:#192942;color:white;border-radius:10px;margin-bottom:8px}.message{color:#ad3215}
@media(max-width:740px){.measure-kpis{grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}.measure-kpis div{padding:10px}.measure-desk .plan-heading{grid-template-columns:1fr auto 18px;font-size:13px;gap:10px}.label{grid-column:1/-1}.measure-desk{font-size:14px}.measure-top select{width:auto}.actions>*{width:100%}}
.measure-controls .lookup{min-width:0;flex:1 1 155px;border-radius:10px;border:1px solid #dbe3f3;color:#172942;font-size:14px;padding:10px 12px;background:#fff;margin-left:auto;max-width:320px}
@media(max-width:640px){.measure-controls h3{width:100%}.measure-controls .lookup{flex:1 1 100px;max-width:100%}.measure-controls select{font-size:13px;padding-inline:6px}.measure-detail{margin:0 4px 4px;padding:12px}}
</style>