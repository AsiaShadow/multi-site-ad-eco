<script setup lang="ts">
import {computed, nextTick, onBeforeUnmount, ref, shallowRef, watch} from 'vue'
import {ArrowRight, Check, ChevronLeft, ChevronRight, Eye, Heart, LockKeyhole, MonitorPlay, Newspaper, Presentation, RotateCcw, ShieldCheck, ShoppingBag, ShoppingCart, Trash2} from 'lucide-vue-next'
import FilterSearch from './FilterSearch.vue'

type Row=Record<string,any>
const props=defineProps<{
  lab:boolean, initial:number, api:(path:string,body?:Row)=>Promise<any>, version:Row, categories:Row, sites:Row
}>()
const emit=defineEmits<{open:[destination:string,id:number],notify:[message:string,bad?:boolean]}>()
const samples=['同款重访','类目推荐','加购未买','已购排除','拒绝授权','同站自动','撤回授权','异常流量','授权到期']
const scenes:Row={PRODUCT:samples[0],CATEGORY:samples[1],CART:samples[2],PURCHASE:samples[3],DENIED:samples[4],SAME_SITE:samples[5],REVOKED:samples[6],RISK:samples[7],EXPIRED:samples[8]}
const states:Row={ACTIVE:'已授权',NEW:'未授权',REVOKED:'已撤回',EXPIRED:'已过期'}
const actions:Row={VIEW:'浏览',FAVORITE:'收藏',CART:'加购',PURCHASE:'购买'}
const channels:Row={AUTO:'商城一次授权',CHOICE:'单件商品授权',ACCOUNT:'账号授权',BROWSER:'浏览器授权'}
const reasons:Row={LINKED_PRODUCT:'同款商品',LINKED_CATEGORY:'相同类目',CONTEXT:'页面语境',NO_FILL:'不展示广告'}
const receipts:Row={GRANT:'已模拟商城授权，可添加新的行为',REVOKE:'已撤回模拟授权并清空兴趣',CLEAR:'已清空此样本，重新授权即可演示',RESET:'已恢复样本初始状态',RESET_ALL:'已恢复全部预置样本',CLEAR_ALL:'已清空演示数据，可随时恢复预置样本'}
const modes:Row={SAME_SITE:'同站跨端口 · 禁用第三方 Cookie',COOKIE:'独立站点 · 已有可用 Cookie',BLOCKED:'独立站点 · 禁用第三方 Cookie'}
const mode=ref<'live'|'demo'>('demo')
const live=computed(()=>mode.value==='live')
const keyword=ref(''), category=ref(''),state=ref(''),scenario=ref(''),channel=ref('')
const data=shallowRef<Row>({}), detail=computed<Row|undefined>(()=>data.value.detail)
const items=computed<Row[]>(()=>data.value.products||[])
const match=computed<Row>(()=>detail.value?.match||{})
const route=ref('SAME_SITE'),target=ref(''), product=ref(2)
const busy=ref(false), saving=ref(false), error=ref('')
const side=ref<HTMLElement>()
const page=computed(()=>data.value.page||1),pages=computed(()=>data.value.pages||1)
const summary=computed<Row>(()=>data.value.summary||{})
const stats=computed(()=>live.value?
  [['有效兴趣分组',summary.value.profiles],['可用信号',summary.value.events],['自动推荐授权有浏览',summary.value.active]]:
  [['示例受众',summary.value.profiles],['有效授权',summary.value.active],['有效类目档案',summary.value.categories],['模拟行为',summary.value.events]])
const rank=computed<Row[]>(()=>live.value?(detail.value?[detail.value]:[]):detail.value?.scores||[])
const peak=computed(()=>Math.max(.01,...rank.value.map(r=>r.score)))
const height=computed(()=>Math.max(1,...(detail.value?.trend||[])))
const fmt=(n:number)=>n==null?'—':Number(n).toLocaleString('zh-CN')
const score=(n:number)=>Number(n||0).toFixed(2)
const number=(id:number)=>'D-'+String(id).padStart(4,'0')
const time=(s:string)=>s?.slice(0,16)||'—'
const item=(id:number)=>items.value.find(x=>x.id===id)
const image=(id:number)=>(props.version.assetsBase||'')+(item(id)?.image||'')
const active=computed(()=>detail.value?.state==='ACTIVE')
const bars=['6 天前','5 天前','4 天前','3 天前','2 天前','1 天前','近 24h']
const labPresets: [string,any][]=[['VIEW',Eye],['FAVORITE',Heart],['CART',ShoppingCart],['PURCHASE',ShoppingBag]]

