<script setup lang="ts">
import {ref} from 'vue'
import {saveText,saveTicket,suggestSite} from './joinHelpers'
let lastSite=''
import {Globe2, FileCheck2, KeyRound, Copy, Check, ShieldCheck} from 'lucide-vue-next'
type Row=Record<string,any>
const props=defineProps<{mode:string;record:Row;api:(path:string,data:Row)=>Promise<Row>}>()
const emit=defineEmits(['update','done'])
const source=props.record
const form=ref<Row>({site:source.site||'',name:source.name||'',origin:source.origin||'',mediaType:source.mediaType||'其他',creativeFormat:source.creativeFormat||'STANDARD',note:source.note||''})
const lookup=ref(false),receipt=ref(''),result=ref<Row|null>(props.mode==='detail'||props.mode==='review'?source:null)
const busy=ref(false),error=ref(''),copied=ref(''),verified=ref(false),reason=ref('')
async function submit(decision=''){
  if(busy.value)return
  if(!decision&&!lookup.value)lastSite=suggestSite(form.value,'p',lastSite)
  error.value='';busy.value=true
  try{
    if(decision){
      await props.api('console/site-review',{id:source.id,status:decision,verified:verified.value,reason:reason.value})
      emit('done',decision==='APPROVED'?'已开通，发布商可直接复制网页代码':'申请已驳回')
    }else if(lookup.value){
      result.value=await props.api('console/site-track',{receipt:receipt.value})
    }else{
      const path=props.mode==='public'?'onboard':'site-request'
      result.value=await props.api('console/'+path,{...form.value,receipt:receipt.value})
      form.value.password=''
      receipt.value=result.value.receipt
      emit('update')
    }
  }catch(e:any){error.value=e.message}finally{busy.value=false}
}
function retry(){
  const {site,name,mediaType,origin,creativeFormat,note}=result.value!
  form.value={site,name,mediaType,origin,creativeFormat,note:note||''}
  lookup.value=false;result.value=null;error.value=''
}
async function copy(value:string){
 try{await navigator.clipboard.writeText(value);copied.value=value}
 catch{error.value='请选中文本手动复制'}
}
</script>
<template>
<div class="apply-site">
 <template v-if="!result">
  <div class="segment" v-if="mode==='public' && (!receipt || lookup)">
    <button :aria-pressed="!lookup" @click="lookup=false;receipt='';error=''">新发布商入驻</button>
    <button :aria-pressed="lookup" @click="lookup=true;error=''">查询进度</button>
  </div>
  <form v-if="lookup" @submit.prevent="submit()">
   <label>申请回执<input v-model.trim="receipt" autocomplete="off" placeholder="填写提交后保存的查询码" required/></label>
   <button class="primary wide" :disabled="busy">查询申请</button>
  </form>
  <form v-else @submit.prevent="submit()" class="site-form">
   <p>提交资料后，需将验证文件放到网站指定路径，供平台管理员人工核验。</p>
   <div v-if="mode==='public'&&!receipt" class="pair">
    <label>机构账号<input v-model.trim="form.username" minlength="3" maxlength="40" autocomplete="username" required placeholder="审核通过后用于登录"/></label>
    <label>登录密码<input v-model="form.password" type="password" minlength="8" maxlength="128" autocomplete="new-password" required placeholder="至少 8 位"/></label>
   </div>
   <label>网站地址<input type="url" required v-model.trim="form.origin" @blur="lastSite=suggestSite(form,'p',lastSite)" maxlength="240" placeholder="https://events.example.org:8443"/></label>
   <small>只填写网站首页地址，支持 HTTPS 域名或 IP 加端口。系统会为你建议一个站点代号。</small>
   <div class="pair">
    <label>站点名称<input v-model.trim="form.name" required maxlength="60" placeholder="城市活动日历"/></label>
    <label>站点代号<input v-model.trim="form.site" required pattern="[a-z][a-z0-9_]{1,11}" maxlength="12" placeholder="自动生成，可修改"/></label>
   </div>
   <small>代号用于生成接入代码，允许 2 至 12 位小写字母、数字或下划线，以字母开头。</small>
   <div class="pair">
    <label>媒体形式<input v-model.trim="form.mediaType" required maxlength="32" list="media-kinds" placeholder="可自定义，如社区"/></label>
    <datalist id="media-kinds"><option v-for="s in ['新闻资讯','短视频','社区','工具','活动日历']" :key="s" :value="s"/></datalist>
    <label>素材版式<select v-model="form.creativeFormat"><option value="STANDARD">通用版</option><option value="VERTICAL">竖版优先</option></select></label>
   </div>
   <label>运营说明<textarea v-model.trim="form.note" required maxlength="180" placeholder="简述受众、内容和计划放置广告的位置"/></label>
   <button class="primary wide" :disabled="busy"><Globe2/>{{busy?'正在提交':'提交站点申请'}}</button>
  </form>
 </template>
 <template v-else>
  <div class="line"><h3>{{result.name||form.name}}</h3><span class="pill" :class="result.status">{{({PENDING:'待审核',REJECTED:'已驳回',APPROVED:'已通过'} as Row)[result.status]}}</span></div>
  <p>#{{result.id}} · {{result.site}} · {{result.origin}}</p>
  <template v-if="mode==='public'&&receipt">
   <label>申请回执 · 请单独保存，勿放到网站<textarea readonly :value="receipt" aria-label="申请回执" @focus="($event.target as HTMLTextAreaElement).select()"/></label>
   <button class="link" type="button" @click="saveTicket('发布商',result.site,receipt)">下载私有回执</button>
   <button class="link" @click="copy(receipt)"><KeyRound/>{{copied===receipt?'已复制':'复制查询码'}}</button>
  </template>
  <button v-if="mode==='public'&&receipt&&result.status==='PENDING'" class="link" type="button" :disabled="busy" @click="lookup=true;submit()">刷新进度</button>
  <p v-if="result.note">{{result.username}} · {{result.mediaType}} · {{result.creativeFormat==='VERTICAL'?'竖版优先':'通用版'}}<br/>{{result.note}}</p>
  <div v-if="result.status==='PENDING'" class="proof">
   <b><FileCheck2/> {{mode==='review'?'人工核验文件':'请发布纯文本验证文件'}}</b>
   <p>{{result.origin}}/.well-known/adpulse.txt</p>
   <button type="button" v-if="mode!=='review'" class="primary" @click="saveText('adpulse.txt',result.challenge)">下载验证文件</button>
   <a :href="result.origin+'/.well-known/adpulse.txt'" rel="noopener noreferrer" class="link" target="_blank">打开验证地址 ↗</a>
   <code>{{result.challenge}}</code>
   <button class="link" @click="copy(result.challenge)"><Check v-if="copied===result.challenge"/><Copy v-else/>{{copied===result.challenge?'已复制':'复制文件内容'}}</button>
   <small>只公开上述验证内容。请勿上传申请回执、登录密码或密钥。</small>
  </div>
  <p v-if="result.status==='APPROVED'">站点已开通。请登录发布商工作台，在「站点管理」选择“接入广告”。选择极简投放，复制代码到登记网站即可。</p>
  <template v-if="result.status==='REJECTED'"><p>处理意见　{{result.reason}}</p><button v-if="mode==='public'" class="btn" @click="retry">修改后重新提交</button></template>
  <template v-if="mode==='review'&&result.status==='PENDING'">
   <label class="verify"><input type="checkbox" v-model="verified"/>已人工核实申请人、域名归属和文件内容</label>
   <small>请通过可信渠道核验，不访问陌生内网地址或下载未知文件。</small>
   <label>处理意见<textarea v-model.trim="reason" maxlength="180" placeholder="驳回时请说明原因"/></label>
   <div class="line">
    <button class="btn danger" :disabled="busy||!reason" @click="submit('REJECTED')">驳回申请</button>
    <button class="primary" :disabled="busy||!verified" @click="submit('APPROVED')"><ShieldCheck/>批准接入</button>
   </div>
  </template>
 </template>
 <p v-if="error" class="error" role="alert">{{error}}</p>
</div>
</template>
<style scoped>
.apply-site,.site-form{display:grid;gap:15px;min-width:0;overflow-wrap:anywhere}
.apply-site>*{min-width:0}.line,.proof b,.verify{display:flex;align-items:center;gap:9px}.line{justify-content:space-between}
.apply-site .verify input{width:17px;height:17px;accent-color:#2554f0;margin:0;flex:none}
.proof{background:#f3f7ff;border:1px solid #d6e3ff;border-radius:12px;padding:16px;display:grid;gap:10px;min-width:0}
.proof code{background:white;padding:9px;border-radius:7px;white-space:pre-wrap;word-break:break-all}
.proof .link{justify-self:start}.apply-site label,.apply-site .pair{min-width:0}.apply-site p{margin:0}
@media(max-width:530px){.site-form .pair{grid-template-columns:1fr;display:grid;gap:14px}}
</style>
