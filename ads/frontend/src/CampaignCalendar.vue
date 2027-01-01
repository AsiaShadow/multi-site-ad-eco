<script setup lang="ts">
import {computed,ref,watch} from 'vue'
import {Download,ChevronRight,ChevronLeft} from 'lucide-vue-next'
type Point={dt:string;clicks:number;arrivals?:number;conversions?:number;cents?:number;orders?:number}
const props=defineProps<{row:Record<string,any>;days:number;through:string}>()
const shop=computed(()=>props.row.advertiser==='mall'||Boolean(+props.row.connected))
const series=computed(()=>{
  const points=new Map<string,Point>((props.row.daily as Point[]).map(p=>[p.dt,p]))
  const last=Date.parse(props.through+'T00:00:00Z')
  return Array.from({length:props.days},(_,i)=>{
    const dt=new Date(last-(props.days-1-i)*86400000).toISOString().slice(0,10)
    const p=points.get(dt)
    return {dt,clicks:p?.clicks??0,arrivals:p?.arrivals??0,conversions:p?.conversions??0,cents:p?.cents??0,orders:p?.orders??null}
  })
})
const cursor=ref(0)
watch(()=>[props.days,props.through,props.row.id],()=>cursor.value=props.days-1,{immediate:true})
const current=computed(()=>series.value[cursor.value])
const highest=computed(()=>Math.max(1,...series.value.map(d=>Number(d.clicks))))
const pct=(a:number,b:number)=>b?(100*a/b).toFixed(1)+'%':'—'
const label=(dt:string)=>dt.slice(5).replace('-','/')
function select(index:number,event?:KeyboardEvent){
  cursor.value=Math.min(props.days-1,Math.max(0,index))
  if(event)(event.currentTarget as HTMLElement).querySelectorAll('button')[cursor.value].focus()
}
function csv(){
  const title=shop.value?'点击日,点击,核验到站,模拟结算,归因金额（元）':'日期,广告点击,来源方订单,报表状态'
  const rows=series.value.map(p=>shop.value?[p.dt,p.clicks,p.arrivals,p.conversions,(p.cents/100).toFixed(2)]:[p.dt,p.clicks,p.orders??'',p.orders==null?'未上报':'已上报'])
  const blob=new Blob(['\ufeff'+[title,...rows.map(r=>r.join(','))].join('\r\n')],{type:'text/csv;charset=utf-8'})
  const a=document.createElement('a')
  a.href=URL.createObjectURL(blob)
  a.download='campaign-'+props.row.id+'-'+props.through+'.csv'
  a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),2000)
}
</script>
<template>
<section class="daily" aria-label="逐日效果">
  <header><strong>每日点击</strong><button @click="csv"><Download :size="14"/> 导出 CSV</button></header>
  <div class="ratios" v-if="shop">
    <span>点击到站率 <b>{{pct(row.arrivals,row.clicks)}}</b></span>
    <span>到站结算率 <b>{{pct(row.conversions,row.arrivals)}}</b></span>
  </div>
  <p v-else>近 {{days}} 天已收 {{row.reports}} 天报表，缺失 {{days-row.reports}} 天。订单按来源方日期列示。</p>
  <div class="bars" role="group" aria-label="点击趋势，方向键切换日期" @keydown.left.prevent="select(cursor-1,$event)" @keydown.right.prevent="select(cursor+1,$event)">
    <button v-for="(p,i) in series" :key="p.dt" :aria-label="p.dt+'，点击 '+p.clicks" :title="p.dt+' · 点击 '+p.clicks" :aria-pressed="cursor===i" :tabindex="cursor===i?0:-1" @click="select(i)">
      <i :style="{height:p.clicks?Math.max(6,100*p.clicks/highest)+'%':'3px'}"></i>
    </button>
  </div>
  <footer><span>{{label(series[0].dt)}}</span><span v-if="days>1">{{label(through)}}</span></footer>
  <div class="date-step">
    <button aria-label="前一天" :disabled="cursor===0" @click="select(cursor-1)"><ChevronLeft :size="16"/></button>
    <b>{{current.dt}}</b>
    <button aria-label="后一天" :disabled="cursor===days-1" @click="select(cursor+1)"><ChevronRight :size="16"/></button>
  </div>
  <div class="figures" aria-live="polite">
    <span>点击 <b>{{current.clicks}}</b></span>
    <template v-if="shop">
      <span>到站 <b>{{current.arrivals}}</b></span>
      <span>模拟结算 <b>{{current.conversions}}</b></span>
      <span>归因金额 <b>¥{{(current.cents/100).toFixed(2)}}</b></span>
    </template>
    <span v-else>来源方订单 <b>{{current.orders??'未上报'}}</b></span>
  </div>
</section>
</template>
<style scoped>
.daily{background:#fff;border-radius:14px;padding:16px;margin-bottom:16px;color:#20365c;font-size:14px;font-variant-numeric:tabular-nums}
.daily header,.daily footer,.date-step,.ratios,.figures{display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px}
.daily header strong{font-size:16px}.daily header button{color:#224fd5;background:#f2f6ff;border-color:transparent;font-size:13px}
.ratios,.daily p{margin-block:12px;color:#5c6e88;font-size:13px}.ratios b{color:#06785f}
.daily .bars{display:flex;height:98px;background:repeating-linear-gradient(to top,#ebf0f7 0 1px,transparent 1px 32px);padding-top:3px}
.daily .bars button{flex:1;min-width:0;padding:0;border:none;border-radius:5px;align-items:end;justify-content:center;background:transparent}
.bars i{width:min(67%,48px);background:#adc4fa;border-radius:5px 5px 1px 1px}
.daily .bars button:is(:hover,[aria-pressed=true]){background:#edf3ff}.bars button[aria-pressed=true] i{background:#2457df}
.daily footer{font-size:12px;color:#637396;margin-top:6px}.date-step{justify-content:center;gap:14px;margin-block:10px}
.figures{background:#f3f7fe;border-radius:10px;padding:12px;color:#547098;font-size:13px}
.figures b{display:block;color:#152c4e;font-size:17px}
@media(max-width:580px){.daily{padding:10px}.figures{display:grid;grid-template-columns:1fr 1fr}.daily .date-step button{padding-inline:10px}}
</style>
