<script setup lang="ts">
import {computed,ref,watch} from 'vue'
import PrivacyHealth from './PrivacyHealth.vue'
import {ShieldCheck,FileJson,Search,ChevronRight,Check,AlertCircle,RotateCcw} from 'lucide-vue-next'
type Row=Record<string,any>
const props=defineProps<{rows:Row[],api:(p:string,data?:Row)=>Promise<any>}>()
const emit=defineEmits<{saved:[message:string]}>()
const term=ref(''),site=ref(''),draft=ref<Row>({}),saving=ref(false),error=ref(''),confirm=ref(false)
const savedSite=ref('')
const modes=[
 ['DUAL','并行接入','新旧接口都可用。各笔请求只入账一次。'],
 ['V3_ONLY','统一接口','新请求只走 V3。切换前请确认本站已升级。'],
 ['COMPAT','退回兼容','暂停 V3 新请求，使用旧版 Hub 或 V2。'],
 ['PAUSED','暂停服务','停用投放并撤销跨站关系。恢复服务后需重新授权。']]
const fields:Record<string,string>={catalog:'商品与目录',advertising:'计划提交',sharing:'跨站合作',attribution:'转化回传',serving:'广告位投放',local_interest:'本站兴趣'}
const list=computed(()=>props.rows.filter(r=>(r.name+' '+r.site+' '+(r.origin||'')).toLowerCase().includes(term.value.trim().toLowerCase())))
const selected=computed(()=>props.rows.find(r=>r.site===site.value))
const names=computed(()=>selected.value?.kind==='PUBLISHER'?['serving','local_interest','sharing']:['catalog','advertising','attribution','sharing'])
const status=(r:Row)=>r.status==='FROZEN'?'已冻结':r.channel==='PAUSED'?'已暂停':!r.origin?'内置站点':r.checkedAt?'接口已连接':r.kind==='ADVERTISER'?'可用工作台':r.serving&&r.channel!=='COMPAT'?'可网页投放':'网页投放关闭'
const changes=computed(()=>names.value.filter(k=>draft.value[k]!==!!+selected.value?.[k]).map(k=>(draft.value[k]?'开通':'关闭')+fields[k]))
function toggle(){
 const previous=selected.value!.channel
 draft.value.channel=draft.value.channel==='PAUSED'?(previous==='PAUSED'?'DUAL':previous):'PAUSED'
 confirm.value=false
}
const changed=computed(()=>!!selected.value&&(draft.value.channel!==selected.value.channel||names.value.some(k=>draft.value[k]!==!!+selected.value![k])))
function load(r?:Row){
 if(!r)return
 site.value=r.site; draft.value={site:r.site,channel:r.channel,revision:r.revision}
 for(const k of names.value)draft.value[k]=!!+r[k]
 confirm.value=false;error.value=''
}
watch(()=>props.rows,rs=>{if(savedSite.value||!changed.value){load(rs.find(r=>r.site===(savedSite.value||site.value))||rs[0]);savedSite.value=''}},{immediate:true})
function choose(r:Row){if(!changed.value||window.confirm('放弃当前站点未保存的修改？'))load(r)}
async function save(){
 if(!changed.value||saving.value)return
 if(!confirm.value){confirm.value=true;return}
 saving.value=true;error.value=''
 try{const patch={...draft.value};if(patch.sharing===!!+selected.value!.sharing)delete patch.sharing;await props.api('console/site-policy',patch);savedSite.value=site.value;confirm.value=false;emit('saved','已更新站点设置')}
 catch(e){error.value=(e as Error).message;confirm.value=false}
 finally{saving.value=false}
}
</script>
<template>
<section class="policy-panel" data-testid="site-policy">
 <div class="policy-intro"><ShieldCheck :size="24"/><div><h2>站点与权限</h2><p>选择站点查看状态，按需开放服务。</p></div>
 <a href="/ads/api/v3/adpulse-api.json" download="adpulse-api.json"><FileJson :size="16"/> 下载接口规范</a></div>
 <div class="split">
 <aside class="pick"><label><Search :size="17"/><input type="search" aria-label="搜索接入站点" v-model="term" placeholder="名称、代号或域名"/></label>
 <div class="site-list"><button v-for="r in list" :key="r.site" type="button" :aria-pressed="r.site===site" :disabled="saving" @click="choose(r)">
 <span><strong>{{r.name}}</strong><small>{{r.site}} · {{status(r)}}</small></span><ChevronRight :size="17"/></button>
 <p v-if="!list.length">没有匹配的站点</p></div></aside>
 <form v-if="selected" @submit.prevent="save" @change="confirm=false" class="detail">
 <div class="row"><h3>{{selected.name}}</h3><span class="state" :class="{stop:['已冻结','已暂停'].includes(status(selected))}">{{status(selected)}}</span></div>
 <p>{{selected.kind==='PUBLISHER'?'发布商':'电商平台'}} · {{selected.site}} <br v-if="selected.origin"/>{{selected.origin}}</p>
 <div class="health-actions">
  <p>{{draft.channel==='PAUSED'?'暂停新投放，关闭现有跨站授权和转化授权。仍可撤回和删除数据。':selected.status==='FROZEN'?'会员已冻结，需在会员管理恢复。':selected.kind==='ADVERTISER'?'普通投放无需跨站授权。后台导入和接口同步可分开使用。':'网站归属审核通过即可使用极简投放。勾选跨站合作后，用户可在广告卡片授权。'}}</p>
  <button type="button" class="btn" :disabled="saving||selected.status==='FROZEN'" @click="toggle">{{draft.channel==='PAUSED'?'恢复服务':'暂停服务'}}</button>
 </div>
 <fieldset :disabled="saving"><legend>允许使用的功能</legend><div class="caps"><label v-for="k in names" :key="k"><input type="checkbox" :disabled="draft.channel==='PAUSED'||(k==='sharing'&&selected.kind!=='PUBLISHER'&&!!selected.origin&&!selected.checkedAt&&!draft.sharing)" v-model="draft[k]"/>{{fields[k]}}</label></div></fieldset>
 <p>开通能力后，仍需完成对应联调和审核。使用个人数据前还需取得用户对该用途的授权。</p>
 <details class="advanced" :key="selected.site"><summary>高级设置 · 接口版本</summary>
 <fieldset :disabled="saving"><legend>接入方式</legend><div class="modes">
 <label v-for="m in modes" :key="m[0]" :class="{chosen:draft.channel===m[0]}"><input type="radio" v-model="draft.channel" name="channel" :value="m[0]"/><span><b>{{m[1]}}</b><small>{{m[2]}}</small></span></label>
 </div></fieldset>

 <small>设置记录第 {{selected.revision}} 版 · 当前使用{{modes.find(m=>m[0]===selected?.channel)?.[1]}}</small>
 </details>
 <div v-if="error" role="alert" class="warn"><AlertCircle :size="18"/>{{error}}</div>
 <div v-if="confirm" class="warn" role="status">将立即更新「{{selected.name}}」。{{draft.channel!==selected.channel?modes.find(m=>m[0]===draft.channel)?.[1]+'。':''}}{{changes.length?changes.join('、')+'。':''}}{{draft.channel==='PAUSED'||(!draft.sharing&&+selected.sharing)?'本次操作会撤销既有跨站授权，无法直接恢复。':'已有账单与历史记录保持不变。'}}{{selected.kind==='ADVERTISER'&&(draft.channel==='PAUSED'||(!draft.attribution&&+selected.attribution))?'转化授权将一并失效，恢复能力后需重新申请。':''}}</div>
 <div class="actions"><button type="button" class="btn" :disabled="saving||!changed" @click="load(selected)"><RotateCcw :size="15"/>还原</button><button class="btn primary" :disabled="saving||!changed"><Check :size="16"/>{{saving?'保存中…':confirm?'确认生效':'保存设置'}}</button></div>
 </form>
 </div>
 <details class="advanced checks" v-if="selected" :key="selected.site"><summary>查看授权与数据质量</summary><PrivacyHealth :site="selected.site" :name="selected.name" :api="api"/></details>
