<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { CATEGORY_LABELS } from '../api/client'
import { session } from '../stores/session'
import { authorizePartners, recommendationOptions, revokeRecommendation, type RecommendationOptions } from '../stores/recommendation'
import Icon from './Icon.vue'

defineEmits<{close:[]}>()

const supportsSingle = location.protocol==='https:'
const options = shallowRef<RecommendationOptions>()
const selected = ref<string[]>([])
const progress = ref('')
const notice = ref('')
const warning = ref('')
const visible = ref(false)
const registered = computed(()=>options.value?.automatic ?? [])
const active = computed(()=>registered.value.filter(row=>row.valid!==false))
const single = computed(()=>options.value?.active ?? [])
const grants = computed(()=>registered.value.length + single.value.length)
const available = computed(()=>options.value?.targets.filter(row=>!active.value.some(a=>a.site===row.site)) ?? [])
const selectedAll = computed(()=>!!available.value.length && available.value.length===selected.value.length)
const status = computed(()=>!options.value ? (progress.value?'查询中':'待确认') :
  active.value.length ? '已授权 '+active.value.length+' 站' : registered.value.length ? '已暂停' : '未开启')
const maxSelection = 20
const more = ref<HTMLDetailsElement>()

function chooseAll(event:Event) {
  selected.value=(event.target as HTMLInputElement).checked ? available.value.map(x=>x.site) : []
}
function selectedPartner(site:string) {
  return options.value?.targets.find(row=>row.site===site)
}
function isSingle(site:string) {
  return single.value.some(row=>row.site===site)
}
function formatTime(value:string) {
  return value?.slice(0,16).replace('T',' ')
}

async function update(action:'query'|'grant'|'revoke'='query',site?:string) {
  if (progress.value) return
  warning.value=''
  notice.value=''
  progress.value=action==='grant'?'正在保存授权…':action==='revoke'?'正在撤回…':'正在核对授权…'
  if (action==='query') options.value=undefined
  try {
    if (action==='grant' && options.value) {
      const {failed,external}=await authorizePartners(options.value,selected.value)
      notice.value='已保存。之后浏览在售商品，推荐会自动更新。'
      if (failed) warning.value='部分独立网站连接失败，可能只能展示普通广告。'
      else if (external) notice.value+='独立网站能否识别本次授权取决于浏览器设置。'
    } else if (action==='revoke') {
      const result=await revokeRecommendation(site)
      if (result.pending) warning.value='商城已停止发送。正在重试删除，平台确认前其他网站仍可能使用旧授权。'
      else notice.value=site?'已撤回该网站的商品推荐。':'已撤回所有自动和单件商品推荐。'
    }
  } catch {
    warning.value=action==='grant'?'未能确认授权结果，请检查商品和站点后再试。':'未能确认撤回结果，请重新查询。'
  }
  try {
    const current=await recommendationOptions()
    options.value=current
    if (action==='grant' && selected.value.some(s=>!current.automatic.some(row=>row.site===s && row.valid!==false))) {
      notice.value=''
      warning.value='部分网站未生效，请核对下方名单。'
    }
  } catch {
    options.value=undefined
    if (!warning.value) warning.value='暂时无法查询授权，请稍后刷新。'
  } finally {
    progress.value=''
    selected.value=[]
  }
}
function grant(event:MouseEvent) {
  if (event.isTrusted && selected.value.length && selected.value.length<=maxSelection) void update('grant')
}
function open() {
  visible.value=true
  if (more.value) more.value.open=false
  void update()
}
function close() {
  visible.value=false
  if (!progress.value) {
    selected.value=[]
    options.value=undefined
  }
}
watch(()=>session.me.id,()=>{if(visible.value) void update()})
onMounted(()=>{
  window.addEventListener('privacy-opened',open)
  window.addEventListener('privacy-closed',close)
})
onBeforeUnmount(()=>{
  window.removeEventListener('privacy-opened',open)
  window.removeEventListener('privacy-closed',close)
})
</script>

