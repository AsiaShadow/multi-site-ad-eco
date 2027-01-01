<script setup lang="ts">
import {computed,onMounted,onBeforeUnmount,ref,watch} from 'vue'
import {api,type Product} from '../api/client'
import {session,notify,refreshCart,reportBehaviorIfAllowed} from '../stores/session'
import Icon from './Icon.vue'
const props=defineProps<{product:Product;prior?:{spec:string;price:number}}>()
const emit=defineEmits<{close:[];added:[]}>()
const modal=ref<HTMLDialogElement>(),busy=ref(false),error=ref(''),qty=ref(1)
type Group={name:string;values:string[];options?:Array<{extra:number;stock:number}>}
const groups:Group[]=JSON.parse(props.product.specsJson)
const choices=ref(groups.map(g=>Math.max(0,g.values.findIndex((_,i)=>g.options?.[i]?.stock!==0))))
if(props.prior)groups.forEach((g,i)=>{
 const k=g.values.findIndex(v=>props.prior!.spec.split(' / ').includes(g.name+':'+v))
 if(k>=0&&g.options?.[k]?.stock!==0)choices.value[i]=k
})
const variant=computed(()=>groups[0]?.options?.[choices.value[0]])
const stock=computed(()=>Math.min(props.product.stock,variant.value?.stock??Infinity))
const price=computed(()=>props.product.price+(variant.value?.extra||0))
const label=computed(()=>groups.map((g,i)=>g.name+':'+g.values[choices.value[i]]).join(' / '))
const currency=(amount:number)=>'¥'+amount.toLocaleString('zh-CN',{maximumFractionDigits:2})
watch(label,()=>{qty.value=Math.max(1,Math.min(qty.value,stock.value));error.value=''})
function close(){if(!busy.value)modal.value?.close()}
onMounted(()=>modal.value?.showModal())
onBeforeUnmount(()=>modal.value?.close())
async function add(){
 if(busy.value||!stock.value)return
 if(!session.me.id){close();session.authOpen=true;notify('请登录后加入购物袋','info');return}
 const id=session.me.id,p=props.product
 busy.value=true;error.value=''
 try{
   await api.addToCart(p.id,label.value,qty.value)
   if(session.me.id!==id)return
   reportBehaviorIfAllowed(p.id,p.category,'ADD_CART')
   await refreshCart().catch(()=>notify('已加购，请重新打开购物袋刷新','info'))
   if(session.me.id===id){modal.value?.close();session.cartOpen=true;emit("added")}
 }catch(e:any){error.value=e.message||'未能加入，请核对库存后重试'}
 finally{busy.value=false}
}
</script>
<template>
<dialog class="quick-buy" ref="modal" aria-labelledby="qb-name" @cancel.prevent="close" @click.self="close" @close="emit('close')">
 <div class="sheet">
  <header><img :src="product.coverImage" alt=""><div><small>星选商城　/　选择规格</small><h2 id="qb-name">{{product.title}}</h2>
   <strong aria-live="polite">{{currency(price)}}</strong></div>
   <button class="dismiss" aria-label="关闭规格选择" :disabled="busy" @click="close">×</button></header>
  <div class="prior" v-if="prior"><b>上次购买 · {{prior.spec}} · {{currency(prior.price/100)}}</b>
   <p>{{label===prior.spec?'已选上次规格':'原规格可能已变更，请重新选择'}} · {{price*100===prior.price?'价格未变':'本次按当前价格结算'}}</p></div>
  <fieldset v-for="(g,i) in groups" :key="g.name" :disabled="busy">
   <legend>{{g.name}}</legend>
   <button v-for="(v,k) in g.values" :key="v" :disabled="g.options?.[k]?.stock===0" :aria-pressed="choices[i]===k" @click="choices[i]=k">
     {{v}}<small v-if="g.options?.[k]?.stock===0"> 已售罄</small><small v-else-if="g.options?.[k]?.extra"> +{{currency(g.options[k].extra)}}</small>
   </button>
  </fieldset>
  <div class="selection" role="status"><div><small>已选规格</small><b>{{label.replaceAll(':',' · ') || '标准版'}}</b></div><strong>× {{qty}}</strong></div>
  <div class="quantity"><div><b>数量</b> <small>库存 {{stock}} 件{{qty===stock&&stock>0?" · 已达上限":""}}</small></div>
   <div class="step"><button aria-label="减少数量" :disabled="qty<=1||busy" @click="qty--">−</button><output>{{qty}}</output><button aria-label="增加数量" :disabled="qty>=stock||busy" @click="qty++">+</button></div>
  </div>
  <p v-if="error" role="alert">{{error}}</p>
  <footer><router-link :to="'/product/'+product.id" v-if="!busy" @click="close">查看详情 <Icon name="arrow-right" :size="14"/></router-link>
   <button class="buy" :disabled="busy||!stock" @click="add">{{busy?'正在加入…':'加入购物袋 · '+currency(price*qty)}}</button></footer>
 </div>
