<script setup lang="ts">
import {computed,ref,onMounted,watch} from 'vue'
import {Check,Copy,Download,RefreshCw,ArrowRight,ArrowUpRight,KeyRound,Code2} from 'lucide-vue-next'
import TraceLookup from './TraceLookup.vue'
import {saveText} from './joinHelpers'
type Row=Record<string,any>
const props=defineProps<{api:(path:string)=>Promise<any>;adsOrigin?:string;siteKey:string;siteName:string;slots:Row[];initialSlot?:string;categories:Row}>()
const emit=defineEmits(['notify','visit','open'])
const data=ref<Row>(),busy=ref(false),issue=ref(''),mode=ref<'web'|'preview'|'live'>('web')
const selected=ref(props.initialSlot||''),category=ref(''),copied=ref(false),chosen=ref<string[]>([])
const slots=computed<Row[]>(()=>data.value?.slots||props.slots.filter(x=>x.site===props.siteKey))
const enabled=computed(()=>slots.value.filter(x=>x.enabled))
const unit=computed<Row>(()=>slots.value.find(x=>x.code===selected.value)||enabled.value[0]||slots.value[0]||{})
const picked=computed(()=>enabled.value.filter(x=>chosen.value.includes(x.code)))
const info=computed<Row>(()=>data.value?.info||{})
const base=computed(()=>props.adsOrigin||location.origin)
const web=computed(()=>mode.value==='web'),preview=computed(()=>mode.value==='preview')
const active=computed(()=>!!info.value.active&&!!info.value.serving&&['DUAL','V3_ONLY'].includes(info.value.channel)&&
 (web.value?!!info.value.webReady&&picked.value.length>0:!!unit.value.enabled))
const topic=computed(()=>category.value?' data-category="'+category.value+'"':'')
const snippet=computed(()=>web.value?
 ['<script async src="'+base.value+'/ads/sdk.js"><'+'/script>',...picked.value.map(x=>
 '<div class="adpulse-ad" data-site="'+props.siteKey+'" data-slot="'+x.code+'"'+topic.value+'></div>')].join('\n'):
 '<script async src="'+base.value+'/ads/adpulse.js" data-site="'+props.siteKey+'" data-slot="'+unit.value.code+'"'+
 topic.value+(unit.value.layout==='VERTICAL'?' data-layout="vertical"':'')+(preview.value?'':' data-endpoint="/adpulse"')+'><'+'/script>')
