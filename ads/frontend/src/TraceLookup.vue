<script setup lang="ts">
import {ref,watch} from 'vue'
import {Search,Download} from 'lucide-vue-next'
type Row=Record<string,any>
const props=defineProps<{api:(path:string)=>Promise<any>,site:string,slot?:string}>()
const trace=ref(''),log=ref<Row[]>([]),busy=ref(false),issue=ref(''),open=ref(false)
const action:Record<string,string>={check:'连接检查','ad-requests':'请求广告','ad-events':'上报事件',DISPLAY:'展示',VIEWABLE:'可见',CLICK:'点击',products:'同步商品',campaigns:'提交计划',arrivals:'到站',orders:'订单声明',catalog:'目录',offline:'下架',measurement:'效果授权',list:'计划列表'}
const names:Record<string,string>={embed:'网页预览',sandbox:'后端沙箱',live:'后端正式',web:'极简投放'}
const fix:Record<string,string>={D01:'删除规范之外的字段，不要附加个人资料。',D02:'核对字段类型和结构，不要传空值。',D03:'核对值的格式、长度与允许范围。',D04:'改用不含个人信息的随机编号。',D05:'请补齐必填字段。',D06:'核对互斥或需要成组提交的字段。'}
const hint=(code:number)=>({
 200:'已收到，计费与入账请查看结算明细',204:'当前没有匹配广告，检查媒体范围、素材、预算或频次',400:'请检查必填字段、值类型和类目，勿携带个人信息',
 403:'请核对权限、站点、凭证环境与联调状态',404:'核对接口地址及站点角色',409:'核对版本、幂等编号与事件顺序',429:'请求过多，请降低频率再试'
} as Record<number,string>)[code]||'暂时无法处理，请保留追踪号并联系管理员'
let seq=0
async function reload(){
 const id=++seq
 if(!open.value)return
 busy.value=true;issue.value='';log.value=[]
 const q=new URLSearchParams({site:props.site,slot:props.slot||'',trace:trace.value.trim()})
 try{const results=await props.api('console/connect-status?'+q);if(seq===id)log.value=results.logs}
 catch(e:any){if(seq===id)issue.value=e.message}finally{if(seq===id)busy.value=false}
}
watch(()=>[props.site,props.slot],()=>{trace.value='';reload()})
function save(){
 const url=URL.createObjectURL(new Blob([JSON.stringify({site:props.site,slot:props.slot,receipts:log.value.map(x=>({...x,repair:fix[x.ruleCode]||hint(x.statusCode)}))},null,2)],{type:'application/json'}))
 const a=document.createElement('a');a.href=url;a.download=props.site+'-接入回执.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)
}
</script>
<template>
<details class="traces" @toggle="open=($event.target as HTMLDetailsElement).open;reload()">
 <summary>排查问题 · 查找接口回执</summary>
 <p>显示近 30 天内最近 12 条。使用响应头 X-Trace-Id 查询。未通过身份验证的请求不会进入本站记录。</p>
 <div class="actions">
  <input type="search" maxlength="16" placeholder="追踪号或前几位" aria-label="查找接口回执" v-model="trace" @keydown.enter.prevent="reload">
  <button class="btn" type="button" @click="reload" :disabled="busy"><Search/>查询</button>
  <button class="link" type="button" @click="save" v-if="log.length"><Download/>导出</button>
 </div>
 <p role="status" v-if="busy||issue||!log.length">{{busy?'正在查询…':issue||'暂时没有匹配回执。先核对网络、证书与站点配置。'}}</p>
 <div class="logs">
  <div v-for="x in log" :key="x.trace">
   <b :class="{warn:x.statusCode!==200}">{{x.statusCode}} · {{action[x.operation]||x.operation}}</b> {{names[x.channel]}} · {{x.created}}
   <p><strong v-if="x.ruleCode">{{x.ruleCode}} · {{x.fieldName}}　{{fix[x.ruleCode]}}</strong><template v-else>{{hint(x.statusCode)}}</template> <code>{{x.trace}}</code></p>
  </div>
 </div>
</details>
</template>
<style scoped>
.traces{font-size:13px;min-width:0;overflow-wrap:anywhere;border-top:1px solid var(--line);padding:12px 0 0}
summary{cursor:pointer;color:var(--ink-2);font-weight:650;line-height:2.2}
p{color:var(--sub);line-height:1.6;margin:6px 0}
.actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:12px 0}
input{flex:1;min-width:140px}
.logs{max-height:265px;overflow:auto;display:grid;gap:10px}.logs>div{background:var(--surface-subtle);border-radius:10px;padding:10px;line-height:1.6}
.logs b{color:#08634c;margin-right:8px}.logs b.warn{color:#904718}code{font-size:12px}
</style>
