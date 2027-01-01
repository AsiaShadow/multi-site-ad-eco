<script setup lang="ts">
import {ref} from 'vue'
type Row=Record<string,any>
const props=defineProps<{site:string;row:Row;api:(url:string,body:Row)=>Promise<Row>}>()
const emit=defineEmits(['refresh'])
const open=ref(false),memo=ref(''),saving=ref(false),error=ref('')
const stages:Row={WORKING:'排查中',DONE:'已处理',REOPENED:'已重开'}
const tips:Row={204:'核对投放媒体、起止时间与预算。没有可投广告时收起广告位。',400:'对照接入示例核查广告位和字段类型，确保先展示再点击。',403:'检查凭证环境、站点归属和联调状态。更换密钥后重新执行检查。',409:'核对是否复用了请求编号。新请求使用新编号，重试保留原参数。',429:'降低请求频率并稍后重试。'}
async function save(phase:string){
 if(saving.value||!memo.value.trim())return
 saving.value=true;error.value=''
 try{
   await props.api('console/incident',{site:props.site,trace:props.row.trace,phase,memo:memo.value.trim(),revision:props.row.updates[0]?.revision||0})
   emit('refresh')
 }catch(e:any){error.value=e.message}
 finally{saving.value=false}
}
</script>
<template>
 <section class="issue">
  <button :aria-expanded="open" @click="open=!open">{{stages[row.updates[0]?.phase]||'待跟进'}} · {{open?'收起记录':'处理异常'}}</button>
  <div v-if="open" class="issue-body">
   <p>{{tips[row.statusCode]||'保留追踪号并联系平台核对服务状态。'}}</p>
   <div class="issue-note" v-for="r in row.updates" :key="r.revision"><small>{{stages[r.phase]}} · {{r.created.slice(0,16)}}</small>{{r.memo}}</div>
   <textarea v-model="memo" rows="2" maxlength="240" placeholder="记录排查结果或下一步，勿填写密钥和个人信息" aria-label="处理说明"/>
   <p v-if="error" role="alert">{{error}} <button @click="emit('refresh')">刷新回执</button></p>
   <div><button v-if="row.updates[0]?.phase==='DONE'" :disabled="saving||!memo.trim()" @click="save('REOPENED')">重新打开</button>
   <template v-else><button :disabled="saving||!memo.trim()" @click="save('WORKING')">记录进度</button><button :disabled="saving||!memo.trim()" @click="save('DONE')">标记已处理</button></template></div>
   <small>记录随回执保留，处理标记不改变错误统计。</small>
  </div>
 </section>
</template>
<style scoped>
.issue{grid-column:1/-1;min-width:0;width:100%;display:block;overflow-wrap:anywhere}
.issue button{font-size:13px;padding:7px 11px;background:#eaf1ff;color:#1c4ca1;border-radius:8px;margin-right:6px}
.issue-body{margin-top:10px;background:#f5f8fc;padding:14px;display:grid;gap:9px;border-radius:12px;min-width:0;grid-template-columns:minmax(0,1fr)}
.issue-note{padding:6px 12px;border-left:3px solid #829cce;white-space:pre-wrap;line-height:1.6}
.issue small{display:block;color:#576c87}.issue-body textarea{box-sizing:border-box;width:100%;resize:vertical;padding:10px;font:inherit;border:1px solid #cedbed;border-radius:9px}.issue button:disabled{opacity:.55}
</style>
