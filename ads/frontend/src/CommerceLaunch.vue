<script setup lang="ts">
import {computed,ref} from 'vue'
import {saveText} from './joinHelpers'
import ProductIntake from './ProductIntake.vue'
import TraceLookup from './TraceLookup.vue'
import {ArrowRight,Check,ClipboardCopy,KeyRound,RefreshCw,Store} from 'lucide-vue-next'
type Row=Record<string,any>
const props=defineProps<{data:Row,compact?:boolean,busy:boolean,api:(path:string,body?:Row)=>Promise<any>}>()
const emit=defineEmits(['open','refresh','issue','plan','guide','notify','plans'])
const setup=computed<Row>(()=>props.data.commerceLaunch)
const step=computed(()=>setup.value.firstIssue?0:!setup.value.checkedAt&&!setup.value.sandboxAt?1:!setup.value.checkedAt?2:!setup.value.items.length?3:!props.data.plans?.length?4:5)
const phases=['领取凭证','沙箱验证','正式联调','同步商品','预览送审','计划状态']
const tab=ref<number|null>(null)
const tip=computed(()=>tab.value??step.value)
const guide=computed(()=>[
 '首次凭证仅展示一次。请由负责人领取，分别保存在商城后端的环境变量中。',
 '先用沙箱凭证确认身份。商城请求不需要广告位，沙箱不会产生账单。',
 '再用正式凭证验证连接。成功后点刷新进度。跨站推荐和转化统计需另行申请。',
 '用后端同步一件在售商品。示例为耳机，请替换为本站真实商品信息。更新时增加 revision。',
 '商品已同步，尚未开始投放。选择商品、上传图片、检查落地页与预算，先用普通广告验证。',
 '在投放计划中查看审核状态和具体意见。通过审核后，检查模拟余额、投放日期与媒体范围。'
][tip.value])
const code=computed(()=>{
 const sandbox=tip.value===1,sku=tip.value===3
 const endpoint=(props.data.siteOrigins?.ads||location.origin)+'/ads/api/v3/'+(sku?'products':'check')
 const payload=sku?{environment:'live',sku:'Audio-101',title:'轻量无线耳机',category:'audio',revision:1,available:true,landing:setup.value.origin+(setup.value.sample||'/products/101')}:{environment:sandbox?'sandbox':'live'}
 return [
  'const response = await fetch('+JSON.stringify(endpoint)+', {',
  '  method: "POST", redirect: "error",',
  '  headers: {',
  '    "Content-Type": "application/json",',
  '    "X-Site": '+JSON.stringify(setup.value.site)+',',
  '    "X-Key": process.env.'+(sandbox?'ECO_SANDBOX_KEY':'ECO_LIVE_KEY'),
  '  },',
  '  body: JSON.stringify('+JSON.stringify(payload,null,2).replaceAll('\n','\n  ')+')',
  '})',
  'console.log(response.status, response.headers.get("X-Trace-Id"))'
 ].join('\n')
})
function saveConfig(){
  saveText('shop.env',[
    '# 仅保存到商城服务器，禁止上传到网页目录。检查通过后切换为 live 并更换密钥。',
    'ECO_API='+(props.data.siteOrigins?.ads||location.origin)+'/ads/api','ECO_SITE='+setup.value.site,'ECO_ENV=sandbox','ECO_KEY=',''
  ].join('\r\n'))
}
async function copy(){
 try{await navigator.clipboard.writeText(code.value);emit('notify','已复制无密钥示例')}
 catch{emit('notify','请选中代码手动复制',true)}
}
</script>
<template>
<div class="shop-guide panel">
 <div class="lead">
  <i><Store/></i>
  <div class="name"><b>{{data.owner.name}}</b><small>{{setup.origin}} · {{setup.site}}</small></div>
  <button v-if="compact" class="btn" @click="emit('guide')">{{setup.items.length?'管理 '+setup.items.length+' 件在售商品':setup.ownerAccess&&setup.manualAccess?'录入第一件商品':phases[step]}}<ArrowRight/></button>
  <button v-else class="btn" :disabled="busy" @click="tab=null;emit('refresh')"><RefreshCw/>刷新进度</button>
 </div>
 <template v-if="!compact">
  <ProductIntake :api="api" :shop="setup" :busy="busy" @refresh="emit('refresh')" @plan="emit('plan',$event)"/>
  <details class="api-guide" :open="!setup.ownerAccess">
   <summary>自动同步商品 <span>开发者选用 · API 接入</span></summary>
   <div class="downloads"><a href="/ads/connect/#commerce" target="_blank" rel="noopener">查看接入指南 ↗</a><a href="/ads/connect/commerce.zip" download>下载电商工具包</a><button class="link" type="button" @click="saveConfig">下载本站配置（无密钥）</button></div>
  <div class="progress">
   <button v-for="(title,i) in phases" :key="title" :aria-pressed="i===tip" :class="{done:i<step}" @click="tab=i">
    <span><Check v-if="i<step"/><template v-else>{{i+1}}</template></span>{{title}}
   </button>
  </div>
  <div class="details">
   <b>{{phases[tip]}} <small v-if="tip===step">· 当前步骤</small></b>
   <p v-if="tip===0&&!setup.firstIssue">原凭证仅首次显示。如已遗失，可由负责人确认轮换，原有凭证将立即失效。</p>
   <p v-else>{{guide}}</p>
   <template v-if="tip===0">
    <button class="primary" :disabled="busy" v-if="setup.ownerAccess&&setup.firstIssue" @click="emit('issue')"><KeyRound/>领取两组凭证</button>
    <button class="btn" :disabled="busy" v-else-if="setup.ownerAccess" @click="emit('open','轮换凭证',{...setup,name:data.owner.name,kind:'ADVERTISER'})"><KeyRound/>轮换凭证</button>
    <small v-else>当前为运营席位。请联系负责人管理服务端凭证。</small>
   </template>
   <template v-if="tip>=1&&tip<=3">
    <div class="code-title"><b>Node.js · 后端调用</b><button class="link" @click="copy"><ClipboardCopy/>复制示例</button></div>
    <pre>{{code}}</pre>
   </template>
   <button v-if="tip===4" :disabled="step<4" class="primary" @click="emit('plan')">用在售商品创建计划<ArrowRight/></button>
   <button class="btn" v-if="tip===5" @click="emit('plans')">查看投放计划<ArrowRight/></button>
  </div>
   <TraceLookup :site="setup.site" :api="api"/>
  </details>
  <div class="rights">
   <span v-for="[k,v] in [['接口联调',setup.checkedAt],['跨站兴趣',setup.interest],['转化回传',setup.conversions]]" :key="k">{{k}}　<b :class="{enabled:v}">{{v?'已开通':'未开通'}}</b></span>
  </div>
  <small>普通广告无需开启跨站兴趣和转化回传。获批后仍需用户按用途授权。</small>
 </template>
