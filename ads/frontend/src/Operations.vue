<script setup lang="ts">
import RuleReplay from './RuleReplay.vue'
import {computed,ref} from 'vue'
import {Store,ShieldCheck,ArrowUpRight,Clock3} from 'lucide-vue-next'
type Row=Record<string,any>
const props=defineProps<{page:string;data:Row;admin:boolean;api:(path:string,body?:Row)=>Promise<any>}>()
const emit=defineEmits<{changed:[string]}>()
const name=ref(''),note=ref(''),find=ref(''),message=ref(''),busy=ref(false),edit=ref<Row>({})
const notes=ref<Record<string,string>>({}),confirm=ref('')
const side:Row={PUBLISHER:'发布商',ADVERTISER:'广告主',ADMIN:'审核人员'}
const arrival:Row={ACCEPTED:'到站已核验',WAITING:'到站等待复核',DROPPED:'到站未采纳'}
const labels:Row={MORE:'待补充',HELD:'待复核',APPEALED:'已申诉',RELEASED:'已结算',INVALID:'无效',APPROVED:'审核通过',REJECTED:'驳回',RECHECKED:'复核通过',PAUSED:'暂停',PENDING:'待审核'}
const why:Row={DENSITY:'行为过密',LIMITED:'站点待复验',RECEIPT_CONFLICT:'与源站操作记录不符',RECEIPT_REUSE:'同一回执重复使用'}
const signals=computed<Row[]>(()=>props.data.integrity?.signals||[])
const limits=computed<Row[]>(()=>props.data.integrity?.limits||[])
const visibleSignals=computed(()=>signals.value.filter(x=>search(x)))
const search=(x:Row)=>[x.name,x.site,x.id,x.title,x.advertiser,x.campaign,x.request_id,x.store,x.eventCode,why[x.reason]].join(' ').toLowerCase().includes(find.value.trim().toLowerCase())
const plans=computed<Row[]>(()=>props.data.plans||[])
const live=computed(()=>plans.value.filter(x=>x.status==='APPROVED'&&x.landing&&search(x)).sort((a,b)=>String(a.review_until).localeCompare(String(b.review_until))))
const date=(v:any)=>v?String(v).replace('T',' ').slice(0,16):'未记录'
async function run(path:string,body:Row,text:string,key=''){
 if(busy.value)return
 if(key&&key!==confirm.value){confirm.value=key;message.value='请再次点击确认操作';return}
 busy.value=true;message.value=''
 try{
  await props.api('console/'+path,body)
  if(path==='traffic')notes.value[body.id]=''
  if(path==='store'){edit.value={};name.value=note.value=''}
  confirm.value='';emit('changed',text)
 }catch(e:any){message.value=e.message||'操作未生效，请刷新后重试'}
 finally{busy.value=false}
}
</script>
<template>
<div class="ops">
 <div class="ops-summary">
  <component :is="page==='我的店铺'?Store:page==='流量复核'?ShieldCheck:Clock3" :size="27"/>
  <div><h3>{{page==='我的店铺'?'一个账户，按店经营':page==='流量复核'?'待核实的计费事件':'投放审核与变更'}}</h3>
  <p>{{page==='我的店铺'?'共用账户余额，分店统计累计消耗。停用会暂停该店计划，恢复后需重新送审。':page==='流量复核'?'异常事件暂不扣费。相关机构可以提交说明，管理员核实后处理。请勿填写联系方式和原始订单号。':'外链审核有效期为 30 天。到期停止分发，复核通过后恢复。'}}</p></div>
  <input v-model="find" placeholder="搜索名称或编号" aria-label="搜索名称或编号"/>
 </div>
 <div v-if="message" role="alert">{{message}} <button class="link" @click="message=confirm=''">关闭</button></div>
 <template v-if="page==='我的店铺'">
  <form class="box line" @submit.prevent="run('store',edit.id?{id:edit.id,note}:{name,note},edit.id?'备注已保存':'已添加店铺')">
   <input v-model.trim="name" required :disabled="!!edit.id" placeholder="店铺名称" aria-label="店铺名称" maxlength="60"/>
   <input v-model.trim="note" maxlength="140" placeholder="备注，例如品牌和负责人" aria-label="店铺备注"/>
   <button class="primary" :disabled="busy">{{edit.id?'保存备注':'添加店铺'}}</button>
   <button v-if="edit.id" type="button" class="btn" @click="edit={};note=name=''">取消</button>
  </form>
  <div class="cards">
   <div v-for="s in data.shops.filter(search)" :key="s.id" class="box">
    <div class="line"><h3>{{s.name}}</h3><mark :class="{off:!+s.enabled}">{{+s.enabled?'已启用':'已停用'}}</mark></div>
    <p>{{s.note||'暂无备注'}}</p>
    <div class="ops-figures"><span>投放中 / 全部<b>{{s.running}} / {{s.plans}}</b></span><span>推广链接<b>{{s.offers}}</b></span><span>累计消耗<b>¥{{Number(s.spent).toFixed(2)}}</b></span></div>
    <details v-if="+s.plans"><summary>查看本店计划</summary><p v-for="x in plans.filter(x=>x.store===s.name)" :key="x.id">#{{x.id}}　{{x.title}} · {{+new Date(x.review_until)<Date.now()&&x.status==='APPROVED'?'等待复核':labels[x.status]}}</p></details>
    <div class="line"><button class="btn" @click="edit=s;note=s.note;name=s.name;($event.currentTarget as HTMLElement).closest('.ops')?.querySelector('form')?.scrollIntoView({block:'center'})">编辑备注</button>
    <button class="btn" :disabled="busy" @click="run('store',{id:s.id,enabled:!+s.enabled},'店铺状态已更新','s'+s.id)">{{confirm==='s'+s.id?'确认操作':+s.enabled?'停用店铺':'启用店铺'}}</button></div>
   </div>
  </div>
  <p v-if="!data.shops.some(search)">没有匹配的店铺。可在上方添加，或在首次送审时填写店铺名称。</p>
 </template>
 <template v-else-if="page==='流量复核'">
  <template v-if="admin&&data.integrity">
   <section class="box integrity" aria-label="数据核验概览">
    <div class="line"><h3>数据核验</h3><small>近 24 小时 · 全部站点 · 规则 {{data.integrity.version}}</small></div>
    <div class="evidence-counts">
      <div><span>商城自报</span><b>{{data.integrity.totals.declared}}</b></div>
      <div><span>回执相符</span><b>{{data.integrity.totals.corroborated}}</b></div>
      <div class="caution"><span>行为待核</span><b>{{data.integrity.totals.held}}</b></div>
      <div class="caution"><span>计费待核</span><b>{{data.integrity.requests.held}}</b></div>
    </div>
    <p>同一行为只计一次。回执相符表示商城服务端再次核对了操作记录。待核行为不加分，待核计费事件不进入账单。</p>
    <small>已填充请求中，未关联 {{data.integrity.requests.ordinary}} 次，持有授权 {{data.integrity.requests.authorized}} 次。已排除待核及无效请求。</small>
   </section>
   <section class="box notice" v-for="g in limits.filter(search)" :key="g.site+g.capability">
     <div class="line"><mark class="off">待复验</mark><strong>{{g.name}} · {{g.site}}</strong><small>{{date(g.stopped)}}</small></div>
     <p>{{g.capability==='SIGNALS'?'暂停使用该站点的行为数据，仍可展示普通广告。':'该站点新增的计费事件暂缓结算。'}}{{+g.ready?'核实整改结果后可恢复，历史待核事件不会自动放行。':'请站点用正式凭证重新联调，再核实整改结果。'}}</p>
     <div class="line"><button class="btn" :disabled="busy||!+g.ready" @click="run('signal-reset',{site:g.site,capability:g.capability,revision:g.revision,verified:true},'已恢复，历史待核事件保持原状态',g.site+g.capability)">{{confirm===g.site+g.capability?'确认复验通过并恢复':'复验后恢复'}}</button></div>
   </section>
   <details class="box evidence-list" v-if="visibleSignals.length" :open="!!find">
     <summary>查看待核商品行为 · {{visibleSignals.length}} 条</summary>
     <p>按收件时间显示最近 100 条。请与商城负责人核对回执，明细仅展示编号摘要。</p>
     <div v-for="x in visibleSignals" :key="x.site+x.eventCode" class="line signal">
      <strong>{{x.site}} · {{x.eventCode}}</strong><mark class="off">{{why[x.reason]||x.reason}}</mark>
      <small>{{date(x.created)}} · {{x.version}}</small>
     </div>
   </details>
   <RuleReplay :api="api" :slots="data.slots||[]" :directory="data.directory||[]"/>
   <h3>计费事件</h3>
  </template>
  <div v-for="x in data.cases.filter(search)" :key="x.request_id" class="box">
   <div class="line"><mark>{{labels[x.lastAction==='MORE'?'MORE':x.phase]}}</mark><strong>{{x.site}} · 计划 #{{x.campaign}} · 请求 #{{x.request_id}}</strong><b>{{!admin&&data.owner?.kind==='PUBLISHER'?'预计分成':'计费金额'}} ¥{{+x.amount/1000000}}</b>
    <button v-if="x.unread" class="link" :disabled="busy" @click="run('traffic',{id:x.request_id,phase:'SEEN',revision:x.revision},'已读')">新回复 · 标为已读</button></div>
   <p>{{date(x.created)}} · {{x.kind==='CLICK'?'点击':'可见曝光'}} · {{x.reason}}</p>
   <p v-if="x.arrivalState">{{arrival[x.arrivalState]}} · 首次收到 {{date(x.receivedAt)}}</p>
   <p v-if="x.appeal">申诉　{{x.appeal}}</p><p v-if="x.reply">处理意见　{{x.reply}}</p>
   <ol class="case-log" v-if="x.history?.length">
    <li v-for="event in x.history" :key="event.revision"><small>{{date(event.created)}} · {{side[event.side]}} · {{labels[event.action]}} · 第 {{event.revision}} 版</small><p>{{event.note}}</p></li>
   </ol>
   <div class="line" v-if="['HELD','APPEALED'].includes(x.phase)&&(admin||x.lastSide!==data.owner?.kind)">
    <input v-model.trim="notes[x.request_id]" maxlength="300" @input="confirm=''" :placeholder="admin?'填写处理意见':'仅提交不含个人信息的说明'" :aria-label="'请求 '+x.request_id+' 复核说明'"/>
    <button v-for="phase in admin?(x.lastAction==='MORE'?['RELEASED','INVALID']:['RELEASED','MORE','INVALID']):['APPEALED']" :key="phase" class="btn" :disabled="busy||!notes[x.request_id]" @click="run('traffic',{id:x.request_id,phase,reason:notes[x.request_id],revision:x.revision},'已提交',phase+x.request_id+'-'+x.revision)">{{confirm===phase+x.request_id+'-'+x.revision?'确认操作':phase==='RELEASED'?'放行结算':phase==='MORE'?'请求补充':phase==='INVALID'?'判为无效':x.lastAction==='MORE'?'提交补充':'提交申诉'}}</button>
   </div>
  </div>
  <p v-if="!data.cases.some(search)">当前没有匹配的复核事件。</p>
 </template>
 <template v-else>
  <template v-if="admin">
   <h3>电商回传权限</h3>
   <div class="box line" v-for="p in data.commerce.filter(search)" :key="p.site"><div><strong>{{p.name}} · {{p.site}}</strong><p>{{p.origin}}　·　在售 {{p.products}} 件　·　{{p.granted?'已开通':p.checked_at?'已联调':'等待联调'}}</p></div>
    <button class="btn" :disabled="!p.checked_at||busy" @click="run('commerce-access',{site:p.site,enabled:!p.granted},'回传权限已更新','a'+p.site)">{{confirm==='a'+p.site?'确认操作':p.granted?'撤销回传':'开通回传'}}</button>
   </div>
   <h3>外链复核 · 按到期时间排序</h3>
   <div class="box" v-for="x in live" :key="x.id">
    <strong>#{{x.id}}　{{x.title}}</strong><p>有效至 {{date(x.review_until)}}　<a :href="x.landing" target="_blank" rel="noopener noreferrer">{{x.landing}} <ArrowUpRight :size="14"/></a></p>
    <div class="line"><input v-model.trim="notes[x.id]" maxlength="180" placeholder="记录检查结果或暂停原因"/>
    <button v-for="op in ['recheck','review']" :key="op" class="btn" :disabled="busy||!notes[x.id]" @click="run(op,{id:x.id,status:op==='review'?'PAUSED':'',reason:notes[x.id]},'复核已保存',op+x.id)">{{confirm===op+x.id?'确认操作':op==='recheck'?'续期 30 天':'暂停投放'}}</button></div>
   </div>
  </template>
  <h3>审核时间线</h3>
  <div class="box" v-for="x in data.reviews.filter(search)" :key="x.id">
   <div class="line"><mark>{{labels[x.decision]}}</mark><strong>#{{x.campaign}}　{{x.title}}</strong><small>{{date(x.created)}}</small></div>
   <p v-if="x.previous_id">由计划 #{{x.previous_id}} 修改重提</p><p>{{x.reason||'已核对素材与目的地'}}</p>
   <details><summary>核对版本</summary><p>{{x.landing||'站内商品'}}</p><small>{{x.fingerprint}}</small></details>
  </div>
  <p v-if="!data.reviews.some(search)">暂无匹配的审核记录。</p>
 </template>
