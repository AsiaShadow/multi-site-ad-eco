<script setup lang="ts">
import {ref,watch} from 'vue'
import {RefreshCw} from 'lucide-vue-next'
const props=defineProps<{site:string,name:string,api:(p:string,data?:Record<string,any>)=>Promise<any>}>()
const info=ref<Record<string,any>>(),error=ref(false),busy=ref(false)
let seq=0
async function load(){
 const id=++seq
 info.value=undefined
 error.value=false;busy.value=true
 try{const data=await props.api('privacy-health?site='+encodeURIComponent(props.site));if(id===seq)info.value=data}
 catch{if(id===seq)error.value=true}
 finally{if(id===seq)busy.value=false}
}
watch(()=>props.site,load,{immediate:true})
</script>
<template>
<section class="health" aria-label="隐私操作汇总" :aria-busy="busy">
 <div><h3>{{name}} · 近 24 小时隐私回执</h3>
 <button type="button" :disabled="busy" @click="load"><RefreshCw :size="15"/> 刷新回执</button></div>
 <p v-if="error" role="alert">暂时无法核对回执，请稍后刷新。</p>
 <template v-else-if="info">
 <dl><div><dt>授权记录</dt><dd>{{info.grantsCount}}</dd></div><div><dt>撤回记录</dt><dd>{{info.revoked}}</dd></div><div><dt>清除与删除</dt><dd>{{info.erased}}</dd></div></dl>
 <p v-if="info.batch" :class="{late:info.batch.ageMinutes>15}">平台最近一次清理于 {{info.batch.completed.slice(0,16)}} 完成，共清理 {{info.batch.purged}} 条过期记录。{{info.batch.ageMinutes>15?'清理任务已延迟，请检查服务日志。':''}}</p>
 <p v-else>平台尚未完成首次定时清理。</p>
 <p>仅统计平台已确认的操作。离线待办与重试次数可在各站的隐私设置中查看。</p>
 </template><p v-else role="status">正在核对回执…</p>
</section>
</template>
<style scoped>
.health{margin-top:18px;padding:20px;background:white;border:1px solid #dbe4ee;border-radius:14px}.health>div,.health button{display:flex;align-items:center;gap:8px;justify-content:space-between;flex-wrap:wrap}.health h3{font-size:16px;overflow-wrap:anywhere}.health button{font-size:13px;padding:9px 12px;background:#eef4ff;color:#244d9d;border:none;border-radius:9px;cursor:pointer}.health dl{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin:18px 0 12px}.health dt,.health p{color:#546780;font-size:13px;line-height:1.65}.health dd{font-size:23px;font-weight:700;margin:3px 0}.health .late,.health [role=alert]{color:#9b430c}
</style>