let generation=0
let pending:number|undefined
async function load(id:number|string|undefined=undefined,action='list',next=page.value){
 if(saving.value)return
 window.clearTimeout(pending)
 const request=++generation
 busy.value=true
 saving.value=action!=='list'
 error.value=''
 try{
  const result=await props.api('console/interests',{
    action,mode:mode.value,page:next,id,category:category.value,keyword:keyword.value.trim(),state:state.value,
    channel:channel.value,scenario:scenario.value,route:route.value,target:target.value,
    ...(saving.value?{revision:detail.value?.revision,productId:product.value,confirm:action.endsWith('_ALL')}:{}),
  })
  if(request!==generation)return
  if(result.detail&&!live.value&&(result.detail.id!==detail.value?.id||action==='RESET'||action==='RESET_ALL')){
    product.value=result.detail.recent||2
  }
  data.value=result
  if(saving.value)emit('notify',receipts[action]||('已模拟'+actions[action]+' · '+item(product.value)?.title))
 }catch(e:any){
  if(request===generation)error.value=e.message||'暂时无法加载兴趣档案'
 }finally{
  if(request===generation){busy.value=false;saving.value=false}
 }
}
function resetFilters(){
 category.value='';state.value='';scenario.value='';channel.value='';keyword.value=''
}
function switchTo(value:'demo'|'live'){
 if(mode.value===value||saving.value)return
 resetFilters()
 mode.value=value
 data.value={}
 target.value=''
 load(undefined,'list',1)
}
function filter(){
 if(saving.value)return
 window.clearTimeout(pending)
 generation++
 busy.value=true
 pending=window.setTimeout(()=>load(undefined,'list',1),240)
}
async function inspect(id:string|number){
 if(busy.value)return
 await load(id)
 await nextTick()
 if(window.matchMedia('(max-width: 1150px)').matches)side.value?.scrollIntoView({block:'start'})
}
function act(action:string){
 if(busy.value||live.value)return
 const warning:Row={
  CLEAR_ALL:'清空所有人的模拟操作并隐藏预置数据？可以恢复初始样本，交互新增的记录将无法恢复。',
  RESET_ALL:'恢复全部初始档案？所有演示操作将清除，实际授权和账本不受影响。'
 }
 if(warning[action]&&!window.confirm(warning[action]))return
 if(action.endsWith('_ALL')){resetFilters();target.value='';route.value='SAME_SITE'}
 load(action.endsWith('_ALL')?undefined:detail.value?.id,action,1)
}
function preset(id:number){
 target.value=''
 route.value='SAME_SITE'
 load(id)
}
function visit(){
 emit('open',props.lab?'兴趣档案':'演示中心',live.value?1:(detail.value?.id||1))
}
watch(()=>props.version,()=>{if(!saving.value)load(detail.value?.id)})
onBeforeUnmount(()=>{generation++;window.clearTimeout(pending)})
load(props.initial||(props.lab?1:undefined))
</script>