</div>
</template>
<style scoped>
.case-log{margin:12px 0;padding:2px 0 2px 24px;border-left:2px solid #dae5ff;list-style:none}.case-log li{position:relative;padding:6px 0;overflow-wrap:anywhere}.case-log li::before{position:absolute;content:"";width:9px;height:9px;top:13px;left:-29px;background:var(--blue);border-radius:50%}.case-log li p{color:var(--ink);margin:4px 0}

.ops,.box,.cards{display:grid;gap:15px;min-width:0;grid-template-columns:minmax(0,1fr);overflow-wrap:anywhere}
.ops-summary,.line,.ops-figures{display:flex;align-items:center;gap:12px;flex-wrap:wrap}
.ops-summary,.box{border:1px solid #dfe6ef;border-radius:16px;background:white;padding:20px}
.ops-summary{background:linear-gradient(115deg,#10294a,#255b82);color:white;padding:24px}
.ops-summary>div,.line>div,.line h3,.line strong,.line input{flex:1 1 170px}
.ops input{min-width:0;max-width:100%;background:white;color:#162c46;border:1px solid #d3dce6;border-radius:9px;padding:10px}
.ops h3,.ops p{margin:0}.ops .box h3{font-size:17px;line-height:1.45}.ops p,.ops small,summary{font-size:13px;color:#596c82;line-height:1.65}.ops-summary h3{color:#fff;font-size:18px;font-weight:650}.ops-summary p{color:#d6e6f9;margin-top:5px}
.cards{grid-template-columns:repeat(auto-fit,minmax(min(330px,100%),1fr));align-items:start}
.integrity{gap:11px}.integrity .line{justify-content:space-between}
.evidence-counts{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px}
.evidence-counts>div{display:grid;gap:5px;padding:14px 16px;background:#f1f6fd;color:#425c7a;border-radius:12px;font-size:13px}
.evidence-counts b{font-size:25px;line-height:1.25;color:#103566;font-variant-numeric:tabular-nums}
.evidence-counts .caution{background:#fff7eb;color:#815016}.caution b{color:#844708}
.notice{border-color:#ecd4ad}.signal{border-top:1px solid #e5eaf1;padding:12px 0}
.evidence-list summary{font-size:15px;font-weight:600;color:#164f9e}.evidence-list p{margin:8px 0 12px}
@media(max-width:780px){.evidence-counts{grid-template-columns:repeat(2,minmax(0,1fr))}}
.ops-figures{padding:16px 0;border-block:1px solid #e9eff5;justify-content:space-between;color:#58687d;font-size:13px}
.ops-figures b{display:block;color:#183051;font-size:19px;margin-top:6px}
mark{border-radius:8px;padding:5px 10px;color:#036852;background:#e2f6ef;font-size:13px}
mark.off{color:#745028;background:#f8ecdb}summary,a{color:#2059be;cursor:pointer}
[role=alert]{position:sticky;top:70px;background:#fff4d6;color:#633d12;padding:10px 16px;z-index:4}
@media(max-width:540px){.box,.ops-summary{padding:15px}.ops-summary input,.line input{width:100%;flex-basis:100%}}
</style>
