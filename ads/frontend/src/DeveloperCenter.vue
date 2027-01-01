<script setup lang="ts">
import IncidentNote from './IncidentNote.vue'
import {computed,ref,watch} from 'vue'
import {Code2,Copy,Download,ShieldCheck,Activity,RefreshCw,ArrowUpRight,AlertCircle,CheckCircle2,ChevronRight} from 'lucide-vue-next'
type Row=Record<string,any>
const props=defineProps<{sites:Row[],initial:string,api:(path:string,body?:Row)=>Promise<Row>,version:Row}>()
const emit=defineEmits(['open','visit'])
const site=ref(props.initial||props.sites.find(x=>x.origin)?.site||props.sites[0]?.site||'')
const days=ref(7),slot=ref(''),period=ref(''),mode=ref(''),data=ref<Row>(),loading=ref(false),error=ref('')
const channel=ref('全部'),sample=ref('Python'),message=ref(''),badOnly=ref(false)
const current=computed(()=>props.sites.find(x=>x.site===site.value))
const info=computed<Row>(()=>data.value?.info||{})
const slots=computed<Row[]>(()=>data.value?.slots||[])
const unit=computed<Row>(()=>slots.value.find(s=>s.code===slot.value)||{})
const selected=computed(()=>data.value?.sandbox.find((r:Row)=>r.slot===slot.value))
const allRows=computed<Row[]>(()=>data.value?.rows.filter((r:Row)=>r.slot===slot.value)||[])
const rows=computed(()=>allRows.value.filter(r=>!mode.value||r.mode===mode.value))
const total=(k:string,list=rows.value)=>list.reduce((n,x)=>n+Number(x[k]||0),0)
const rate=(a:number,b:number)=>b?(a/b*100).toFixed(1)+'%':'—'
const money=(v:number)=>'¥'+(v/1e6).toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:6})
const metric=computed(()=>[
 ['广告请求',total('requests').toLocaleString(),mode.value?'只统计已填充的计划':'填充率 '+rate(total('filled'),total('requests'))],
 ['成功展示',total('displays').toLocaleString(),'可见曝光 '+total('views')],
 ['展示后点击',total('clicks').toLocaleString(),'点击率 '+rate(total('clicks'),total('displays'))],
 ['模拟收益',money(total('income')),'按请求时分成计算']
])
const progress=ref('')
const visible=ref<Row[]>([]),cursor=ref(0),trace=ref(''),applied=ref('')
const searching=ref(false),logError=ref(''),receiptPanel=ref<HTMLElement>(),copiedTrace=ref('')
const faults=computed(()=>data.value?.incidents?.filter((r:Row)=>!r.slot||r.slot===slot.value).reduce((a:number,r:Row)=>a+Number(r.errors),0)||0)
const outcomes=computed<Row>(()=>data.value?.outcomes?.find((r:Row)=>r.slot===slot.value)||{})
const breakdown=computed(()=>{
 const o=outcomes.value
 return [['有效授权',o.permitted],['有可用兴趣',o.withSignals],['同款命中',o.productHits],['同类命中',o.categoryHits],['页面语境',o.contextual],['未填充',o.unfilled]].map(([label,n])=>({label,n:Number(n||0),pct:rate(n,o.diagnosed)}))
})
let logVersion=0
async function receipts(more=false){
 const version=++logVersion
 logError.value='';copiedTrace.value=''
 if(!more){visible.value=[];cursor.value=0}
 searching.value=false
 if(!slot.value||!data.value)return
 if(!/^[a-f0-9]{0,16}$/i.test(applied.value)){logError.value='请填写追踪号前缀或完整的 16 位十六进制编号';return}
 searching.value=true
 try{
   const q=new URLSearchParams({site:site.value,days:String(days.value),slot:slot.value,receipts:'1',trace:applied.value,channel:channel.value==='全部'?'':channel.value,progress:progress.value,issues:badOnly.value?'1':'0',before:String(cursor.value)})
   const page=await props.api('console/developer?'+q)
   if(version!==logVersion)return
   visible.value=more?[...visible.value,...page.logs]:page.logs
   cursor.value=page.next
 }catch(e:any){if(version===logVersion)logError.value=e.message||'回执读取失败'}
 finally{if(version===logVersion)searching.value=false}
}
function searchTrace(value:string){
 applied.value=trace.value=value.trim()
 receipts()
}
function inspect(){
 progress.value=''
 channel.value='全部';badOnly.value=true;searchTrace('')
 receiptPanel.value?.scrollIntoView({block:'center'})
 receiptPanel.value?.focus({preventScroll:true})
}
async function copyTrace(id:string){
 try{await navigator.clipboard.writeText(id);copiedTrace.value='已复制 '+id}
 catch{copiedTrace.value='可长按或选中编号手动复制'}
}
watch([slot,channel,badOnly,progress,data],()=>receipts())
const tips:Row={200:'成功',204:'没有可投计划',400:'核对字段和广告位',403:'核对权限、环境或回执',409:'同一幂等号参数不同',429:'请求过快，请稍后重试',500:'平台异常，请凭追踪号排查'}
const active=computed(()=>Boolean(info.value.active&&unit.value.enabled))
const alerts=computed(()=>{
 const list:string[]=[]
 if(!info.value.active)list.push('站点或上级已冻结。恢复前暂停投放。')
 if(!slots.value.length)list.push('请先在广告位管理中创建广告位。')
 else if(!unit.value.enabled)list.push('此广告位已停用，请先启用。')
 else if(info.value.externalSite&&!info.value.webReady)list.push('网页投放已关闭。请核对站点服务及广告位投放权限。')
 if(faults.value)list.push('所选周期内有 '+faults.value+' 次拒绝或异常，含未指定广告位的站点记录。')
 const n=total('requests',allRows.value),filled=total('filled',allRows.value)
 if(n>=10&&filled/n<.6)list.push('填充率低于 60%，请核对投放范围、计划状态与预算。')
 if(filled>=5&&total('displays',allRows.value)/filled<.5)list.push('展示回传不足一半，请检查广告加载与 DISPLAY 上报。')
 return list
})
let revision=0
async function load(){
 const v=++revision
 if(!site.value)return
 loading.value=true;error.value='';message.value=''
 try{
   const result=await props.api('console/developer?'+new URLSearchParams({site:site.value,days:String(days.value)}))
   if(revision!==v)return
   if(!data.value)sample.value=result.info.webReady?'极简投放':'Python'
   data.value=result
   if(!slots.value.some(s=>s.code===slot.value))slot.value=slots.value[0]?.code||''
   period.value=new Date().toLocaleTimeString('zh-CN',{hour12:false})
 }catch(e:any){if(revision===v){error.value=e.message;data.value=undefined}}
 finally{if(revision===v)loading.value=false}
}
watch(site,()=>{data.value=undefined;slot.value='';channel.value='全部';badOnly.value=false;mode.value=''})
watch(slot,()=>{message.value='';mode.value='';trace.value='';applied.value=''})
watch([site,days,()=>props.version],load,{immediate:true})
const root=(props.version.siteOrigins?.ads||location.origin)+'/ads'
const code=computed(()=>{
 const embed='<script async src="'+root+'/adpulse.js" data-site="'+site.value+'" data-slot="'+slot.value+'" data-category="audio"><'+'/script>'
 if(sample.value==='极简投放')return '<script async src="'+root+'/sdk.js"><'+'/script>\n<div class="adpulse-ad" data-site="'+site.value+'" data-slot="'+slot.value+'"></div>'
 if(sample.value==='嵌入标签')return embed
 const url=root+'/api/v3/check',body=JSON.stringify({environment:'sandbox',slot:slot.value})
 if(sample.value==='cURL')return ['curl --fail-with-body '+url,'  -H "X-Site: '+site.value+'"','  -H "X-Key: $ECO_KEY"','  -H "Content-Type: application/json"', "  -d '"+body+"'"].join(' '+String.fromCharCode(92)+'\n')
 if(sample.value==='Node.js')return "const response = await fetch('"+url+"', {\n  method:'POST',\n  headers:{'X-Site':'"+site.value+"','X-Key':process.env.ECO_KEY,\n    'Content-Type':'application/json'},\n  body:JSON.stringify("+body+")\n})\nconsole.log(response.status, await response.json())"
 return "import os, urllib.request as http\nrequest = http.Request(\n    '"+url+"',\n    data=b'"+body+"',\n    headers={'X-Site':'"+site.value+"', 'X-Key':os.environ['ECO_KEY'],\n             'Content-Type':'application/json'})\nprint(http.urlopen(request, timeout=4).read().decode())"
})
async function copy(){
 try{await navigator.clipboard.writeText(code.value);message.value='已复制示例，不含密钥'}
 catch{message.value='复制权限受限，请选中下方代码复制'}
}
function download(){
 const safe=(v:unknown)=>'"'+String(v).replace(/^[=+@-]/,"'$&").replaceAll('"','""')+'"'
 const fields=['站点','广告位','日期','计费方式','请求','填充','展示','可见曝光','展示后点击','模拟收益（元）']
 const content=[fields,...rows.value.map(r=>[site.value,r.slot,r.day,r.mode,r.requests,r.filled,r.displays,r.views,r.clicks,(r.income/1e6).toFixed(6)])]
 const link=document.createElement('a')
 link.href=URL.createObjectURL(new Blob(['\uFEFF'+content.map(r=>r.map(safe).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}))
 link.download=site.value+'-'+slot.value+'-'+days.value+'d.csv';link.click()
 setTimeout(()=>URL.revokeObjectURL(link.href),1000)
}
</script>
<template>
<div class="devdesk" :aria-busy="loading">
 <section class="bar">
  <label>发布站点<select aria-label="诊断站点" v-model="site"><option v-for="x in sites" :value="x.site" :key="x.site">{{x.name}} · {{x.site}}</option></select></label>
  <label>广告位<select aria-label="诊断广告位" v-model="slot"><option v-for="s in slots" :value="s.code" :key="s.code">{{s.label}} · {{s.code}}</option></select></label>
  <label>统计周期<select v-model="days"><option v-for="n in [1,7,14,30]" :key="n" :value="n">{{n===1?'今天':'近 '+n+' 天'}}</option></select></label>
  <button :disabled="loading" @click="load"><RefreshCw/>{{loading?'检查中':'刷新'}}</button>
 </section>
 <section v-if="error" role="alert">{{error}} <button @click="load">重试</button></section>
 <section v-else-if="!data">{{loading?'正在读取站点状态…':'请先申请发布站点'}}</section>
 <template v-else>
  <section class="summary">
   <div class="row"><div><small>接入状态　/　{{info.externalSite?'外部发布商':'内置站点'}}</small><h2>{{info.name}}</h2><p>{{info.origin}}</p></div>
    <div class="chips"><button v-if="info.externalSite&&data.canManage&&info.active" @click="emit('open','轮换凭证',{...current,first:!info.issuedAt})"><ShieldCheck/>{{info.issuedAt?'轮换凭证':'生成凭证'}}</button>
    <button v-if="info.externalSite||info.webReady" @click="emit('open','接入广告',{...current,code:slot})">接入广告<ArrowUpRight/></button>
    <button v-else @click="emit('visit',site,'概览')">查看概览<ChevronRight/></button></div>
   </div>
   <div class="stages">
    <div v-for="(x,i) in [[info.active,'站点审核',info.active?'已启用':'已冻结'],[active,'广告位',unit.layout==='VERTICAL'?'竖版':'图文'],[selected?.displays||unit.sandboxAt,'沙箱联调',unit.sandboxAt?'后端已检查':selected?.displays?'24h 内有展示':'尚无回执'],[active&&(!info.externalSite||info.webReady||unit.liveAt),'模拟结算',!active?'暂停':!info.externalSite?'内置接入':info.webReady?'网页可投放':unit.liveAt?'后端就绪':'待检查']]" :key="i">
     <span :class="{done:x[0]}"><CheckCircle2 v-if="x[0]"/><template v-else>{{i+1}}</template></span>
     <div><b>{{x[1]}}</b><small>{{x[2]}}</small></div>
    </div>
   </div>
  </section>
  <div v-if="alerts.length" class="alerts" role="status"><p v-for="a in alerts" :key="a"><AlertCircle/>{{a}}</p><button v-if="faults" @click="inspect">定位异常回执 <ChevronRight/></button></div>
  <section class="traffic">
    <div class="row"><h3><Activity/>广告位表现</h3><div class="chips"><select v-model="mode" aria-label="计费方式"><option value="">全部计费方式</option><option value="CPC">CPC</option><option value="VCPM">vCPM</option></select><button :disabled="!rows.length||loading" @click="download"><Download/>下载明细</button></div></div>
    <div class="metrics"><div v-for="m in metric" :key="m[0]"><small>{{m[0]}}</small><strong>{{m[1]}}</strong><small>{{m[2]}}</small></div></div>
    <p v-if="!rows.length">所选范围暂无投放数据。沙箱展示不计入收益。</p>
  </section>
  <section v-if="outcomes.diagnosed" class="signal-board">
    <div class="row"><h3><Activity/>匹配依据</h3><small>本广告位 · 全部计费方式 · {{outcomes.diagnosed}} 次有诊断记录的请求</small></div>
    <div class="outcome-grid">
     <div v-for="(x,i) in breakdown" :key="x.label" :class="{dim:i>3}">
      <small>{{x.label}}</small><b>{{x.pct}}</b><small>{{x.n}} 次</small>
      <div class="rail"><i :style="{width:x.pct}"></i></div>
     </div>
    </div>
    <small>各项均按请求数计算。授权和兴趣可与同款或同类命中重叠，历史账号授权未记录的事件数不补算。</small>
  </section>
  <section v-if="(info.externalSite||info.webReady)&&slot" class="setup">
    <div class="row"><h3><Code2/>接入示例</h3><small>仅用于当前站点与广告位</small></div>
    <div class="chips"><button v-for="k in [...(info.webReady?['极简投放']:[]),...(info.externalSite?['Python','Node.js','cURL','嵌入标签']:[])]" :key="k" :aria-pressed="sample===k" @click="sample=k;message=''">{{k}}</button></div>
    <p v-if="sample==='极简投放'">仅在登记网站使用，每页只引入一次 SDK。点击“接入广告”可以一起生成多个广告位。合作推荐需管理员核准和用户确认。广告位已有内置广告时，请勿重复嵌入。</p>
    <p v-else-if="sample==='嵌入标签'">将标签放入登记源的页面正文，只展示沙箱广告。无需密钥，不计费。</p>
    <p v-else>将沙箱密钥放入后端的 ECO_KEY 环境变量，运行示例。检查成功后用 live 密钥和对应环境单独检查。切勿将密钥放入网页。</p>
    <pre tabindex="0">{{code}}</pre>
    <div class="row"><button class="copy" @click="copy"><Copy/>复制示例</button><small role="status">{{message}}</small></div>
    <details><summary>如何完成第一次展示与回传？</summary>
     <p>检查通过后 POST 到 /ads/api/v3/ad-requests，带上相同请求头，传入 slot、environment、唯一 requestId 与 context.category。收到 204 就收起广告位。</p>
     <p>仅在素材挂载后向 /ads/api/v3/ad-events 发送 DISPLAY。每个事件带独立 eventId、eventToken、slot、environment 和 type。至少一半可见且连续一秒后才发 VIEWABLE，真实点击才发 CLICK。</p>
     <p>定位故障时提供 X-Trace-Id。更换密钥会清空该站的联调状态，必须按广告位重做检查。</p>
    </details>
    <p class="receipt">近 24 小时沙箱　{{selected?.attempts||0}} 请求　{{selected?.displays||0}} 展示　{{selected?.clicks||0}} 点击　·　零扣费</p>
  </section>
  <section class="logs" ref="receiptPanel" tabindex="-1">
    <div class="row"><h3>联调回执</h3><small>{{period}} 更新 · 当前广告位及未指定广告位的站点回执</small></div>
    <div class="chips"><select aria-label="联调通道" v-model="channel"><option value="全部">全部通道</option><option value="sandbox">服务端沙箱</option><option value="embed">网页预览</option><option value="web">极简投放</option><option value="live">后端正式</option></select><button :aria-pressed="badOnly" @click="badOnly=!badOnly">仅异常与无填充</button><select aria-label="处理进度" v-model="progress"><option value="">全部进度</option><option value="OPEN">待跟进异常</option><option value="DONE">已处理异常</option></select></div>
    <form class="trace-query" @submit.prevent="searchTrace(trace)">
      <input v-model="trace" maxlength="16" aria-label="回执追踪号" placeholder="输入追踪号或前缀" autocapitalize="off" spellcheck="false"/>
      <button type="submit">查询</button><button type="button" v-if="applied||trace" @click="searchTrace('')">重置</button>
    </form>
    <small role="status">{{searching?'正在查找回执…':copiedTrace||('已加载 '+visible.length+' 条'+(applied?' · '+applied:''))}}</small>
    <p v-if="logError" role="alert">{{logError}} <button v-if="!applied" @click="receipts(!!visible.length)">重试</button></p>
    <p v-else-if="!visible.length&&!searching">当前筛选下没有回执。请核对站点、广告位、周期及追踪号，内置接口不写入此记录。</p>
    <div v-else class="entries">
     <div v-for="l in visible" :key="l.trace" class="entry">
       <div><b>{{l.operation}}</b><small>{{l.channel}} · {{l.slot||'未指定'}}</small></div>
       <div><b :class="l.statusCode===200?'ok':'warn'">{{l.statusCode}} · {{tips[l.statusCode]||'请核对请求'}}</b><small>{{l.created.slice(0,19)}} · {{l.latencyMs}} ms</small></div>
       <button class="trace-code" :aria-label="'复制追踪号 '+l.trace" @click="copyTrace(l.trace)"><code>{{l.trace}}</code><Copy/></button>
       <IncidentNote v-if="l.statusCode>=400||l.statusCode===204" :row="l" :site="site" :api="api" @refresh="receipts()"/>
     </div>
    </div>
    <button class="more-logs" v-if="cursor" :disabled="searching" @click="receipts(true)">加载更早回执</button>
  </section>
 </template>
</div>
</template>
<style scoped>
.devdesk{display:grid;grid-template-columns:minmax(0,1fr);gap:16px;color:#192c4a;font-size:14px}
.devdesk section,.alerts{border:1px solid #e0e7f1;background:white;border-radius:17px;padding:20px;min-width:0}
.row,.chips,.bar,h3,button,.alerts p,.stages>div{display:flex;align-items:center;flex-wrap:wrap;gap:10px}.row{justify-content:space-between}
label{font-weight:600;font-size:12px;display:grid;gap:6px;min-width:0;flex:1}
.bar{align-items:end}.devdesk select,.devdesk button{max-width:100%;min-width:0;border-radius:9px;background:white;color:#2c3e58;border:1px solid #d4deec;font:inherit;min-height:39px;padding:7px 11px;cursor:pointer}
.devdesk button{justify-content:center;font-size:13px;font-weight:600}.devdesk button:hover,button[aria-pressed=true]{color:#274dc1;background:#edf3ff;border-color:#adc2fb}
.devdesk button.copy{background:#244fca;color:white;border:0}button:disabled{opacity:.55;cursor:default}
svg{width:17px;height:17px;flex-shrink:0}.devdesk h2,.devdesk h3,.devdesk p{margin:0;overflow-wrap:anywhere}.devdesk h3{font-size:17px}.devdesk h2{font-size:23px}.devdesk .summary h2{color:#fff}
.devdesk small,.devdesk p{display:block;font-size:13px;color:#657491;line-height:1.65}.devdesk .alerts{background:#fff8ec;border-color:#f6ddb6;padding:12px 18px}.alerts p{display:flex;flex-wrap:nowrap;color:#865113}
.devdesk .summary{background:linear-gradient(125deg,#122345,#223f80);color:white;border:none}
.summary p,.summary small{color:#c3d2ef}.stages,.metrics{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px;margin-top:18px}
.stages{border-top:1px solid #ffffff30;padding-top:16px}.stages span{width:30px;height:30px;background:#ffffff18;display:grid;place-items:center;border-radius:50%}.stages .done{background:#7ce3ca;color:#0c3751}
.metrics>div{border-radius:13px;background:#f4f7fb;padding:15px}.metrics strong{display:block;font-size:clamp(18px,1.6vw,25px);margin:6px 0;overflow-wrap:anywhere;font-variant-numeric:tabular-nums}
.setup,.logs{display:grid;gap:14px;grid-template-columns:minmax(0,1fr)}
pre{margin:0;padding:18px;background:#142039;border-radius:13px;color:#d9f3ff;white-space:pre-wrap;overflow-wrap:anywhere;font:13px/1.7 Consolas,monospace;user-select:all}
summary{cursor:pointer;font-weight:600}details p{padding-top:8px}.receipt{padding:10px 14px;background:#eff9f6;border-radius:10px;color:#135f4a!important}
.entries{max-height:420px;overflow:auto}.entry{display:grid;grid-template-columns:1fr 1.4fr 1fr;gap:8px;border-top:1px solid #e7edf5;align-items:center;padding:12px 0;font-size:13px}.entry code{user-select:all}.ok{color:#00765d}.warn{color:#a24c13}
@media(max-width:1040px){.metrics,.stages{grid-template-columns:repeat(2,minmax(0,1fr))}.entry{grid-template-columns:1fr 1.3fr}.entry code{grid-column:1/-1}.bar{display:grid;grid-template-columns:repeat(2,minmax(0,1fr))}}
@media(max-width:580px){.devdesk section{padding:15px}.bar label:nth-child(-n+2){grid-column:1/-1}.chips{gap:6px}.devdesk button{padding:7px 9px}.metrics{gap:7px}.metrics>div{padding:10px}.stages>div{gap:6px}.stages span{width:24px;height:24px}.devdesk small{font-size:12px}.row>div{max-width:100%}.devdesk h3{font-size:16px}.devdesk h2{font-size:20px}}
.outcome-grid{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:16px;margin:17px 0}.outcome-grid b{display:block;font-size:20px;margin:4px 0;font-variant-numeric:tabular-nums}.rail{height:5px;border-radius:8px;background:#edf1f8;margin-top:9px;overflow:hidden}.rail i{display:block;background:#325ff5;height:100%}.dim i{background:#628499}.trace-query{display:flex;gap:8px}.trace-query input{min-width:0;flex:1;padding:9px 12px;border:1px solid var(--line);border-radius:9px}.entry .trace-code{justify-self:start;font-family:var(--mono);padding:6px;font-size:12px;user-select:text}.logs:focus{outline:2px solid var(--blue);outline-offset:2px}.alerts button{justify-self:start}.logs .more-logs{justify-self:center}
@media(max-width:1000px){.outcome-grid{grid-template-columns:repeat(3,minmax(0,1fr))}}@media(max-width:500px){.outcome-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.trace-query{gap:4px}.trace-query input{font-size:14px;padding:7px}.trace-query button{padding:8px}}
</style>