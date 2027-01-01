<script setup lang="ts">
import {readPublicCertificate} from './publicCertificate'
import {computed,ref} from 'vue'
import {CircleCheck,FileCheck2,ShieldCheck} from 'lucide-vue-next'
type Row=Record<string,any>
const props=defineProps<{api:(path:string,body:Row)=>Promise<Row>,record:Row,publishers:Row[],ticket?:string}>()
const affiliation=ref({affiliate:false,publisher:'',confirmedAdvertiser:'',affiliationTicket:'',affiliationVerified:false})
const linkedReady=computed(()=>!affiliation.value.affiliate||!!(affiliation.value.publisher&&affiliation.value.confirmedAdvertiser===props.record.site&&affiliation.value.affiliationVerified&&/^[a-zA-Z0-9_-]{6,80}$/.test(affiliation.value.affiliationTicket)))
const emit=defineEmits(['changed','done'])
const row=ref({...props.record}),busy=ref(false),error=ref(''),reason=ref(''),focus=ref('origin')
const approvedPort=ref(false),verified=ref(false),authorized=ref(false),authorityRef=ref('')
const claim=computed(()=>!!row.value.isClaim)
const pending=computed(()=>['PENDING','VERIFIED'].includes(row.value.status))
const fields:Row={origin:'站点源地址或证书',site:'站点代号',name:'机构资料',contact:'负责人联系方式',sample:'商品页',privacy:'隐私说明',claim:'原机构确认'}
const cert=ref<{peerCertificate:string,peerFingerprint:string}>(),accepted=ref(false),reading=ref(false),fileError=ref(''),useDefault=ref(false)
const certReady=computed(()=>!reading.value&&!fileError.value&&(!cert.value||accepted.value))
const readable=(v:string)=>v.toUpperCase().match(/.{2}/g)?.join(':')
async function choose(e:Event){
  const picker=e.target as HTMLInputElement,file=picker.files?.[0]
  picker.value='';cert.value=undefined;accepted.value=false;fileError.value='';useDefault.value=false
  if(!file)return
  reading.value=true
  try{cert.value=await readPublicCertificate(file)}
  catch(e:any){fileError.value=e.message}
  finally{reading.value=false}
}
function clearCert(){cert.value=undefined;accepted.value=false;fileError.value=''}
async function act(status:string){
 if(busy.value)return
 busy.value=true;error.value=''
 try{
  const proving=status==='PROBE',renew=status==='CERT',r=row.value
  const policy=proving||renew?{...cert.value,fingerprintVerified:accepted.value,useDefault:useDefault.value}:{}
  const data=await props.api('console/'+(renew?'commerce-cert':proving?'commerce-proof':'commerce-review'),{...policy,id:r.id,revision:r.revision,site:r.site,status,approvedPort:approvedPort.value,
    ...affiliation.value,approvedOrigin:r.origin,verified:verified.value,authorized:authorized.value,authorityRef:authorityRef.value,focus:focus.value,reason:reason.value})
  if(renew){emit('done','已验证商城商品页并更新证书设置');return}
  if(!proving){emit('done',status==='APPROVED'?'商城已批准，可由负责人登录':'已退回补件');return}
  row.value={...r,peerFingerprint:data.peerFingerprint,revision:r.revision+1,status:data.ok?'VERIFIED':'PENDING',reason:data.reason||''}
  emit('changed')
 }catch(e:any){error.value=e.message}
 finally{busy.value=false}
}
</script>
<template>
<section class="check-shop">
 <div class="summary"><strong>{{row.name}}</strong><span class="pill PENDING">{{claim?'认领旧商城':'新商城'}}</span></div>
 <dl>
  <dt>负责人</dt><dd>{{row.username}} · {{row.contact}}</dd>
  <dt>站点</dt><dd>{{row.site}} · {{row.origin}}</dd>
  <dt>样例商品</dt><dd>{{row.origin}}{{row.sample}}</dd>
  <dt>隐私说明</dt><dd>{{row.origin}}{{row.privacy}}</dd>
  <template v-if="pending"><dt>验证期限</dt><dd>{{row.expires}}（服务器时间）</dd></template>
 </dl>
 <div v-if="row.peerFingerprint" class="peer"><b>当前测试证书 · SHA-256</b><code>{{readable(row.peerFingerprint)}}</code></div>
 <details class="tls" v-if="row.status==='PENDING'&&row.fresh||row.status==='APPROVED'">
  <summary>{{row.status==='APPROVED'?'管理商城证书':'商城使用自签证书？仅限受控演示'}}</summary>
  <div class="peer">
   <small>使用受信任证书时无需操作。测试证书仅绑定 {{row.origin}}，只用于聚量核验此商城。浏览器需另行信任。</small>
   <label>选择商城公钥证书<input type="file" accept=".cer,.crt,.pem" :disabled="busy||reading" @change="choose"></label>
   <small>仅限单张站点证书，禁止上传私钥或 PFX。请通过独立渠道向商城负责人核实指纹。</small>
   <p v-if="fileError" class="error" role="alert">{{fileError}}</p>
   <template v-if="cert">
    <code>SHA-256　{{readable(cert.peerFingerprint)}}</code>
    <label class="option"><input type="checkbox" v-model="accepted">我已通过独立渠道核对指纹及网站归属</label>
   </template>
   <button class="link" type="button" v-if="cert||fileError" @click="clearCert" :disabled="busy">移除所选文件</button>
   <template v-if="row.status==='APPROVED'">
    <label v-if="row.peerFingerprint&&!cert" class="option"><input type="checkbox" v-model="useDefault">已换成受信任的正式证书，取消单独绑定</label>
    <label class="option" v-if="cert||useDefault"><input type="checkbox" v-model="approvedPort">允许重新核验上述源地址与样例商品</label>
    <button v-if="cert||useDefault" type="button" class="btn" @click="act('CERT')" :disabled="busy||!approvedPort||!certReady">验证成功后更新</button>
   </template>
  </div>
 </details>
 <p v-if="cert&&row.status==='PENDING'">已选择测试证书。请核对指纹再验证。</p>
 <p v-if="row.reason" class="error">{{row.reason}}</p>
 <p v-if="error" role="alert" class="error">{{error}}</p>
 <template v-if="pending">
  <div class="checklist" v-if="row.status==='PENDING'&&row.fresh">
   <b><FileCheck2/> 核验网站控制权</b>
   <p>仅检查指定 HTTPS 源的验证文件和样例商品。系统拒绝内网、跳转与不受信任的证书。</p>
   <label class="option"><input type="checkbox" v-model="approvedPort"/>已确认申请与站点归属，允许核验 {{row.origin}} 的指定端口</label>
   <button class="btn" :disabled="!approvedPort||busy||!certReady" @click="act('PROBE')">{{busy?'核验中…':'核验证书、文件与商品'}}</button>
  </div>
  <p v-else-if="!row.fresh" class="error">验证文件已过期。请退回补件，通知负责人生成新文件。</p>
  <div class="checklist verified" v-else>
   <b><CircleCheck/> 证书、验证文件与商品页已通过</b>
   <label class="option"><input type="checkbox" v-model="verified"/>已通过可信渠道确认机构、申请人身份及联系方式，已核对隐私说明与撤回入口</label>
   <template v-if="claim">
    <label class="option"><input type="checkbox" v-model="authorized"/>原机构已独立确认负责人认领，保留现有凭证、计划与余额</label>
    <label>原机构确认工单号<input v-model.trim="authorityRef" maxlength="80" placeholder="至少 6 位，不填个人信息"/></label>
   </template>
   <label class="option"><input type="checkbox" v-model="affiliation.affiliate"/>登记同一机构的发布商身份（可选）</label>
   <div class="checklist" v-if="affiliation.affiliate">
    <small>仅记录机构关系。双方应使用不同站点代号和源地址，账本、权限与凭证独立。此操作不会授予代理权限。</small>
    <label>发布商主站<select v-model="affiliation.publisher" @change="affiliation.affiliationVerified=false">
     <option value="">{{publishers.length?'请选择已核验的机构':'暂无可选的独立发布商主站'}}</option>
     <option v-for="s in publishers" :key="s.site" :value="s.site">{{s.name}} · {{s.site}} · {{s.origin}}</option>
    </select></label>
    <label>再次输入广告主代号 {{row.site}}<input maxlength="12" v-model.trim="affiliation.confirmedAdvertiser" autocomplete="off"/></label>
    <label>关联核验工单号<input v-model.trim="affiliation.affiliationTicket" maxlength="80" placeholder="6–80 位字母、数字、下划线或短横线"/></label>
    <label class="option"><input type="checkbox" v-model="affiliation.affiliationVerified"/>已分别核对双方授权材料，确认同属一家机构</label>
   </div>
   <small>仅开通广告主工作台，跨站推荐与转化回传需另行审批。</small>
   <button class="primary" :disabled="busy||!verified||!linkedReady||claim&&(!authorized||authorityRef.length<6)" @click="act('APPROVED')"><ShieldCheck/>{{claim?'确认绑定负责人':'批准商城入驻'}}</button>
  </div>
  <details>
   <summary>退回补件</summary>
   <label>需补充的内容<select v-model="focus"><option v-for="(field,key) in fields" :key="key" :value="key">{{field}}</option></select></label>
   <label>给申请人的说明<textarea v-model.trim="reason" maxlength="180" placeholder="说明具体原因与修复建议"/></label>
   <button class="btn danger" :disabled="busy||!reason" @click="act('RETURNED')">确认退回补件</button>
  </details>
 </template>
 <p v-else-if="row.status==='APPROVED'">负责人已获批。仅该商城负责人可领取首次接入凭证。</p>
 <p v-if="row.affiliatePublisher" class="checklist">同一机构 · 广告主 {{row.site}} 与发布商 {{row.affiliatePublisher}}<br/>核验工单 {{ticket}} · 双方权限和结算独立</p>
