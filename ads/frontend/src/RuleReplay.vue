<script setup lang="ts">
import {computed,ref,watch} from 'vue'
import {FlaskConical,ChevronDown,RotateCcw} from 'lucide-vue-next'
type Row=Record<string,any>
const props=defineProps<{slots:Row[],directory:Row[],api:(path:string,body?:Row)=>Promise<any>}>()
const open=ref(false),site=ref(''),slot=ref(''),busy=ref(false),history=ref(false),message=ref('')
const live=ref<Row>(),comparison=ref<Row>(),confirmed=ref(false),reason=ref(''),revert=ref(-1)
const clicks=ref(6),views=ref(60),onlyChanges=ref(true)
const sites=computed(()=>props.directory.filter(x=>props.slots.some(s=>s.site===x.site)))
const choices=computed(()=>props.slots.filter(x=>x.site===site.value))
const pending=computed(()=>live.value?.history.find((x:Row)=>x.phase==='OBSERVING'))
const archives=computed<Row[]>(()=>live.value?.history.filter((x:Row)=>x.phase==='ARCHIVED'&&x.activated)||[])
const visible=computed<Row[]>(()=>comparison.value?.samples.filter((x:Row)=>!onlyChanges.value||x.changed)||[])
const controls=computed(()=>!!pending.value&&comparison.value?.target.revision===pending.value.revision||revert.value>=0)
let turn=0
function reset(){
  comparison.value=undefined;confirmed.value=false;reason.value='';revert.value=-1
}
async function refresh(text=''){
  const id=++turn
  message.value='';reset();live.value=undefined
  if(!slot.value){busy.value=false;return}
  busy.value=true
  try{
    const data=await props.api('console/billing-rules?'+new URLSearchParams({site:site.value,slot:slot.value}))
    if(id!==turn)return
    live.value=data;clicks.value=data.active.clicks;views.value=data.active.views;message.value=text
  }catch(e:any){if(id===turn)message.value=e.message}
  finally{if(id===turn)busy.value=false}
}
function selectSite(){
  history.value=false
  slot.value=choices.value[0]?.code||''
  refresh()
}
watch(open,on=>{
  if(on&&!busy.value){if(!sites.value.some(x=>x.site===site.value))site.value=sites.value[0]?.site||'';selectSite()}
})
async function handle(operation:string){
  if(busy.value||!live.value)return
  busy.value=true;message.value=''
  try{
    const data=await props.api('console/billing-rules',{operation,site:site.value,slot:slot.value,active:live.value.active.revision,version:live.value.version,
      clicks:clicks.value,views:views.value,approvedSamples:history.value,confirmed:confirmed.value,reason:reason.value.trim(),
      revision:operation==='rollback'?revert.value:pending.value?.revision})
    if(operation==='observe'||operation==='replay'){
      if(operation==='observe')await refresh()
      if(pending.value?.revision===data.target.revision){
        comparison.value=data;onlyChanges.value=!!data.changed;confirmed.value=false
      }else if(live.value)message.value='规则已更新，请重新回放。'
    }else await refresh(({discard:'已结束观察，保留原有规则。',activate:'新规则已生效。',rollback:'已恢复所选阈值，旧账保持不变。'} as Row)[operation])
  }catch(e:any){message.value=e.message}
  finally{busy.value=false}
}
</script>
<template>
<section class="box rules" v-if="sites.length">
  <button type="button" class="disclosure" :aria-expanded="open" @click="open=!open">
    <FlaskConical :size="18"/>计费规则校准 <small>仅管理员</small><ChevronDown :size="17" :class="{up:open}"/>
  </button>
  <div class="rule-content" v-if="open">
    <p>同站点、同计划在 10 秒内的计费事件超过阈值时，当前广告位进入人工复核。观察和回放只比较样本，不发广告、不改账单。</p>
    <div class="row">
      <label>发布站点<select v-model="site" :disabled="busy" @change="selectSite"><option v-for="x in sites" :key="x.site" :value="x.site">{{x.name}} · {{x.site}}</option></select></label>
      <label>广告位<select v-model="slot" :disabled="busy" @change="history=false;refresh()"><option v-for="x in choices" :key="x.code" :value="x.code">{{x.code}}</option></select></label>
      <button type="button" :disabled="busy" @click="refresh()"><RotateCcw :size="14"/>刷新</button>
    </div>
    <template v-if="live">
      <div class="baseline">{{live.mediaType}} · {{live.active.revision?'当前版本 V'+live.active.revision:'系统默认'}}　点击 {{live.active.clicks}} 次 / 可见曝光 {{live.active.views}} 次</div>
      <label class="tick" v-if="revert<0"><input type="checkbox" v-model="history" :disabled="busy" @change="reset()">我已确认可用于复核，加入该广告位近 30 天的脱敏样本（最多 200 条）</label>
      <form v-if="!pending&&revert<0" class="row" @submit.prevent="handle('observe')">
        <label>点击阈值（2–12）<input v-model.number="clicks" type="number" min="2" max="12" step="1" required></label>
        <label>可见曝光阈值（20–120）<input v-model.number="views" type="number" min="20" max="120" step="1" required></label>
        <button class="primary" :disabled="busy||clicks===live.active.clicks&&views===live.active.views">保存观察并回放</button>
      </form>
      <div class="row" v-if="pending">
        <strong>观察中 V{{pending.revision}} · 点击 {{pending.clicks}} / 可见曝光 {{pending.views}}</strong>
        <button type="button" :disabled="busy" @click="handle('replay')">重新回放</button>
        <button type="button" :disabled="busy" @click="handle('discard')">放弃观察</button>
      </div>
      <div v-if="comparison" class="compare">
        <b>本次回放 · {{comparison.samples.length}} 条</b>
        <div class="score">
          <span>判定改变 <b>{{comparison.changed}}</b></span>
          <span>正常样本误拦 <b>{{comparison.oldFalsePositive}} → {{comparison.newFalsePositive}}</b></span>
          <span>新规则漏拦 <b>{{comparison.misses}}</b></span>
        </div>
        <small>默认使用 16 条合成样本。历史样本只按人工复核结果统计误拦和漏拦，未定性的记录仅供比较。样本结果不能推断实际误拦率。</small>
        <label class="tick"><input v-model="onlyChanges" type="checkbox">只看判定改变</label>
        <div class="samples" tabindex="0" aria-label="回放结果">
          <div v-for="x in visible" :key="x.ref" class="sample">
            <span>{{x.source==='SYNTHETIC'?'合成':'历史'}} {{x.ref}}</span>
            <span>{{x.kind==='CLICK'?'点击':'可见曝光'}} {{x.count}} 次</span>
            <b>{{x.before?'待核':'通过'}} → {{x.after?'待核':'通过'}}</b>
            <span :class="{warn:x.afterFalsePositive||x.missed}">{{x.afterFalsePositive?'误拦':x.missed?'漏拦':x.stopped?'暂停计费':x.label==='UNKNOWN'?'未定性':x.label==='NORMAL'?'正常':'无效'}}</span>
          </div>
          <p v-if="!visible.length">没有符合条件的样本。</p>
        </div>
      </div>
      <form v-if="controls" class="decision" @submit.prevent="handle(revert<0?'activate':'rollback')">
        <label>变更理由<input v-model.trim="reason" required maxlength="180" placeholder="简述复核结论，请勿填写个人资料"></label>
        <label class="tick"><input type="checkbox" v-model="confirmed" required>我已核对，确认{{revert<0?'启用观察版 V'+pending.revision:revert===0?'恢复系统默认阈值':'恢复 V'+revert+' 的阈值'}}，只影响后续事件。</label>
        <div class="row"><button class="primary" :disabled="busy||!confirmed||!reason">{{revert<0?'确认启用':'确认回退'}}</button>
        <button v-if="revert>=0" type="button" :disabled="busy" @click="reset">取消</button></div>
      </form>
      <details v-if="live.history.length"><summary>查看历史版本与回退</summary>
        <div class="revision" v-for="x in live.history" :key="x.revision">
          <div>V{{x.revision}} · 点击 {{x.clicks}} / 可见曝光 {{x.views}} · {{x.phase==='ACTIVE'?'使用中':x.phase==='OBSERVING'?'观察中':x.activated?'已归档':'未启用'}}<small>{{x.reason||'暂未填写'}}</small></div>
          <button type="button" :disabled="busy" v-if="!pending&&archives.includes(x)" @click="reset();revert=x.revision">恢复此版</button>
        </div>
        <button type="button" :disabled="busy" v-if="!pending&&live.active.revision&&(live.active.clicks!==6||live.active.views!==60)" @click="reset();revert=0">恢复系统默认阈值</button>
      </details>
    </template>
    <span role="status" v-if="message||busy">{{busy?'正在核对…':message}}</span>
  </div>