<template>
  <section id="autoPanel" aria-labelledby="autoTitle" :aria-busy="!!progress">
    <div class="summary">
      <h3 id="autoTitle"><Icon name="shield" :size="18" /> 一次授权，自动推荐</h3>
      <span id="autoStatus" role="status" :class="{on:active.length}">{{ status }}</span>
    </div>
    <p class="intro">聚量智投可根据{{ options?.item && available.length ? '下方商品及' : '' }}之后浏览的在售商品编号、分类和浏览时间，在所选网站推荐同款或同类广告。网站不会收到商城账号和浏览记录。</p>
    <p class="scope">仅限此浏览器，最长 14 天。登录或退出商城即撤回。新网站需另选。</p>

    <p v-if="notice" role="status" class="note">{{ notice }}</p>
    <p v-if="warning" role="alert" class="warning">{{ warning }}</p>
    <p v-if="progress" role="status" class="busy">{{ progress }}</p>

    <template v-if="options">
      <div id="autoActive" v-if="registered.length">
        <h4>已授权的网站</h4>
        <article v-for="row in registered" :key="row.site">
          <span>
            <strong>{{ row.name || row.site }}</strong>
            <small v-if="row.valid===false" class="paused">地址已变更或网站已停用，原授权已暂停。可在下方重新选择可用网站。</small>
            <template v-else>
              <small>{{selectedPartner(row.site)?.origin}}</small>
              <small>{{row.title || (row.productId ? '商品 #'+row.productId : '下次浏览后开始推荐')}} · 至 {{formatTime(row.expires)}}</small>
            </template>
            <small v-if="isSingle(row.site)">撤回时也会取消本站的单件商品授权</small>
          </span>
          <button type="button" class="revoke" :data-revoke="row.site" :disabled="!!progress" @click="update('revoke',row.site)">撤回推荐</button>
        </article>
      </div>

      <template v-if="available.length">
        <p v-if="options.item" class="recent">
          <span>最近 30 分钟看过</span><b>{{ CATEGORY_LABELS[options.item.category] }}</b>
          <strong>{{ options.item.title }}</strong>
        </p>
        <p v-else class="recent">授权后，从下一件浏览的在售商品开始更新。</p>
        <div class="selection">
          <h4>{{ active.length ? '添加网站' : '选择合作网站' }}<span>已选 {{selected.length}} / {{available.length}}</span></h4>
          <label v-if="available.length<=maxSelection" class="choose-all">
            <input id="autoAll" type="checkbox" :disabled="!!progress" :checked="selectedAll"
                   :indeterminate="selected.length>0 && !selectedAll" @change="chooseAll"> 全选
          </label>
        </div>
        <p v-if="available.length>maxSelection">每次最多选择 {{maxSelection}} 个网站。</p>
        <div id="autoTargets" role="group" aria-label="选择允许使用推荐的网站">
          <label v-for="row in available" :key="row.site" :class="{picked:selected.includes(row.site)}">
            <input type="checkbox" :value="row.site" v-model="selected"
                   :disabled="!!progress || (selected.length>=maxSelection && !selected.includes(row.site))">
            <span class="partner"><strong>{{row.name || row.site}}</strong><small>{{row.origin}}</small><small v-if="isSingle(row.site)">授权后将替代原单件推荐</small></span>
            <span class="mode" :class="{direct:row.sameSite}">{{row.sameSite?'同站自动':'独立网站'}}</span>
          </label>
        </div>
      </template>
      <p v-else-if="!active.length" class="recent">暂时没有可选的合作网站，仍可正常购物。</p>

      <p v-if="options.targets.length" class="hint">同站自动推荐无需第三方 Cookie。独立网站若无法识别授权，会按页面内容等展示普通广告。</p>
    </template>

    <div class="actions">
      <button type="button" @click="$emit('close')">{{ active.length ? '完成' : '暂不开启' }}</button>
      <button v-if="available.length" id="autoConsent" type="button" class="accept"
              :disabled="!!progress || !selected.length" @click="grant">
        同意并授权{{ selected.length ? ' '+selected.length+' 站' : '' }}
      </button>
      <button v-else-if="!options" id="autoRetry" type="button" :disabled="!!progress" @click="update()">重新查询</button>
    </div>
    <div v-if="options" class="manage">
      <button id="autoRefresh" type="button" :disabled="!!progress" @click="update()"><Icon name="refresh" :size="13"/> 刷新状态</button>
      <button v-if="grants" id="autoReset" type="button" :disabled="!!progress" @click="update('revoke')">
        撤回全部{{single.length?'自动和单件':'自动'}}推荐
      </button>
    </div>
  </section>

  <details v-if="supportsSingle" ref="more" id="autoMore">
    <summary>更多选项 · 单件商品{{single.length?'（已授权 '+single.length+' 站）':''}}</summary>
    <p>只推荐最近浏览的一件商品，最长 24 小时。需要时可在这里管理单件授权。</p>
    <a href="/mall/recommend.html" target="_blank" rel="noopener noreferrer">合作网站商品推荐 <Icon name="external" :size="13"/></a>
  </details>
</template>

