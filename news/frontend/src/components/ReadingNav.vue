<script setup lang="ts">
import {computed,ref,watch,onMounted,onBeforeUnmount,nextTick} from 'vue'
import {newsApi,type Article} from '../api/client'
const props=defineProps<{article:Article;prose?:HTMLElement;returnPct?:number}>()
const emit=defineEmits<{resize:[];beforeJump:[];returnLast:[]}>()
const series=ref<Article[]>([])
const pos=computed(()=>series.value.findIndex(a=>a.id===props.article.id))
const blocks=computed(()=>{
 const node=props.prose
 if(!node)return []
 const titles=node.querySelectorAll<HTMLElement>('h2,h3')
 return Array.from(titles.length>=2?titles:node.querySelectorAll<HTMLElement>('p')).filter(p=>p.textContent?.trim())
})
const active=ref(0),opened=ref(false),airy=ref(false)
try{airy.value=localStorage.getItem('tidenews-spacing')==='wide'}catch{}
function measure(){
 let focus=0
 blocks.value.forEach((p,i)=>{if(p.getBoundingClientRect().top<166)focus=i})
 active.value=focus
}
watch([airy,()=>props.prose],()=>{
 props.prose?.classList.toggle('airy',airy.value)
 nextTick(()=>{measure();emit('resize')})
},{immediate:true})
function spacing(){
 airy.value=!airy.value
 try{localStorage.setItem('tidenews-spacing',airy.value?'wide':'normal')}catch{}
}
function jump(i:number){
 opened.value=false
 emit('beforeJump')
 const node=blocks.value[i]
 if(node)window.scrollTo({top:node.getBoundingClientRect().top+scrollY-145,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'})
}
const finding=ref(false),term=ref(''),field=ref<HTMLInputElement>(),trigger=ref<HTMLButtonElement>()
const count=ref(0),selected=ref(0)
let ranges:Range[]=[]
const highlights=(globalThis as any).CSS?.highlights
function clearMarks(){
 highlights?.delete('tide-found')
 highlights?.delete('tide-current')
}
function locate(step=0){
 if(!ranges.length)return
 selected.value=(selected.value+ranges.length+step)%ranges.length
 const target=ranges[selected.value]
 if(highlights)highlights.set('tide-current',new (window as any).Highlight(target))
 else{
   const selection=window.getSelection()
   selection?.removeAllRanges();selection?.addRange(target)
 }
 const top=target.getBoundingClientRect().top
 window.scrollBy({top:top-Math.max(170,window.innerHeight*.42),behavior:'instant'})
}
function search(){
 clearMarks();ranges=[];selected.value=count.value=0
 const text=term.value.trim().toLowerCase()
 if(!text||!props.prose)return
 const walker=document.createTreeWalker(props.prose,NodeFilter.SHOW_TEXT)
 for(let node=walker.nextNode();node;node=walker.nextNode()){
   const content=(node.textContent||'').toLowerCase()
   for(let i=content.indexOf(text);i>=0;i=content.indexOf(text,i+text.length)){
     const r=document.createRange()
     r.setStart(node,i);r.setEnd(node,i+text.length);ranges.push(r)
   }
 }
 count.value=ranges.length
 if(highlights)highlights.set('tide-found',new (window as any).Highlight(...ranges))
 locate()
}
watch(term,search)
function toggleFind(){
 opened.value=false
 finding.value=!finding.value
 if(finding.value)nextTick(()=>field.value?.focus())
 else{clearMarks();term.value='';trigger.value?.focus({preventScroll:true})}
}
function escape(e:KeyboardEvent){
 if(e.key==='Escape'){opened.value=false;if(finding.value)toggleFind()}
}
onBeforeUnmount(clearMarks)
onMounted(()=>{
 window.addEventListener('scroll',measure,{passive:true})
 window.addEventListener('keydown',escape)
 const item=props.article
 if(item.tagList.includes('图解'))newsApi.listArticles({channel:item.channel}).then(({items})=>{
   series.value=items.filter(x=>x.sourceName===item.sourceName&&x.tagList.includes('图解'))
 }).catch(()=>{})
})
onBeforeUnmount(()=>{window.removeEventListener('scroll',measure);window.removeEventListener('keydown',escape)})
</script>
<template>
 <nav v-if="pos>=0&&series.length>1" class="serial" aria-label="系列阅读">
   <router-link :to="{path:'/',query:{topic:article.sourceName}}">{{article.sourceName}} · {{pos+1}} / {{series.length}}</router-link>
   <router-link v-if="pos>0" :to="'/article/'+series[pos-1].id" :title="series[pos-1].title">上一篇</router-link>
   <router-link v-if="pos+1<series.length" :to="'/article/'+series[pos+1].id" :title="series[pos+1].title">下一篇 →</router-link>
 </nav>
 <div class="reading-nav" v-if="blocks.length">
   <button type="button" :aria-expanded="opened" @click="if(finding)toggleFind();opened=!opened">正文导航 · {{active+1}} / {{blocks.length}} {{opened?'▴':'▾'}}</button>
   <button
     v-if="returnPct && returnPct > 0"
     type="button"
     class="return-spot-btn"
     @click="emit('returnLast')"
   >
     返回上次位置 ({{ returnPct }}%)
   </button>
   <button type="button" :aria-pressed="airy" @click="spacing">{{airy?'标准行距':'宽松行距'}}</button>
   <button type="button" @click="jump(0)">正文开头 ↑</button>
   <button type="button" ref="trigger" :aria-expanded="finding" @click="toggleFind">文内查找</button>
   <div v-if="finding" class="find-bar" role="search">
    <input type="text" v-model="term" ref="field" maxlength="70" placeholder="查找正文" aria-label="查找正文" @keydown.enter.prevent="!$event.isComposing&&locate($event.shiftKey?-1:1)"/>
    <small role="status">{{count?(selected+1)+' / '+count:term?'无结果':''}}</small>
    <button type="button" aria-label="上一处" :disabled="!count" @click="locate(-1)">↑</button>
    <button type="button" aria-label="下一处" :disabled="!count" @click="locate(1)">↓</button>
    <button type="button" aria-label="关闭查找" @click="toggleFind">×</button>
   </div>
   <nav v-if="opened" class="outline" aria-label="段落目录">
    <button v-for="(node,i) in blocks" :key="i" type="button" @click="jump(i)" :aria-current="active===i?'location':undefined"><b>{{String(i+1).padStart(2,'0')}}</b><span>{{node.textContent}}</span></button>
   </nav>
 </div>
</template>
<style scoped>
.find-bar{flex:1 0 100%;display:flex;align-items:center;gap:5px;padding:5px;border:1px solid #e6dcd8;border-radius:12px;background:#fff}
.find-bar input{flex:1;min-width:0;font:inherit;font-size:15px;border:0;padding:6px 8px;color:#282a30;background:#f7f6f5;border-radius:7px}
.find-bar small{color:#80523b;font-size:12px;white-space:nowrap}.reading-nav .find-bar button{font-size:17px;width:32px;height:34px;background:#f8f6f5;border-radius:7px}.find-bar button:disabled{opacity:.4}

.serial,.reading-nav{display:flex;align-items:center;gap:16px;font-size:14px;line-height:1.5}
.serial{background:#f1f4f6;padding:11px 15px;border-radius:8px;margin:12px 0;color:#334b60}
.serial a:first-child,.reading-nav button:first-child{margin-right:auto;font-weight:650}
.serial a:hover{color:var(--crimson)}
.reading-nav{position:sticky;top:72px;z-index:3;border-block:1px solid #e7e5e1;background:var(--nav-surface,#fffefbfa);padding:8px 0;margin:12px 0 24px;flex-wrap:wrap}
.reading-nav button{border:0;cursor:pointer;background:none;color:#485060;padding:4px 0;font-size:inherit;border-radius:6px}
.reading-nav button:focus-visible,.serial a:focus-visible{outline:2px solid var(--crimson);outline-offset:2px}
.reading-nav button:hover,.reading-nav [aria-current],.reading-nav [aria-pressed=true]{color:var(--crimson)}
.reading-nav .return-spot-btn{background:#fff1ef;color:var(--crimson);padding:3px 10px;border-radius:999px;font-weight:600;border:1px solid #f4c6c0}
.reading-nav .return-spot-btn:hover{background:#ffe4e0}
.outline{position:absolute;top:100%;left:0;width:min(470px,100%);background:white;box-shadow:0 12px 40px #1a283622;padding:8px 18px;border-radius:0 0 12px 12px;max-height:45vh;overflow:auto}
.outline button{display:flex;width:100%;text-align:left;gap:16px;line-height:1.6;padding:10px 0;border-bottom:1px solid #eee}.outline b{color:#91847b}.outline span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
@media(max-width:640px){.reading-nav,.serial{font-size:12px;gap:8px}.reading-nav{top:62px}.serial{padding:10px}.reading-nav .return-spot-btn{padding:2px 8px}}
</style>
<style>
::highlight(tide-found){background:#ffe999;color:#131110}::highlight(tide-current){background:#b32822;color:white}
.prose-card .art-content.airy,.prose-card .art-content.airy p{line-height:2.35;letter-spacing:.04em}
</style>