</section>
</template>
<style scoped>
.peer{display:grid;gap:10px;min-width:0;background:#f4f7fc;padding:12px;border-radius:10px;margin-top:8px}.peer code,.peer label,.peer input[type=file]{overflow-wrap:anywhere;max-width:100%;min-width:0;white-space:normal}.peer code{font-size:13px;line-height:1.55}.tls summary{color:var(--blue);font-size:14px;cursor:pointer}
.check-shop,.checklist{display:grid;gap:14px;min-width:0;overflow-wrap:anywhere}.check-shop>*{min-width:0}
.summary,.checklist b,.option{display:flex;gap:9px;align-items:center}.summary{justify-content:space-between}
.check-shop p,.check-shop dl,.check-shop dd{margin:0;line-height:1.65}
.check-shop dl{display:grid;grid-template-columns:auto minmax(0,1fr);gap:8px 16px}.check-shop dt{color:var(--sub)}
.checklist{border:1px solid var(--blue-border);background:var(--blue-soft);padding:16px;border-radius:12px}
.verified{border-color:var(--emerald-border);background:var(--emerald-soft)}.verified b{color:var(--emerald)}
.check-shop .option{display:flex;align-items:flex-start;line-height:1.6;cursor:pointer;margin:0}
.check-shop .option input{width:17px;height:17px;flex:none;margin:3px 0;accent-color:var(--blue)}
summary{cursor:pointer;padding:9px 0;font-weight:600;color:var(--ink-2)}details label{margin:12px 0}
</style>