<style scoped>
#autoPanel {
  --green:#175c46;
  margin-top:16px; padding:16px; border:1px solid #d4e5dc; border-radius:17px;
  color:#182823; background:linear-gradient(156deg,#f0f8f3 0%,#f8fbf9 60%); font:14px/1.55 var(--font);
  overflow-wrap:anywhere;
}
h3,h4,strong { font-weight:700 }
h3,h4,.summary,.selection,.choose-all,.actions,.manage,button,article,#autoTargets label,a {
  display:flex; align-items:center; gap:8px;
}
.summary,.selection,.manage,article { justify-content:space-between; flex-wrap:wrap }
h3 { font-size:16px; line-height:1.45; color:var(--green) }
h4 { font-size:14px }
h4 span { color:#596862; font-weight:400; font-size:12px }
#autoStatus { font-size:12px; font-weight:600; padding:2px 9px; border-radius:20px; color:#58645e; background:#e6eee9 }
#autoStatus.on { color:var(--green); background:#daefe3 }
p,small { font-size:13px; color:#485b53 }
.intro { margin-top:9px }
.scope { margin-top:6px; font-size:12px }
.note,.warning,.busy,.recent { margin-top:11px; padding:10px; border-radius:10px }
.note { color:#144a39; background:#dcf0e4 }
.warning { color:#874205; background:#fff1da }
.paused { color:#874205 }
.busy { color:#4e6359; padding:0 }
.recent { background:#ffffffdb; border:1px solid #e2ebe5; font-size:12px }
.recent b { margin-left:8px; color:var(--green) }
.recent strong { display:block; color:#223b2c; margin-top:3px; font-size:13px }
.selection { margin:7px 0 2px }
label { cursor:pointer }
.choose-all { min-height:36px; font-size:13px }
input { width:17px; height:17px; flex:none; accent-color:var(--green); cursor:pointer }
#autoTargets { display:grid; gap:7px; max-height:205px; overflow-y:auto; padding:2px }
#autoTargets label,article {
  background:white; border-radius:11px; border:1px solid #dce6e0; padding:10px; gap:10px;
  line-height:1.4; font-size:13px;
}
#autoTargets label { display:grid; grid-template-columns:auto minmax(0,1fr) auto; gap:3px 8px }
#autoTargets input { grid-row:1 / 3 }
#autoTargets label:hover { border-color:#87b7a3 }
#autoTargets label.picked { border-color:var(--green); background:#f4fcf7 }
.partner,article>span { min-width:0; flex:1 }
.partner { display:contents }
.partner small { grid-column:2 / -1; margin-top:0 }
small { display:block; margin-top:2px; font-size:12px; color:#57655f; overflow-wrap:anywhere }
.mode { font-size:11px; color:#615c50; background:#f3f2ee; border-radius:6px; padding:2px 6px; grid-column:3; grid-row:1 }
.direct { color:var(--green); background:#e5f4eb }
.hint { margin-top:10px; font-size:12px }
#autoActive { display:grid; gap:7px; margin-top:12px }
button {
  min-height:41px; padding:8px 14px; color:inherit; font:600 14px/1.45 var(--font); cursor:pointer;
  border:1px solid #cedcd4; border-radius:10px; background:#fff; justify-content:center;
}
button:disabled { opacity:.55; cursor:not-allowed }
button:not(:disabled):hover { filter:brightness(.94) }
button:focus-visible,input:focus-visible,a:focus-visible,summary:focus-visible { outline:2px solid #185d47; outline-offset:2px }
.actions { margin-top:13px; flex-wrap:wrap }
.actions button { flex:1; white-space:nowrap }
.actions .accept { background:var(--green); color:white; border-color:var(--green); flex:1.6 }
.manage { margin:6px 0 -6px }
.manage button { background:transparent; border:none; padding:4px 0; min-height:32px; font-size:12px; color:var(--green) }
.manage button:hover { text-decoration:underline }
#autoReset,.revoke { color:#933a33 }
.revoke { font-size:12px; min-height:34px; padding:5px 9px; border-color:#ecd8d6 }
#autoMore { padding:12px 1px 0; font-size:13px; color:#42574e }
#autoMore summary { cursor:pointer; font-weight:600; min-height:28px }
#autoMore p { margin:4px 0 8px }
#autoMore a { display:inline-flex; color:#14503b; font-weight:600; gap:4px; min-height:32px }
@media(max-width:500px){
  #autoPanel { padding:12px; margin-top:12px }
  #autoTargets label,article { padding:9px; gap:3px 8px }
  .actions button { padding-inline:8px; font-size:13px }
  .manage button { min-height:38px }
}
@media(max-width:380px){
  .selection h4 span { display:none }
  h3 { font-size:15px }
  #autoStatus { padding:2px 6px }
  .mode { font-size:11px }
}
</style>
