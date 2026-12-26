<script setup lang="ts">
import { onMounted,onBeforeUnmount,watch,ref } from 'vue'
import {init,use,type ECharts} from 'echarts/core'
import {LineChart} from 'echarts/charts'
import {GridComponent,TooltipComponent,LegendComponent} from 'echarts/components'
import {CanvasRenderer} from 'echarts/renderers'
use([LineChart,GridComponent,TooltipComponent,LegendComponent,CanvasRenderer])
const props=defineProps<{rows:Record<string,any>[],config:{keys:string[],labels:string[],color:string},money:boolean}>()
const el=ref<HTMLDivElement>()
let chart:ECharts,resize:ResizeObserver
function draw(){
 const colors=[props.config.color,'#23b7a1']
 chart.setOption({
  animationDuration:320,color:colors,grid:{left:6,right:26,top:56,bottom:4,containLabel:true},
  legend:{left:0,top:8,icon:'circle',itemWidth:8,itemGap:22,textStyle:{color:'#627085'}},
  tooltip:{trigger:'axis',confine:true},
  xAxis:{type:'category',boundaryGap:props.rows.length===1,data:props.rows.map(x=>x.date.slice(5).replace('-','/')),axisTick:{show:false},axisLabel:{color:'#8793a6',margin:14},axisLine:{show:false}},
  yAxis:{type:'value',minInterval:props.money?0:1,splitNumber:4,axisLabel:{color:'#8793a6'},splitLine:{lineStyle:{color:'#e6eaf1',type:'dashed'}}},
  series:props.config.keys.map((k,i)=>({name:props.config.labels[i],type:'line',smooth:.32,symbol:'circle',symbolSize:6,showSymbol:props.rows.length<15,lineStyle:{width:2.5},areaStyle:{color:{type:'linear',x:0,y:0,x2:0,y2:1,colorStops:[{offset:0,color:colors[i]+'42'},{offset:1,color:colors[i]+'02'}]}},data:props.rows.map(x=>props.money?x[k]/1e6:x[k])}))
 },{replaceMerge:['series']})
}
onMounted(()=>{chart=init(el.value!);draw();resize=new ResizeObserver(()=>chart.resize());resize.observe(el.value!)})
watch(()=>[props.rows,props.config,props.money],draw)
onBeforeUnmount(()=>{resize?.disconnect();chart?.dispose()})
</script>
<template><div ref="el" style="height:232px;width:100%" role="img" :aria-label="config.labels.join('与')+'趋势'"></div></template>