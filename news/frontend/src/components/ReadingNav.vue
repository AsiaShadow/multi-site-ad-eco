<script setup lang="ts">
import {computed,ref,watch,onMounted,onBeforeUnmount,nextTick} from 'vue'
import {newsApi,type Article} from '../api/client'
const props=defineProps<{article:Article;prose?:HTMLElement}>()
const emit=defineEmits(['resize'])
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
 const node=blocks.value[i]
 if(node)window.scrollTo({top:node.getBoundingClientRect().top+scrollY-145,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'})
}
function escape(e:KeyboardEvent){if(e.key==='Escape')opened.value=false}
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
   <button :aria-expanded="opened" @click="opened=!opened">正文导航 · {{active+1}} / {{blocks.length}} {{opened?'▴':'▾'}}</button>
   <button :aria-pressed="airy" @click="spacing">{{airy?'标准行距':'宽松行距'}}</button>
   <button @click="jump(0)">正文开头 ↑</button>
   <nav v-if="opened" class="outline" aria-label="段落目录">
    <button v-for="(node,i) in blocks" :key="i" @click="jump(i)" :aria-current="active===i?'location':undefined"><b>{{String(i+1).padStart(2,'0')}}</b><span>{{node.textContent}}</span></button>
   </nav>
 </div>
</template>
<style scoped>
.serial,.reading-nav{display:flex;align-items:center;gap:16px;font-size:14px;line-height:1.5}
.serial{background:#f1f4f6;padding:11px 15px;border-radius:8px;margin:12px 0;color:#334b60}
.serial a:first-child,.reading-nav button:first-child{margin-right:auto;font-weight:650}
.serial a:hover{color:var(--crimson)}
.reading-nav{position:sticky;top:72px;z-index:3;border-block:1px solid #e7e5e1;background:#fffefbfa;padding:8px 0;margin:12px 0 24px}
.reading-nav button{border:0;cursor:pointer;background:none;color:#485060;padding:4px 0;font-size:inherit}
.reading-nav button:hover,.reading-nav [aria-current],.reading-nav [aria-pressed=true]{color:var(--crimson)}
.outline{position:absolute;top:100%;left:0;width:min(470px,100%);background:white;box-shadow:0 12px 40px #1a283622;padding:8px 18px;border-radius:0 0 12px 12px;max-height:45vh;overflow:auto}
.outline button{display:flex;width:100%;text-align:left;gap:16px;line-height:1.6;padding:10px 0;border-bottom:1px solid #eee}.outline b{color:#91847b}.outline span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
@media(max-width:640px){.reading-nav,.serial{font-size:12px;gap:8px}.reading-nav{top:62px}.serial{padding:10px}}
</style>
<style>
.prose-card .art-content.airy,.prose-card .art-content.airy p{line-height:2.35;letter-spacing:.04em}
</style>