function success(op:string,code=unit.value.code){
 return !!data.value?.steps.some((r:Row)=>r.slot===code&&r.operation===op&&r.channel===(web.value?'web':preview.value?'embed':'live'))
}
const received=computed(()=>picked.value.filter(x=>success('DISPLAY',x.code)).length)
const checks=computed(()=>web.value?[
 ['已审核',!!info.value.webReady],['展示 '+received.value+'/'+picked.value.length,active.value&&received.value===picked.value.length],
 ['可见曝光',picked.value.some(x=>success('VIEWABLE',x.code))]
]:preview.value?[
 ['广告位启用',active.value],['页面展示',success('DISPLAY')],['测试点击',success('CLICK')]
]:[
 ['凭证已生成',!!info.value.issuedAt],['接口联通',active.value&&!!unit.value.liveAt],['正式展示',success('DISPLAY')]
])
const next=computed(()=>{
 if(!info.value.active)return '站点已冻结，请联系管理员恢复。'
 if(!+info.value.serving||!['DUAL','V3_ONLY'].includes(info.value.channel))return '请联系管理员确认广告位服务及统一接口已开启。'
 if(web.value){
  if(!info.value.webReady)return '此站点还未核验网页来源，请先完成站点审核。'
  if(!enabled.value.length)return '请先启用一个广告位。'
  if(!picked.value.length)return '选择要展示的广告位，再复制完整代码。'
  if(received.value)return '已收到网页展示。按有效点击或可见曝光分成，异常流量暂缓结算。'
  return '每页只放一次第一行。把各个 div 分别放在广告应出现的位置，发布后回来刷新进度。'
 }
 if(!unit.value.enabled)return '请先在广告位列表中启用广告位。'
 if(preview.value){
  if(!success('DISPLAY'))return '把下方代码粘贴在广告应出现的位置。打开已登记的网站，看到样例后回来刷新。'
  if(!success('CLICK'))return '已收到展示。请在样例中点“测试点击”，再刷新进度。'
  return '网页预览通过。可以切换到极简投放，替换预览代码。'
 }
 if(!info.value.issuedAt)return '先由站点负责人生成凭证。仅在后端保存，网页不需要密钥。'
 if(!unit.value.liveAt)return '在站点服务器运行接入器。连接检查通过后，替换原来的预览代码。'
 return success('DISPLAY')?'已收到正式展示。查看开发者中心了解可见曝光、收入和异常回执。':'连接检查已通过。请打开正式页面，没有匹配广告时广告位会自动收起。'
})
let seq=0
async function refresh(){
 const id=++seq,first=!data.value
 busy.value=true;issue.value=''
 try{
  const res=await props.api('console/connect-status?site='+encodeURIComponent(props.siteKey))
  if(id!==seq)return
  data.value=res;selected.value=unit.value.code||''
  if(first)chosen.value=unit.value.enabled?[unit.value.code]:[]
  else chosen.value=picked.value.map(x=>x.code)
 }catch(e:any){if(id===seq)issue.value=e.message}
 finally{if(id===seq)busy.value=false}
}
watch(()=>props.siteKey,()=>{data.value=undefined;selected.value=props.initialSlot||'';chosen.value=[];mode.value='web';refresh()})
watch(snippet,()=>copied.value=false)
onMounted(refresh)
async function copy(){
 try{await navigator.clipboard.writeText(snippet.value);copied.value=true;emit('notify','已复制网页代码')}
 catch{emit('notify','请选中代码后手动复制',true)}
}
function config(){
 saveText('adpulse.env',[
  '# 本文件不含密钥。密钥只填在网站服务器，严禁上传到网页目录。',
  'ECO_API='+base.value+'/ads/api','ECO_SITE='+props.siteKey,'ECO_SLOT='+unit.value.code,
  'ECO_ORIGIN='+info.value.origin,'ECO_ENV=sandbox','ECO_KEY=',
  '# 沙箱验证通过后改成 ECO_ENV=live 并替换为正式密钥，重启接入器。',''
 ].join('\r\n'))
}
</script>
<template>
<section class="partner-install" aria-label="发布商广告接入">
 <div class="line"><div><b>{{siteName}} · {{siteKey}}</b><p>{{info.origin}}</p></div>
 <button type="button" class="link" @click="refresh" :disabled="busy"><RefreshCw/>刷新进度</button></div>
 <div v-if="issue" role="alert" class="tip">{{issue}}，请点击刷新重试。</div>
 <p v-if="!data&&busy">正在检查站点和广告位…</p>
 <template v-if="data">
  <div class="tabs">
   <button type="button" @click="mode='web'" :aria-pressed="web">极简投放</button>
   <button v-if="info.externalSite" type="button" @click="mode='preview'" :aria-pressed="preview">网页预览</button>
   <button v-if="info.externalSite" type="button" @click="mode='live'" :aria-pressed="mode==='live'">深度接入</button>
  </div>
  <div v-if="web" class="placements">
   <p v-if="info.origin===base" class="tip">当前为同源演示。实际网页投放需为发布商配置独立 HTTPS 来源，内置服务端仍可使用。</p>
   <p v-if="!info.externalSite">内置站点已接入。下方代码适用于本站新页面，请勿在已有广告位重复插入。</p>
   <p><strong>{{info.recommend?'已支持合作推荐':'普通投放'}}</strong> · {{info.recommend?'访客可在广告卡片中确认商城商品，无需关联账号。拒绝或撤回后按页面内容投放。':'需独立 HTTPS 地址和管理员核准合作广告。开通后，现有 SDK 无需改动。'}}</p>
   <div class="line"><strong>广告位 · 已选 {{picked.length}} 个</strong>
    <button type="button" class="link" v-if="enabled.length>1" @click="chosen=chosen.length===enabled.length?[]:enabled.map(x=>x.code)">{{chosen.length===enabled.length?'取消全选':'全选已启用'}}</button>
   </div>
   <div class="options">
    <label v-for="x in slots" :key="x.code" :class="{picked:chosen.includes(x.code),disabled:!x.enabled}">
      <input type="checkbox" v-model="chosen" :disabled="!x.enabled" :value="x.code" :aria-label="'选择 '+x.code"/>
      <span><b>{{x.label}}</b><small>{{x.code}}</small></span>
      <small :class="{good:x.enabled&&success('DISPLAY',x.code)}">{{!x.enabled?'已暂停':success('DISPLAY',x.code)?'已展示':x.layout==='VERTICAL'?'竖版':'图文'}}</small>
    </label>
   </div>
   <button type="button" class="link" @click="emit('visit',siteKey,'广告位')">管理广告位<ArrowRight/></button>
  </div>
  <div class="pickers" :class="{compact:web}">
   <label v-if="!web">广告位<select v-model="selected" aria-label="选择接入广告位"><option v-for="r in slots" :key="r.code" :value="r.code">{{r.label}} · {{r.code}}{{r.enabled?'':'（已暂停）'}}</option></select></label>
   <label>页面分类<select v-model="category"><option value="">不指定分类</option><option v-for="(name,code) in categories" :value="code" :key="code">{{name}}</option></select></label>
  </div>
  <div class="tips" aria-live="polite">
   <div class="checks"><span v-for="([name,done],i) in checks" :key="String(name)" :class="{done}"><i><Check v-if="done" :size="13"/><template v-else>{{i+1}}</template></i>{{name}}</span></div>
   <p>{{next}}</p><small>展示与点击统计最近 24 小时 · {{preview?'仅沙箱，不计费':web?'网页正式投放，模拟结算':'后端正式投放，模拟结算'}}</small>
  </div>
  <template v-if="active">
   <div v-if="mode==='live'" class="live">
    <div class="line"><b>1　准备网站后端</b><a href="/ads/connect/publisher.zip" class="link" download><Download/>发布商工具包</a></div>
    <p>下载本站配置，放到网站服务器的非公开目录。按包内说明先使用沙箱密钥完成检查，再切换至正式密钥。</p>
    <div class="buttons">
     <button class="btn" type="button" @click="config"><Download/>下载配置（无密钥）</button>
     <button v-if="data.canManage&&!info.issuedAt" type="button" class="primary" @click="emit('open','轮换凭证',{...info,kind:'PUBLISHER',first:true})"><KeyRound/>生成凭证</button>
    </div>
    <details><summary>查看启动命令</summary><pre>node --env-file=adpulse.env adpulse-connect.mjs --serve</pre>
    <p>需要 Node.js 22 或更新版本。请将本站 /adpulse 转发给 127.0.0.1:8787/adpulse，保留 Origin 请求头。用其他后端也可以按协议接入。</p></details>
    <b>2　替换预览代码</b>
   </div>
   <div class="code">
    <div v-if="web" class="line code-title">
     <div><span><Code2 :size="16"/>无需后端或密钥</span><small>1 个 SDK + {{picked.length}} 个广告位</small></div>
     <button type="button" class="primary" @click="copy"><Check v-if="copied"/><Copy v-else/>{{copied?'已复制':'复制投放代码'}}</button>
    </div>
    <pre tabindex="0">{{snippet}}</pre>
    <button v-if="!web" type="button" class="primary wide" @click="copy"><Check v-if="copied"/><Copy v-else/>{{copied?'已复制':preview?'复制预览代码':'复制深度接入代码'}}</button>
   </div>
   <details v-if="web"><summary>发布后没有广告，如何检查？</summary>
    <p>请在已登记的 {{info.origin}} 打开页面，检查浏览器是否信任 {{base}} 的 HTTPS 证书。如网站设置了 CSP，请在 script-src、connect-src 和 frame-src 中允许该平台来源。</p>
    <p>访客可在商城一次选择合作站点。同一 HTTPS 主机跨端口自动推荐时，还需在 connect-src 中允许商城来源。不同主机遇到第三方 Cookie 限制且无其他授权凭据时，默认展示普通广告，可自愿通过商城窗口确认单件商品。</p>
   </details>
   <p v-else>仅使用页面分类，不传用户资料。{{preview?'必须从登记的网站打开，直接双击本地网页无法验证网站归属。':'正式代码只请求你网站自己的 /adpulse。切换前请先启用后端。'}}</p>
   <button v-if="preview&&success('DISPLAY')" class="btn" type="button" @click="mode='web'">切换到极简投放<ArrowRight/></button>
  </template>
  <button v-else-if="!unit.enabled" type="button" class="btn" @click="emit('visit',siteKey,'广告位')">管理广告位</button>
  <TraceLookup :site="siteKey" :slot="web?(picked.length===1?picked[0].code:''):unit.code" :api="api"/>
 </template>
 <div class="line"><a href="/ads/connect/#publisher" class="link" target="_blank" rel="noopener">接入指南<ArrowUpRight/></a>
 <button type="button" class="link" @click="emit('visit',siteKey,'开发者中心')">开发者中心<ArrowRight/></button></div>