</dialog>
</template>
<style scoped>
.prior{padding:12px 15px;border-radius:12px;background:#e9f4ed;color:#15523e;font-size:13px;overflow-wrap:anywhere}.prior p{margin:4px 0 0}
.selection{display:flex;align-items:center;justify-content:space-between;border-radius:12px;padding:12px 15px;background:#f7f5f2;gap:12px}.selection b{display:block;font-size:14px;margin-top:3px;overflow-wrap:anywhere}.selection strong{font-size:16px;white-space:nowrap}.buy:focus-visible{outline-offset:3px}
.quick-buy{width:min(490px,94vw);padding:0;border:0;color:var(--ink);margin:auto;max-height:92dvh;border-radius:22px;box-shadow:0 22px 76px #1114}
.quick-buy::backdrop{background:#10111670;backdrop-filter:blur(4px)}
:global(body:has(dialog.quick-buy[open])){overflow:hidden}
.sheet{padding:24px;display:grid;gap:22px;font-size:14px}
header,.quantity,footer,.step,footer a{display:flex;align-items:center;justify-content:space-between;gap:12px}
header img{width:100px;aspect-ratio:1;object-fit:cover;border-radius:14px}header div{flex:1}
h2{font-size:17px;line-height:1.45;margin:5px 0}small{font-size:12px;color:var(--ink-2)}
strong{color:var(--accent);font-size:21px}button{padding:10px 14px;background:white;border:1px solid #dfdedb;border-radius:11px;font:inherit;cursor:pointer}
button:disabled{opacity:.5;cursor:default}.dismiss{align-self:flex-start;border-radius:50%;background:#f4f4f4;border:0;width:34px;height:34px;padding:0;font-size:22px}
fieldset{display:flex;flex-wrap:wrap;gap:8px;min-width:0;border:0;padding:0;margin:0}
legend{font-weight:700;margin-bottom:10px}
button[aria-pressed=true]{background:#fff3ee;border-color:var(--accent);color:#b22c18}button:focus-visible{outline:3px solid #265efb}
.step{border:1px solid #ddd;border-radius:12px;overflow:hidden}.step button{border:0;font-size:18px;padding:8px 14px}.step output{min-width:2ch;text-align:center}
footer{border-top:1px solid #eceae6;padding-top:18px}footer a{gap:5px}.buy{border:0;background:var(--accent);color:white;font-weight:700;border-radius:30px;min-height:46px;padding:12px 22px}
[role=alert]{color:#ba291a}
@media(max-width:560px){.quick-buy{margin:auto 0 0;width:100%;max-width:none;border-radius:22px 22px 0 0}.sheet{padding:20px 18px calc(20px + env(safe-area-inset-bottom))}header img{width:78px}.buy{padding-inline:16px}}
</style>
