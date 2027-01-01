<script setup lang="ts">
import {computed, nextTick, ref} from 'vue'
import {saveTicket,suggestSite,asPath} from './joinHelpers'
let lastSite=''
import {ArrowRight,Check,ClipboardCopy,Download,FileCheck2,RefreshCw,ShieldCheck} from 'lucide-vue-next'
type Row=Record<string,any>
const props=defineProps<{api:(url:string,body:Row)=>Promise<Row>}>()
const emit=defineEmits(['login'])
const verification=ref('')
const tracking=ref(false),busy=ref(false),error=ref(''),notice=ref(''),receipt=ref(''),result=ref<Row>({})
const form=ref<Row>({username:'',password:'',name:'',site:'',origin:'',sample:'',privacy:'',contact:'',isClaim:false})
const statuses:Row={DRAFT:'已保存草稿',PENDING:'待验证站点',VERIFIED:'等待审批',RETURNED:'待补件',APPROVED:'已批准',WITHDRAWN:'已撤回'}
const fields:Row={name:'机构名称',contact:'负责人联系方式',site:'站点代号',origin:'站点源地址',sample:'样例商品路径',privacy:'隐私说明路径',claim:'原机构确认'}
const state=computed(()=>result.value.status)
const editable=computed(()=>!state.value||['DRAFT','RETURNED'].includes(state.value))
const step=computed(()=>state.value==='APPROVED'?3:state.value==='VERIFIED'?2:state.value==='PENDING'?1:0)
const feedback=ref<HTMLDivElement>()
async function send(action:string){
 if(busy.value)return
 if(action==='withdraw'&&!confirm('撤回后验证文件立即失效。这份申请将无法继续处理，确定撤回？'))return
 if(action==='renew'&&result.value.fresh&&!confirm('当前验证文件会立即失效，需要重新上传。继续吗？'))return
 busy.value=true;error.value='';notice.value=''
 try{
  const payload:Row={action,receipt:receipt.value,revision:result.value.revision}
  if(['save','submit'].includes(action)){
   lastSite=suggestSite(form.value,'s',lastSite)
   asPath(form.value,'sample');asPath(form.value,'privacy')
   Object.assign(payload,form.value)
   if(action==='save')payload.verification=verification.value
   if(state.value){delete payload.password;delete payload.username}
  }
  const answer=await props.api('console/commerce-intake',payload)
  if(answer.receipt)receipt.value=answer.receipt
  result.value=answer
  verification.value=''
  form.value={...Object.fromEntries(Object.keys(form.value).map(k=>[k,answer[k]||''])),password:'',isClaim:!!answer.isClaim}
  tracking.value=false
  notice.value=action==='save'?'草稿已保存，可使用私有回执继续填写。':action==='track'?'已更新申请状态。':action==='renew'?'已签发新文件，请重新上传。':''
 }catch(e:any){error.value=e.message}
 finally{busy.value=false;await nextTick();feedback.value?.scrollIntoView({block:'nearest'})}
}
function download(){
 const a=document.createElement('a')
 a.href=URL.createObjectURL(new Blob([result.value.challenge],{type:'text/plain;charset=utf-8'}));a.download='adpulse.txt';a.click()
 setTimeout(()=>URL.revokeObjectURL(a.href),1000)
}
async function copy(){
 try{await navigator.clipboard.writeText(receipt.value);notice.value='已复制私有回执。'}
 catch{notice.value='请选中回执手动复制。'}
}
</script>
<template>
<div class="admission">
 <div class="segment" v-if="!state">
  <button :aria-pressed="!tracking" @click="tracking=false;receipt='';error=''">申请入驻</button>
  <button :aria-pressed="tracking" @click="tracking=true;error=''">查询与补件</button>
 </div>
 <div class="rail" v-if="!tracking&&state!=='WITHDRAWN'">
  <span v-for="(s,i) in ['填写资料','验证网站','资质审核','录入商品']" :class="{active:i<=step}" :key="s"><b>{{i+1}}</b>{{s}}</span>
 </div>
 <form v-if="tracking" @submit.prevent="send('track')">
  <label>电商申请私有回执<input v-model.trim="receipt" autocomplete="off" required maxlength="100" placeholder="填写保存草稿或提交时获得的回执"/></label>
  <small>公开的站点验证文件不能用于查询。发布商请从「第三方网站入驻」查询。</small>
  <button class="primary wide" :disabled="busy">查询进度</button>
 </form>
 <div ref="feedback" class="feedback" aria-live="polite">
  <p class="error" role="alert" v-if="error">{{error}}</p>
  <p class="saved" v-if="notice"><Check/>{{notice}}</p>
  <template v-if="state">
   <div class="spread"><strong>#{{result.id}}　{{result.name||result.username}}</strong><span class="pill" :class="state==='APPROVED'?'APPROVED':'PENDING'">{{statuses[state]}}</span></div>
   <div class="block" v-if="state!=='WITHDRAWN'">
    <label>私有回执 · 请单独保管，切勿上传至网站<input aria-label="商城私有回执" :value="receipt" readonly @focus="($event.target as HTMLInputElement).select()"/></label>
    <div class="spread"><button type="button" class="link" @click="saveTicket('电商',result.site||'shop',receipt)">下载私有回执</button><button class="link" @click="copy"><ClipboardCopy/>复制回执</button><button class="link" v-if="!editable" :disabled="busy" @click="send('track')"><RefreshCw/>刷新进度</button></div>
   </div>
   <p class="error" v-if="result.reason">{{fields[result.focus]}} · {{result.reason}}</p>
  </template>
 </div>
 <form v-if="!tracking&&editable" @submit.prevent="send('submit')">
  <div class="choices">
   <button type="button" v-for="(v,i) in ['接入新商城','认领已登记商城']" :key="v" :aria-pressed="Number(form.isClaim)===i" @click="form.isClaim=!!i">{{v}}</button>
  </div>
  <small v-if="form.isClaim">仅适用于未绑定负责人的商城。请使用原站点代号和地址，由原机构向管理员确认。原计划、余额和密钥保持不变。</small>
  <small v-else>只需拥有独立商城并能上传验证文件。审核后可以用表格录入商品。只有店铺链接？请选择个人 / 企业商家注册投放。</small>
  <div class="pair" v-if="!state">
   <label>负责人账号<input v-model.trim="form.username" required minlength="3" maxlength="40" placeholder="至少 3 位，获批后登录" autocomplete="username"/></label>
   <label>登录密码<input type="password" v-model="form.password" required minlength="8" maxlength="128" placeholder="至少 8 位" autocomplete="new-password"/></label>
  </div>
  <label>商城地址<input type="url" v-model.trim="form.origin" @blur="lastSite=suggestSite(form,'s',lastSite)" required maxlength="240" placeholder="https://shop.example.org:8448"/></label>
  <div class="pair">
   <label>机构名称<input v-model.trim="form.name" required maxlength="60" placeholder="远山数码"/></label>
   <label>站点代号<input v-model.trim="form.site" pattern="[a-z][a-z0-9_]{1,11}" required maxlength="12" placeholder="自动生成，可修改"/></label>
  </div>
  <label>负责人及业务联系方式<input v-model.trim="form.contact" required maxlength="120" placeholder="仅供管理员核对，请勿填写买家信息"/></label>
  <small>支持公网 IPv4 或域名。请填写 HTTPS 地址与端口，不含路径，证书需覆盖该主机。自签演示环境请将站点公钥证书与指纹另行交给管理员。</small>
  <div class="pair">
   <label>样例商品链接或路径<input @blur="asPath(form,'sample')" v-model.trim="form.sample" required maxlength="240" placeholder="/products/101"/></label>
   <label>隐私说明链接或路径<input @blur="asPath(form,'privacy')" v-model.trim="form.privacy" required maxlength="240" placeholder="/privacy"/></label>
  </div>
  <details class="stash"><summary>暂存申请，稍后继续填写</summary>
  <div class="block" v-if="state!=='DRAFT'||form.contact!==result.contact">
   <label>草稿验证码 · 直接提交无需填写<input v-model.trim="verification" maxlength="16" autocomplete="one-time-code" placeholder="管理员签发的 16 位验证码"/></label>
   <small>需要暂存时，请将负责人账号及上述联系方式交给平台管理员核实，收到验证码后 15 分钟内保存。再次编辑同一草稿且联系方式不变时免填。</small>
  </div>
  <button class="btn" type="button" @click="send('save')" :disabled="busy">保存草稿</button></details>
  <div class="spread">
  <button class="primary" :disabled="busy">{{busy?'处理中…':state==='RETURNED'?'补件并重新提交':'提交并生成验证文件'}}<ArrowRight/></button></div>
 </form>
 <div class="block proof" v-if="state==='PENDING'">
  <strong><FileCheck2/> 在商城根目录发布验证文件</strong>
  <code>{{result.origin}}/.well-known/adpulse.txt</code>
  <p>公开文件只包含随机验证内容。平台管理员确认申请与端口后，系统会检查证书、文件内容及商品页能否直接打开。</p>
  <p :class="{expired:!result.fresh}">{{result.fresh?'有效至 '+result.expires+'（服务器时间）':'验证文件已过期，请重新生成。'}}</p>
  <div class="spread"><button class="primary" v-if="result.fresh" @click="download"><Download/>下载验证文件</button><button class="btn" :disabled="busy" @click="send('renew')">重新生成</button></div>
 </div>
 <p v-if="state==='VERIFIED'" class="block"><ShieldCheck/> 网站已核验，请等待管理员审批。{{result.fresh?'暂时保留验证文件。':'验证过期后需退回补件。'}}</p>
 <div v-if="state==='APPROVED'" class="block">
  <b>申请已批准，请移除公开的验证文件。</b>
  <p v-if="result.affiliatePublisher">已与发布商 {{result.affiliatePublisher}} 登记为同一机构。双方凭证、权限和账本各自独立。</p>
  <p>使用负责人账号登录，在「商城接入」录入商品或导入表格，再提交第一条广告。</p>
  <button class="primary" @click="emit('login',result.username)">返回登录<ArrowRight/></button>
 </div>
 <p v-else-if="state==='WITHDRAWN'">该申请已撤回，验证文件已失效。请从商城移除该文件。</p>
 <button v-else-if="state" class="link danger" :disabled="busy" @click="send('withdraw')">撤回这份申请</button>
