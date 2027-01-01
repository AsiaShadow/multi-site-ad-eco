<script setup lang="ts">
import {computed,ref} from 'vue'
import {ChartNoAxesColumn,ChevronDown,Download} from 'lucide-vue-next'

type Plan=Record<string,any>
const props=defineProps<{rows:Plan[];days:number;through:string}>()
const open=ref(false), query=ref(''), ids=ref<number[]>([])
const candidates=computed(()=>props.rows.filter(p=>
  ('#'+p.id+' '+p.title+' '+p.advertiser).toLowerCase().includes(query.value.trim().toLowerCase())
).sort((a,b)=>b.clicks-a.clicks||a.id-b.id))
const plans=computed(()=>ids.value.map(id=>props.rows.find(p=>p.id===id)).filter((p):p is Plan=>!!p))
const total=computed(()=>{
  const sum=(key:string)=>plans.value.reduce((n,p)=>n+Number(p[key]),0)
  return {clicks:sum('clicks'),arrivals:sum('arrivals'),conversions:sum('conversions'),cents:sum('cents')}
})
const rate=(n:number,d:number)=>d>0?(100*n/d).toFixed(1)+'%':'—'
const money=(p:Plan)=>(p.cents/100).toFixed(2)
const metrics=(p:Plan)=>[p.clicks,p.arrivals,rate(p.arrivals,p.clicks),p.conversions,rate(p.conversions,p.arrivals),money(p)]
function download(){
  const lines=[
    '计划编号,广告点击,核验到站,到站率,模拟结算,到站结算率,归因金额（元）',
    ...plans.value.map(p=>[p.id,...metrics(p)].join(',')),
    ['合计',...metrics(total.value)].join(',')
  ]
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob(['\ufeff'+lines.join('\r\n')],{type:'text/csv;charset=utf-8'}))
  a.download='compare-'+props.through+'-'+props.days+'d.csv'
  a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),1000)
}
</script>
<template>
<section class="comparison">
  <button class="opener" :aria-expanded="open" @click="open=!open">
    <ChartNoAxesColumn :size="18"/> 直连计划对比 <small>选 2–4 项</small><ChevronDown :size="16"/>
  </button>
  <div v-if="open" class="compare-content">
    <div class="bar">
      <input v-model="query" type="search" aria-label="查找对比计划" placeholder="查找计划名称或编号" maxlength="80" @keydown.esc="query=''">
      <small role="status">已选 {{plans.length}} / 4</small>
      <button :disabled="!ids.length && !query" @click="ids=[];query=''">清空</button>
    </div>
    <div class="options">
      <label v-for="p in candidates" :key="p.id" :class="{on:ids.includes(p.id)}">
        <input type="checkbox" v-model="ids" :value="p.id" :disabled="ids.length>=4 && !ids.includes(p.id)">
        <span>#{{p.id}}　{{p.title}}</span><b>{{p.clicks}} 点击</b>
      </label>
      <p v-if="!candidates.length">没有匹配项。<button @click="query=''">清除搜索</button></p>
    </div>
    <div v-if="plans.length" class="cards">
      <article v-for="p in plans" :key="p.id">
        <button class="unpin" :aria-label="'移除计划 '+p.id" @click="ids=ids.filter(id=>id!==p.id)">移除</button>
        <strong>#{{p.id}}　{{p.title}}</strong>
        <div class="ratios">
          <div>到站率 <b>{{rate(p.arrivals,p.clicks)}}</b><progress :max="p.clicks||1" :value="p.arrivals" aria-label="到站率"/></div>
          <div>到站结算率 <b>{{rate(p.conversions,p.arrivals)}}</b><progress :max="p.arrivals||1" :value="p.conversions" aria-label="到站结算率"/></div>
        </div>
        <small>{{p.clicks}} 点击 · {{p.arrivals}} 到站 · {{p.conversions}} 模拟结算 · ¥{{money(p)}}</small>
      </article>
    </div>
    <div v-if="plans.length>=2" class="bar">
      <strong class="combined">合计到站率 {{rate(total.arrivals,total.clicks)}}　到站结算率 {{rate(total.conversions,total.arrivals)}}</strong>
      <button @click="download"><Download :size="15"/>导出对比</button>
    </div>
    <small>截至 {{through}} 的 {{days}} 天，按所选计划总量计算比率。分母为零显示 — 。不含外部汇总，刷新或切换周期会重置选择。</small>
  </div>
</section>
</template>
<style scoped>
.comparison{min-width:0;border-radius:14px;border:1px solid #dbe3f3;background:white;font-size:14px}
.comparison .opener{display:flex;width:100%;border:0;border-radius:14px;padding:14px 18px;font-weight:600;color:#204389}
.opener small{margin-left:auto}
.opener[aria-expanded=true] svg:last-child{transform:rotate(180deg)}
.compare-content{display:grid;gap:12px;padding:4px 16px 16px}
.bar,.options label{display:flex;align-items:center;justify-content:space-between;gap:8px}
.bar{flex-wrap:wrap}
.bar input{min-width:100px;flex:1;padding:10px 8px;border-radius:9px;border:1px solid #dbe3f3}
.options{max-height:145px;overflow:auto;overscroll-behavior:contain}
.options label{cursor:pointer;padding:10px 6px;border-radius:7px;min-height:42px}
.options label:hover,.options .on{background:#edf4ff}
.options input{flex:none;width:16px;height:16px;accent-color:#2455e9}
.options span{flex:1}
.options b{font-size:12px;white-space:nowrap;color:#516588}
.cards{display:grid;gap:10px;grid-template-columns:repeat(auto-fit,minmax(min(100%,310px),1fr))}
.cards article{padding:12px;background:#f5f8ff;border-radius:12px}
.cards strong{display:block;margin-right:50px}
.cards .unpin{float:right;padding:4px;min-height:28px;background:transparent;border:none;font-size:13px}
.ratios{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin:12px 0;font-size:12px}
.ratios b{display:block;font-size:18px;font-variant-numeric:tabular-nums}
.ratios progress{width:100%;height:9px;accent-color:#2455e9}
.ratios div+div progress{accent-color:#008774}
.comparison small{color:#536784;line-height:1.6;font-weight:400}
</style>