</div>
</template>
<style scoped>
.api-guide>summary{cursor:pointer;font-weight:650;font-size:15px;line-height:2}.api-guide>summary span{color:var(--sub);margin-left:8px;font-size:13px;font-weight:400}.downloads{display:flex;gap:16px;flex-wrap:wrap;margin:14px 0;font-size:13px}.downloads a{color:var(--blue);text-decoration:none}.downloads a:hover{text-decoration:underline}
.shop-guide{padding:22px;display:grid;gap:18px;margin-bottom:20px;overflow-wrap:anywhere}.shop-guide>*{min-width:0}
.lead,.progress button,.rights,.code-title{display:flex;align-items:center;gap:12px;flex-wrap:wrap}
.name{flex:1;min-width:130px;display:grid;gap:4px}.lead i,.progress span{display:grid;place-items:center;color:var(--blue);background:var(--blue-soft);border-radius:12px;width:42px;height:42px}
.name b{font-size:17px}.name small,.details small,.shop-guide>small{color:var(--sub)}.progress{display:grid;grid-template-columns:repeat(auto-fit,minmax(120px,1fr));gap:8px}
.progress button{gap:8px;padding:10px;border-radius:10px;background:var(--surface-subtle);border:1px solid transparent;color:var(--ink-2);justify-content:center;min-height:48px}
.progress button:hover,.progress button[aria-pressed=true]{border-color:var(--blue-border);background:var(--blue-soft);color:var(--blue)}
.progress span{width:21px;height:21px;border-radius:50%;background:white;font-weight:bold;font-size:12px}
.progress button[aria-pressed=true] span{background:var(--blue);color:white}.progress .done span{background:var(--emerald-soft);color:var(--emerald)}
.details{padding:18px 0;border-block:1px solid var(--line)}.details p{line-height:1.7;color:var(--ink-2);margin:8px 0 16px}
.code-title{justify-content:space-between;font-size:13px}pre{font:13px/1.7 var(--mono);white-space:pre-wrap;overflow-wrap:anywhere;margin:8px 0 0;background:var(--navy);color:#dbe7ff;padding:18px;border-radius:12px}
.rights{gap:12px 24px;font-size:13px}.rights b{color:var(--sub)}.rights .enabled{color:var(--emerald)}
@media(max-width:560px){.shop-guide{padding:16px;gap:14px}.lead button{width:100%}pre{padding:12px;font-size:12px}.rights{display:grid;grid-template-columns:1fr}.rights span{display:flex;justify-content:space-between}}
</style>