</div>
</template>
<style scoped>
.stash summary{cursor:pointer;color:var(--sub);font-size:13px;line-height:2.5}.stash .btn{margin-top:10px}.proof a{text-decoration:none}
.admission,.admission form,.block,.feedback:not(:empty){display:grid;gap:14px;min-width:0;overflow-wrap:anywhere}
.admission>* , .admission form>*,.admission label{min-width:0}.admission label{margin:0}.feedback:empty{display:none}
.admission p{margin:0;line-height:1.65}.spread,.rail,.rail span,.block strong,.saved,.choices{display:flex;align-items:center;gap:8px}
.spread,.rail{justify-content:space-between;flex-wrap:wrap}.rail span{color:var(--sub);font-size:13px;gap:5px}
.rail b{border-radius:50%;width:21px;height:21px;display:grid;place-items:center;background:var(--surface-muted)}.rail .active{color:var(--blue);font-weight:600}.rail .active b{background:var(--blue);color:white}
.choices button{flex:1;min-height:42px;border:1px solid var(--line);border-radius:10px;color:var(--ink-2)}
.choices [aria-pressed=true]{background:var(--blue-soft);border-color:var(--blue-border);color:var(--blue);font-weight:600}
.block{background:var(--surface-subtle);padding:14px;border-radius:12px;border:1px solid var(--line);gap:10px}
.proof{background:var(--blue-soft);border-color:var(--blue-border)}.block code{white-space:normal;color:var(--blue);padding:10px;background:white;border-radius:8px}
.block input{font-family:var(--mono);font-size:13px}.saved{color:var(--emerald)}.expired,.admission .danger{color:var(--crimson)}
@media(max-width:530px){.admission .pair,.rail{display:grid;grid-template-columns:1fr;gap:12px}.rail{grid-template-columns:1fr 1fr}.spread button{flex:1;min-height:42px}.choices button{font-size:13px}}
</style>