<template>
<section class="ic" :data-testid="lab?'demo-center':'interest-center'" :aria-busy="busy">
 <div class="ic-heading">
  <div v-if="!lab" class="ic-toggle" aria-label="档案来源">
   <button data-testid="profile-demo" :aria-pressed="!live" :disabled="saving" @click="switchTo('demo')">演示档案</button>
   <button data-testid="profile-live" :aria-pressed="live" :disabled="saving" @click="switchTo('live')">实际授权</button>
  </div>
  <div class="ic-note"><ShieldCheck/>{{live?'只读汇总有效授权下的信号，不显示个人标识。':'独立模拟数据，不创建实际授权、广告请求或账单。'}}</div>
  <button class="btn" :disabled="saving" @click="visit"><Presentation v-if="!lab"/>{{lab?'查看兴趣档案':'进入演示中心'}}<ArrowRight/></button>
 </div>
 <div v-if="error" class="ic-alert" role="alert">{{error}} <button class="link" @click="load(detail?.id)">重新加载</button></div>
 <div v-if="!lab" class="panel ic-stats">
  <div v-for="metric in stats" :key="metric[0]"><small>{{metric[0]}}</small><strong>{{fmt(metric[1])}}</strong></div>
 </div>
 <div v-if="lab" class="ic-scenarios panel">
  <div class="ic-line"><h3>选择演示情景</h3><small>可随时恢复当前样本，重新演示</small></div>
  <div class="ic-presets">
   <button v-for="(s,i) in samples" :key="s" :disabled="busy||!summary.profiles" :aria-pressed="detail?.id===i+1" :data-testid="'demo-preset-'+(i+1)" @click="preset(i+1)"><b>{{String(i+1).padStart(2,'0')}}</b>{{s}}</button>
  </div>
 </div>
 <div class="ic-body" :class="{'ic-lab':lab}">
  <div v-if="!lab" class="panel ic-index">
   <div class="ic-filters">
    <FilterSearch v-model="keyword" :placeholder="live?'来源或发布商':'档案编号、标签或站点代码'" @update:model-value="filter"/>
    <select v-model="category" aria-label="兴趣类目" @change="filter"><option value="">全部类目</option><option v-for="(v,k) in categories" :key="k" :value="k">{{v}}</option></select>
    <select v-if="!live" v-model="state" aria-label="授权状态" @change="filter"><option value="">全部状态</option><option v-for="(v,k) in states" :key="k" :value="k">{{v}}</option></select>
    <select v-if="!live" v-model="scenario" aria-label="演示情景" @change="filter"><option value="">全部情景</option><option v-for="(v,k) in scenes" :key="k" :value="k">{{v}}</option></select>
    <select v-else v-model="channel" aria-label="授权方式" @change="filter"><option value="">全部来源</option><option v-for="(v,k) in channels" :key="k" :value="k">{{v}}</option></select>
   </div>
   <table class="ic-table">
    <thead><tr><th>{{live?'授权来源与接收方':'演示档案'}}</th><th>{{live?'类目':'主要兴趣'}}</th><th>{{live?'信号':'行为'}}</th><th>兴趣分</th><th v-if="!live">授权</th></tr></thead>
    <tbody><tr v-for="r in data.rows" :key="r.id" :class="{focused:r.id===detail?.id}" @click="inspect(r.id)">
     <td><button :data-testid="'profile-id-'+r.id" :aria-pressed="r.id===detail?.id" @click.stop="inspect(r.id)">{{r.label}}</button>
      <small>{{live?channels[r.channel]:number(r.id)+' · '+(sites[r.site]||r.site)}}</small></td>
     <td data-title="兴趣">{{categories[r.category]||'—'}}</td>
     <td :data-title="live?'信号':'行为'">{{fmt(r.activity)}}</td><td data-title="得分"><b>{{score(r.score)}}</b></td>
     <td v-if="!live" class="ic-status"><span class="ic-state" :class="{on:r.state==='ACTIVE'}">{{states[r.state]}}</span></td>
    </tr></tbody>
   </table>
   <div class="ic-empty" v-if="!data.rows?.length&&!error">
    <p v-if="busy">正在读取档案…</p>
    <template v-else-if="summary.profiles===0&&live"><strong>还没有可展示的实际授权信号</strong>
     <p>在星选商城开启自动推荐并浏览一件商品，然后刷新本页。已撤回、已过期或尚无浏览的授权不会计入。</p>
     <button class="link" @click="switchTo('demo')">先看演示档案 <ArrowRight/></button>
    </template>
    <template v-else-if="summary.profiles===0">当前没有演示档案。<button class="link" @click="visit">前往演示中心恢复</button></template>
    <template v-else>未找到匹配的档案。<button class="link" @click="resetFilters();load(undefined,'list',1)">清除筛选</button></template>
   </div>
   <div class="ic-page">
    <span>共 {{fmt(data.total)}} {{live?'组':'份'}}</span>
    <button aria-label="上一页" :disabled="busy||page===1" @click="load(undefined,'list',page-1)"><ChevronLeft/></button>
    <span>{{page}} / {{pages}}</span>
    <button aria-label="下一页" :disabled="busy||page===pages" @click="load(undefined,'list',page+1)"><ChevronRight/></button>
   </div>
  </div>

  <div v-else-if="detail" class="ic-console panel">
   <div class="ic-line"><h3>{{number(detail.id)}}　{{detail.label}}</h3>
    <button data-testid="demo-reset" class="link" :disabled="busy" @click="act('RESET')"><RotateCcw/>重置当前</button>
   </div>
   <div class="ic-step"><i>1</i><b>商城授权</b>
    <span class="ic-state" :class="{on:active}">{{states[detail.state]}}</span>
    <button v-if="active" data-testid="demo-revoke" class="ic-link" :disabled="busy" @click="act('REVOKE')">撤回授权</button>
    <button v-else data-testid="demo-grant" class="primary" :disabled="busy" @click="act('GRANT')">模拟一次授权</button>
    <button data-testid="demo-clear" class="ic-link" :disabled="busy" @click="act('CLEAR')">清空当前档案</button>
   </div>
   <p v-if="!active">当前只按页面主题推荐。再次模拟授权后，从新行为开始计分。</p>
   <div class="ic-step"><i>2</i><b>在星选商城模拟购物</b></div>
   <div class="ic-shop">
    <img v-if="item(product)" :src="image(product)" alt="" :key="product"/>
    <label>选择商品<select data-testid="demo-product" :disabled="busy" v-model="product">
     <option v-for="p in items" :key="p.id" :value="p.id">{{p.title}}</option>
    </select></label>
   </div>
   <div class="ic-actions">
    <button v-for="[key,icon] in labPresets" :key="key" class="btn" :disabled="busy||!active" :data-testid="'demo-'+key.toLowerCase()" @click="act(key)">
     <component :is="icon"/>{{actions[key]}}
    </button>
   </div>
   <div class="ic-step"><i>3</i><b>查看发布商广告位</b></div>
   <div class="ic-environment">
    <div class="ic-toggle">
     <button v-for="s in ['news','reels']" :key="s" :aria-pressed="match.target===s" :disabled="busy" :data-testid="'demo-'+s" @click="target=s;load(detail.id)">
      <Newspaper v-if="s==='news'"/><MonitorPlay v-else/>{{sites[s]}}
     </button>
    </div>
    <select v-model="route" aria-label="模拟浏览器环境" data-testid="demo-route" :disabled="busy" @change="load(detail.id)">
     <option v-for="(v,k) in modes" :key="k" :value="k">{{v}}</option>
    </select>
   </div>
   <div class="ic-preview" data-testid="demo-match" aria-live="polite">
    <img v-if="item(match.productId)" :key="match.productId" :src="image(match.productId)" alt=""/>
    <div><small>{{sites[match.target]}} · 模拟广告</small><h3>{{item(match.productId)?.title||'未填充'}}</h3>
     <strong>{{reasons[match.reason]}}</strong>　{{match.explanation}}
    </div>
   </div>
   <p v-if="route==='SAME_SITE'">商城与发布商使用相同协议和主机、不同端口，且发布商已被授权。凭据按站点签发，每次只可使用一次。</p>
   <p v-else-if="route==='COOKIE'">假设发布商在授权范围内，且浏览器允许发送相应的第三方 Cookie。</p>
   <p v-else>独立站点缺少可用凭据时，不使用商城兴趣。两个站点即使引入同一份 SDK，也无法凭此认出访客。</p>
  </div>
  <div v-else-if="lab&&!busy&&!error" class="panel ic-empty"><b>演示档案已清空</b><p>下方可恢复预置样本，实际授权数据不受影响。</p></div>
  <section ref="side" v-if="detail" class="ic-side panel" data-testid="profile-detail">
   <div class="ic-line"><small>{{live?'实际授权 · 汇总只读':'演示档案 · '+number(detail.id)}}</small>
    <span class="ic-state" :class="{on:active}">{{states[detail.state]}}</span>
   </div>
   <h3>{{detail.label}}</h3>
   <p>{{live?channels[detail.channel]:'星选商城 → '+(sites[detail.site]||detail.site)}}<template v-if="!live"> · {{scenes[detail.scenario]}}</template></p>
   <button v-if="!live&&!lab" class="ic-go" :disabled="busy" @click="visit">用这份档案演示 <ArrowRight/></button>
   <div class="ic-line ic-divider"><b>兴趣分布</b><small>总分 <strong data-testid="profile-score">{{score(detail.score)}}</strong></small></div>
   <div v-if="rank.length" class="ic-rank">
    <div v-for="r in rank" :key="r.category"><span>{{categories[r.category]||r.category}}</span><div><i :style="{width:(r.score/peak*100)+'%'}"/></div><b>{{score(r.score)}}</b></div>
   </div>
   <p v-else>{{active?'选择商品后模拟浏览，开始积累兴趣。':'当前无可用的授权兴趣。'}}</p>
   <div v-if="live" class="ic-meta">
    <p>最近更新　{{time(detail.lastActivity)}}<br/>最早失效　{{time(detail.validUntil)}}</p>
    <p v-if="detail.channel==='AUTO'">每份自动授权仅保留最近一件商品。该组授权累计 {{fmt(detail.views)}} 次浏览，历史浏览不会全部算入当前类目。</p>
    <p v-if="detail.channel==='CHOICE'">仅统计已确认的单件商品推荐，待兑换的授权不会计入。</p>
    <p>同一信号按授权发布商分别统计，分值每 24 小时衰减一半。实际展示还要检查站点、凭据、有效计划、预算和频次。</p>
   </div>
   <p v-if="detail.excluded?.length" class="ic-purchased" data-testid="demo-excluded"><Check/>已购 30 天内不再推荐同款<br/>{{detail.excluded.map((id:number)=>item(id)?.title).join('、')}}</p>
   <div class="ic-line ic-divider"><b>{{live?'有效信号更新时间':'近 7 天模拟行为'}}</b><small>每 24 小时一组</small></div>
   <div class="ic-histogram">
    <div v-for="(count,i) in (detail.trend as number[])" :key="i" :aria-label="bars[i]+' '+count">
     <b>{{count}}</b><i :style="{height:(count/height*56+2)+'px'}"/><small>{{i===0?'7 天前':i===6?'现在':''}}</small>
    </div>
   </div>
   <template v-if="!live">
    <div class="ic-line ic-divider"><b>行为记录</b><small>最近 {{detail.events.length}} 条</small></div>
    <div v-if="detail.events.length" class="ic-history" tabindex="0">
     <div v-for="(e,i) in detail.events" :key="i"><div><b>{{actions[e.kind]}} · {{item(e.productId)?.title}}</b><small>{{time(e.created)}}</small></div>
       <span>{{e.kind==='PURCHASE'?'排除同款':'+'+score(e.points)}}</span></div>
    </div>
    <p v-else>暂无可查看的模拟行为。</p>
    <details>
     <summary>演示计分规则</summary>
     <p>首次浏览同款加 2 分，重复浏览每次加 5 分，收藏加 8 分，加购加 12 分。近 30 天分值每 7 天衰减一半。已购同款从个性化候选中排除，保留原有类目兴趣。预置行为时间随演示时钟滚动。</p>
     <p>该模型用于对比推荐结果。实际商城一次授权只用最近的商品进行匹配。</p>
    </details>
    <details v-if="detail.samples?.length">
     <summary>历史匹配样例</summary>
     <p v-for="s in detail.samples" :key="s.site+'-'+s.reason">{{sites[s.site]}} · {{reasons[s.reason]}}　{{s.matches}} 次展示 / {{s.clicks}} 次点击</p>
     <p>独立预置样例，本次演示不会改动这些记录。</p>
    </details>
   </template>
   <div v-else class="ic-signals"><LockKeyhole/>仅汇总当前有效信号。撤回或过期后，相关记录会在刷新时移除。</div>
  </section>
 </div>
 <div v-if="lab" class="ic-footer panel">
  <div><b>管理演示数据</b><small>{{fmt(summary.profiles)}} 份受众 · 有效样本预置 {{fmt(summary.matches)}} 次展示和 {{fmt(summary.clicks)}} 次点击</small></div>
  <button class="btn" data-testid="demo-reset-all" :disabled="busy||!!error" @click="act('RESET_ALL')"><RotateCcw/>恢复全部预置</button>
  <button class="btn" data-testid="demo-clear-all" :disabled="busy||!summary.profiles" @click="act('CLEAR_ALL')"><Trash2/>清空演示数据</button>
 </div>
</section>
</template>

<style scoped src="./interest.css"></style>