</section>
</template>
<style scoped>
.partner-install,.live,.code,.tips{display:grid;gap:14px;min-width:0;font-size:14px;line-height:1.6;overflow-wrap:anywhere}
.partner-install>*,.live>*,.code>*,.tips>*{min-width:0}
.line,.buttons,.checks,.checks span,.link{display:flex;align-items:center;flex-wrap:wrap;gap:9px}
.line,.checks{justify-content:space-between}.link{text-decoration:none}.line b{font-size:15px}.partner-install p{margin:0;line-height:1.65}
.tabs,.pickers{display:grid;gap:10px;grid-template-columns:repeat(2,minmax(0,1fr))}
.placements,.options{display:grid;gap:8px;min-width:0}.placements>.link{justify-self:start;font-size:12px}
.options{grid-template-columns:repeat(auto-fit,minmax(min(232px,100%),1fr));max-height:175px;overflow:auto;padding:1px}
.options label{margin:0;display:flex;gap:10px;align-items:center;padding:10px;border:1px solid #dce4f0;border-radius:10px;min-width:0;cursor:pointer}
.options label.picked{border-color:#7aa5fc;background:#f1f6ff}.options label.disabled{opacity:.65;cursor:default}
.options label input{width:16px;height:16px;accent-color:#2457eb;flex-shrink:0}
.options label span{display:grid;min-width:0;flex:1}.options label small{color:#596d8b;font-size:11px}
.options label .good{color:#007c59}.code-title span{display:flex;align-items:center;gap:7px;font-weight:600}
.code-title small{color:#63748b}.pickers.compact{grid-template-columns:1fr}.partner-install .pickers.compact label{display:flex;align-items:center;gap:12px;white-space:nowrap}
.partner-install .pickers.compact label select{flex:1;margin:0}.partner-install .code-title button{margin:0;gap:6px;font-size:13px;min-height:38px}.code-title{gap:6px}.partner-install .checks{margin:0;padding:0}.code pre{max-height:210px;overflow:auto}.tabs{grid-template-columns:repeat(3,minmax(0,1fr));padding:4px;background:#f0f4f9;border-radius:12px}.tabs button{border-radius:9px;font-size:13px;padding:10px 2px;background:none;justify-content:center;color:#42536d;border:none}
.tabs button[aria-pressed=true]{color:#1d4ecb;background:white;box-shadow:0 2px 6px #16365a18;font-weight:650}
.partner-install .pickers label{margin:0;min-width:0;display:grid;gap:6px;font-size:13px}.pickers select{min-width:0;width:100%;font-size:13px}
.tips,.tip{padding:14px 16px;background:#f2f7ff;border:1px solid #dce8fb;border-radius:14px;gap:6px}
.tips p,.tip{color:#18376a}.tips small,.checks span,p{color:#52657d;margin:0;font-size:13px;line-height:1.7}.tips small{font-size:12px}
.checks span{gap:5px;font-weight:650}.checks i{font-style:normal;width:22px;height:22px;font-size:12px;background:#e2eafa;display:grid;place-items:center;border-radius:50%}.checks .done{color:#08715b}.done i{background:#daf4ec}
pre{background:#11243c;color:#e4f0ff;padding:14px;border-radius:12px;white-space:pre-wrap;overflow-wrap:anywhere;font:12px/1.75 var(--mono);margin:0;user-select:all;min-width:0}
summary{cursor:pointer;font-size:13px;color:#244dc0}details pre{margin:8px 0}
@media(max-width:520px){.partner-install{gap:11px}.code-title span{font-size:12px}.partner-install .options label{padding:7px 9px}.partner-install .code-title button{padding:7px 11px}.pickers{grid-template-columns:minmax(0,1fr)}.checks{gap:8px;justify-content:start}.checks span{font-size:12px}.tips{padding:12px}.checks i{width:18px;height:18px}}
</style>