</section>
</template>
<style scoped>
.health-actions{margin-top:14px;background:#f5f8fc;border-radius:12px;padding:12px 16px;display:flex;align-items:center;gap:12px;flex-wrap:wrap}
.health-actions p{margin:0!important;flex:1;min-width:min(170px,100%)}.detail p{overflow-wrap:anywhere}.row span.state{font-weight:650;background:#e5f6f0;color:#126452;padding:4px 10px;border-radius:100px}.row span.stop{background:#fff3df;color:#975813}
.advanced{font-size:14px;margin-top:18px}.advanced>summary{cursor:pointer;color:#284b79;font-weight:600;min-height:28px;line-height:2}.checks{background:white;padding:12px 18px;border:1px solid #dfe6f0;border-radius:14px}

.policy-panel{color:#192c47;max-width:1170px;margin:auto}.policy-intro,.row,.actions,.caps,.policy-intro a,.pick label,.modes label,.caps label,.warn,.actions button{display:flex;align-items:center;gap:10px}.policy-intro{margin-bottom:22px;color:#2457bb;flex-wrap:wrap}.policy-intro a{margin-left:auto;font-size:14px;font-weight:600;color:#2457bb;text-decoration:none;background:#e9f0ff;padding:10px 14px;border-radius:9px}
.policy-panel h2,.policy-panel h3{font-size:20px;color:#13243a;margin:0;overflow-wrap:anywhere}.policy-panel p,.policy-panel small,.row span{font-size:13px;color:#566981;line-height:1.65;margin:4px 0 0}.split{display:grid;grid-template-columns:minmax(220px,29%) 1fr;gap:18px}.pick,.detail{position:static;background:white;border:1px solid #dfe6f0;border-radius:16px;min-width:0;width:auto;height:auto;box-shadow:0 4px 18px #14275305}.pick{padding:14px;display:block;align-self:start}.pick label{color:#66758e;border:1px solid #d3ddea;padding:0 10px;border-radius:8px;margin-bottom:10px}.pick input{width:100%;min-width:0;outline:none;box-shadow:none;border:none;height:40px;padding:0}.pick label:focus-within{outline:2px solid #2463df}.site-list{overflow:auto;max-height:510px}.site-list button{border:none;background:none;width:100%;display:flex;align-items:center;justify-content:space-between;padding:12px;text-align:left;border-radius:9px;color:#193251}.site-list button:hover{background:#f4f7fb}.site-list button[aria-pressed=true]{color:#1b54bf;background:#ebf2ff}.site-list strong,.site-list small,.modes small{display:block;overflow-wrap:anywhere}.detail{padding:25px}.row{justify-content:space-between;flex-wrap:wrap}.policy-panel fieldset{margin:24px 0 12px;padding:0;min-width:0;border:none}.policy-panel legend{font-size:15px;font-weight:700;margin-bottom:12px}.modes{display:grid;grid-template-columns:1fr 1fr;gap:10px}.modes label{border:1px solid #d9e3ee;padding:15px;border-radius:12px;align-items:start;cursor:pointer;font-size:14px}.modes label.chosen{border-color:#3971da;background:#f3f7ff;color:#1b54bf}.policy-panel input[type=radio],.policy-panel input[type=checkbox]{width:17px;height:17px;padding:0;flex:none;accent-color:#235adb;margin:2px 0}.caps,.actions{flex-wrap:wrap}.caps label{padding:10px 12px;background:#f3f6fb;border-radius:8px;font-size:14px;cursor:pointer}.actions{border-top:1px solid #e0e6f1;padding-top:17px;margin-top:22px;justify-content:end}.actions button{min-height:42px}.warn{border-radius:8px;color:#854600;background:#fff6e2;padding:12px;font-size:14px;margin-top:15px}
@media(max-width:1040px){.split{grid-template-columns:1fr}.site-list{max-height:165px}.detail{padding:18px}}
@media(max-width:620px){.modes{grid-template-columns:1fr}.policy-intro a{margin-left:0}.pick input{font-size:16px}.policy-intro>svg{display:none}.caps label{min-height:44px}.modes label{padding:12px}}
</style>