</section>
</template>
<style scoped>
.rules,.rule-content,.compare,.decision,.rules label{display:grid;min-width:0;gap:12px}
.rules{color:#17355f;overflow-wrap:anywhere}
.rules .disclosure{display:flex;justify-content:flex-start;gap:8px;border:none;background:transparent;padding:0;color:#163d80;font-size:15px;font-weight:700;box-shadow:none}
.disclosure svg:last-child{margin-left:auto}.up{transform:rotate(180deg)}
.rules .row,.rules .revision,.rules .tick{display:flex;gap:10px;align-items:center;flex-wrap:wrap}
.rules .row{align-items:end}.row label,.row strong,.revision div{flex:1 1 200px}
.rules label{font-weight:500;font-size:13px;gap:6px}.rules input,.rules select{max-width:100%;width:100%;min-width:0}
.rules .tick{flex-wrap:nowrap;align-items:flex-start;line-height:1.65;color:#506484}
.rules .tick input{flex:none;width:16px;height:16px;margin:3px 2px 0 0;accent-color:#2256ec}
.rules .baseline,.compare,.decision{border-radius:12px;padding:14px;background:#f1f6ff}
.rules .compare{background:#f5f8fc}.score,.sample{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}
.score span{background:white;color:#51688a;font-size:13px;padding:12px;border-radius:8px}
.score b{display:block;color:#13345d;font-size:21px;margin-top:4px}.samples{max-height:216px;overflow:auto}
.sample,.revision{padding:10px 0;border-bottom:1px solid #dbe4f1;font-size:13px}.sample{grid-template-columns:repeat(4,1fr)}.revision small{display:block}
.rules details button{margin-top:10px}.rules summary{cursor:pointer;color:#234e9e}
.warn{color:#b14a0c}.rules small{color:#596d8b;line-height:1.6}
@media(max-width:700px){.score{grid-template-columns:1fr}.score b{display:inline;margin-left:12px;font-size:16px}.sample{grid-template-columns:repeat(2,1fr)}.rules .row label{flex-basis:100%}.rules .disclosure{flex-wrap:wrap}}
</style>
