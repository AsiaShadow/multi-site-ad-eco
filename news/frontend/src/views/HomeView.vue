<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { CHANNEL_LABELS as labels, newsApi, type Article } from '../api/client'
import { getLatestResumeMemory, getReadMemoryMap } from '../api/readMemory'
import AdSlotCard from '../components/AdSlotCard.vue'
import NewsIcon from '../components/NewsIcon.vue'
import FollowButton from '../components/FollowButton.vue'
import {newsSession as session,notify} from '../stores/session'

const route=useRoute()
const channel=computed(()=>String(route.query.channel||'all'))
const query=computed(()=>String(route.query.q||''))
const topic=computed(()=>String(route.query.topic||''))
const following=computed(()=>channel.value==='following')
const home=computed(()=>channel.value==='all'&&!query.value&&!topic.value)
const articles=ref<Article[]>([]),features=ref<Article[]>([]),hot=ref<Article[]>([])
const bookmarks=ref<number[]>([]),pending=ref<number[]>([])
const loading=ref(true),error=ref(''),index=ref(0),more=ref(8)
const day=new Intl.DateTimeFormat('zh-CN',{month:'long',day:'numeric',weekday:'long'}).format(new Date()).replace('星期','　星期')
const lead=computed(()=>features.value[index.value]||articles.value[0])
const popular=computed(()=>hot.value.filter(a=>a.id!==lead.value?.id).slice(0,5))
const topics=computed(()=>[...new Set(hot.value.map(a=>a.tagList[0]).filter(Boolean))].slice(0,6))
const localProgressMap=computed(()=>session.historyPaused?{}:getReadMemoryMap(session.me.id))
const resume=computed(()=>{
 if(session.historyPaused)return null
 const server=session.recentHistory.find(h=>h.available&&h.position>5&&h.position<96)
 if(server)return {id:server.id,title:server.title,position:server.position}
 const local=getLatestResumeMemory(session.me.id)
 return local?{id:local.id,title:local.title,position:local.pct}:null
})
function articleProgress(id:number):number{
 if(session.historyPaused)return 0
 const srv=session.recentHistory.find(h=>h.id===id&&h.available)?.position||0
 const loc=localProgressMap.value[id]?.pct||0
 return Math.max(srv,loc)
}
const heading=computed(()=>following.value?'我的关注':query.value?'“'+query.value+'” 的搜索结果':topic.value?'# '+topic.value:home.value?'最新报道':labels[channel.value])
const desks=computed(()=>['赛道实验室','听感研究所','街角暗房','山野备忘录'].map((title,i)=>({
 title,number:'0'+(i+1),size:articles.value.filter(a=>a.tagList.includes(title)).length
})).filter(x=>x.size))
const digest=ref<HTMLDialogElement>(),story=ref(0)
const briefing=computed(()=>Array.from(new Map([...features.value,...hot.value,...articles.value].map(a=>[a.id,a])).values()).slice(0,8))
function turn(delta:number){
 const n=briefing.value.length
 if(n)story.value=(story.value+n+delta)%n
}
watch(()=>route.fullPath,()=>digest.value?.close())
const unread=ref(false)
const personal=computed(()=>session.me.id>0 && session.historyPersonalized)
const forYou=computed(()=>personal.value&&route.query.sort==='personal')
watch(()=>session.me.id,()=>unread.value=false)
watch(()=>[route.fullPath,unread.value],()=>more.value=8)
const list=computed(()=>{
 const seen=new Set(session.recentHistory.map(x=>x.id))
 const rows=articles.value.filter(a=>{
   if(unread.value&&session.me.id&&seen.has(a.id))return false
   if(following.value)return [a.channel,...a.tagList].some(t=>session.topics.includes(t))
   if(topic.value)return a.tagList.includes(topic.value)
   return !home.value||a.id!==lead.value?.id
 })
 if(forYou.value){
   const recent=session.recentHistory.filter(h=>h.available&&h.position>=30).slice(0,12)
   const score=(a:Article)=>(seen.has(a.id)?-20:0)+([a.channel,...a.tagList].some(t=>session.topics.includes(t))?6:0)
     +recent.reduce((n,h,i)=>n+(h.category===a.channel?1/(1+i*.25):0),0)
   return rows.sort((a,b)=>score(b)-score(a))
 }
 return route.query.sort==='hot'?[...rows].sort((a,b)=>b.viewCount-a.viewCount):rows
})
const activeTopic=computed(()=>topic.value||(channel.value!=='all'&&!following.value?channel.value:''))
function advance(delta:number){index.value=(index.value+delta+features.value.length)%features.value.length}
function stamp(a:Article){return a.publishedAt?.slice(5,16).replace('-','月').replace(' ','日 ')}
function count(n:number){return n>=10000?(n/10000).toFixed(1)+' 万':n.toLocaleString()}
let seq=0
async function load(){
 const version=++seq
 error.value='';loading.value=true;more.value=8;index.value=0
 try{
   const res=await newsApi.listArticles({channel:following.value?'all':channel.value,q:query.value})
   if(version!==seq)return
   articles.value=res.items;hot.value=res.hot
   features.value=[...res.featured].sort((a,b)=>b.viewCount-a.viewCount)
 }catch(e:any){if(version===seq)error.value=e.message}
 finally{if(version===seq)loading.value=false}
}
watch(()=>[channel.value,query.value,topic.value],load,{immediate:true})
watch(()=>session.me.id,async uid=>{
 bookmarks.value=[]
 if(uid)try{const data=await newsApi.listBookmarks();if(uid===session.me.id)bookmarks.value=data.items.map(a=>a.id)}catch{notify('收藏夹暂时不可用','error')}
},{immediate:true})
async function collect(id:number){
 const uid=session.me.id
 if(!uid){session.authOpen=true;return}
 pending.value.push(id)
 try{
   const r=await newsApi.toggleBookmark(id)
   if(uid!==session.me.id)return
   bookmarks.value=bookmarks.value.filter(v=>v!==id)
   if(r.bookmarked)bookmarks.value.push(id)
   notify(r.bookmarked?'已加入收藏夹':'已移出收藏夹','success')
 }catch(e:any){notify(e.message,'error')}finally{pending.value=pending.value.filter(v=>v!==id)}
}
</script>
<template>
<div class="container news">
 <div v-if="loading" class="empty">正在加载报道…</div>
 <div v-else-if="error" class="empty" role="alert">{{error}}<button class="btn btn-primary" @click="load">重试</button></div>
 <template v-else>
 <div class="datebar">
  <span class="date">{{day}}</span>
  <button class="brief-open" v-if="home&&briefing.length" @click="story=0;digest?.showModal()"><NewsIcon name="clock" :size="14"/>要闻速览</button>
  <div class="topics"><b>热门话题</b><router-link v-for="t in topics" :key="t" :to="{path:'/',query:{topic:t}}"># {{t}}</router-link></div>
  <router-link v-if="session.me.role==='EDITOR'" class="desk" to="/editor">稿件管理 <NewsIcon name="arrow-right"/></router-link>
  <router-link v-else class="desk" to="/contribute">投稿创作 <NewsIcon name="arrow-right"/></router-link>
 </div>
 <dialog class="digest" aria-label="要闻速览" ref="digest" @keydown.left.prevent="turn(-1)" @keydown.right.prevent="turn(1)" @click.self="digest?.close()">
   <div v-if="home&&briefing.length" class="brief-wrap">
    <header><strong>潮汐 · 要闻速览</strong><span>{{story+1}} / {{briefing.length}}</span><button aria-label="关闭速览" @click="digest?.close()">×</button></header>
    <div class="brief-steps"><i v-for="(a,i) in briefing" :key="a.id" :class="{done:i<=story}"/></div>
    <article v-for="a in [briefing[story]]" :key="a.id" aria-live="polite">
     <img :src="a.coverImage" alt=""/>
     <small>{{labels[a.channel]}}　·　{{stamp(a)}}　·　全文 {{a.readMinutes}} 分钟</small>
     <h2>{{a.title}}</h2><p>{{a.summary}}</p>
    </article>
    <footer><button aria-label="上一条要闻" @click="turn(-1)">←</button><button aria-label="下一条要闻" @click="turn(1)">→</button>
      <router-link :to="'/article/'+briefing[story].id" @click="digest?.close()">阅读全文 <NewsIcon name="arrow-right"/></router-link>
    </footer>
   </div>
 </dialog>
 <section class="cover" v-if="home&&lead">
  <div class="spot" @keydown.left.prevent="advance(-1)" @keydown.right.prevent="advance(1)">
    <div class="photo">
      <router-link class="lead-main" :to="'/article/'+lead.id" :aria-label="lead.title"><img :key="lead.id" :src="lead.coverImage" :alt="lead.title" fetchpriority="high"/></router-link>
      <span class="ribbon">封面报道</span>
      <div class="slides" v-if="features.length>1">
       <button aria-label="上一条封面" @click="advance(-1)"><NewsIcon name="arrow-left" :size="19"/></button>
       <span>0{{index+1}} <i>/</i> 0{{features.length}}</span>
       <button aria-label="下一条封面" @click="advance(1)"><NewsIcon name="arrow-right" :size="19"/></button>
      </div>
    </div>
    <div class="by"><router-link :to="'/?channel='+lead.channel">{{labels[lead.channel]}}</router-link><span>{{lead.sourceName}}</span><span>{{stamp(lead)}}</span><span>{{lead.readMinutes}} 分钟阅读</span></div>
    <h1><router-link :to="'/article/'+lead.id">{{lead.title}}</router-link></h1>
    <p>{{lead.summary}}</p>
  </div>
  <aside class="popular">
    <div class="section-title"><h2>热读榜</h2><span>按阅读量排序</span></div>
    <router-link class="rank" v-for="(a,i) in popular" :key="a.id" :to="'/article/'+a.id">
      <i>{{i+1}}</i><div><h3>{{a.title}}</h3><small>{{labels[a.channel]}}　·　{{count(a.viewCount)}} 阅读</small></div>
      <img :src="popular.slice(0,i).some(r=>r.coverImage===a.coverImage) && a.channel==='outdoor' ? '/news/images/prod-4-tent.jpg' : a.coverImage" alt=""/>
    </router-link>
  </aside>
 </section>
 <nav class="desks" v-if="home&&desks.length" aria-label="图解专题">
   <router-link v-for="d in desks" :key="d.title" :to="{query:{topic:d.title}}">
    <i>{{d.number}}</i><div><strong>{{d.title}}</strong><small>图解专题 · {{d.size}} 篇</small></div><NewsIcon name="arrow-right"/>
   </router-link>
 </nav>
 <router-link v-if="resume&&!session.historyPaused" :to="'/article/'+resume.id+'?pos='+resume.position" class="resume resume-mobile">
   <span>继续阅读 · 上次读到 {{resume.position}}% <NewsIcon name="arrow-right" :size="14"/></span>
   <strong>{{resume.title}}</strong>
   <i :style="{width:resume.position+'%'}"></i>
 </router-link>
 <div class="columns">
  <section class="stream">
   <div class="section-title">
     <h2>{{heading}}</h2>
     <FollowButton v-if="activeTopic&&list.length" :topic="activeTopic"/>
     <div class="sort" v-if="list.length>1||forYou">
      <router-link :class="{chosen:route.query.sort!=='hot'&&!forYou}" :to="{query:{...route.query,sort:undefined}}">最新</router-link>
      <router-link :class="{chosen:route.query.sort==='hot'}" :to="{query:{...route.query,sort:'hot'}}">热门</router-link>
      <router-link v-if="personal" :class="{chosen:forYou}" :to="{query:{...route.query,sort:'personal'}}">推荐</router-link>
     </div>
   </div>
   <div v-if="session.me.id" class="reader-filter">
    <span>{{forYou?'优先展示关注话题和近期常读频道，同等条件下按时间排序':'共 '+list.length+' 篇报道'}}</span>
    <label><input v-model="unread" type="checkbox"/> 排除阅读历史</label>
   </div>
   <div v-if="following&&session.me.id" class="picks">
     <div v-for="t in session.topics" :key="t"><router-link :to="{path:'/',query:labels[t]?{channel:t}:{topic:t}}">{{labels[t]||'# '+t}}</router-link><FollowButton :topic="t"/></div>
   </div>
   <div class="empty" v-if="!list.length">
     <template v-if="unread"><h3>暂无更多报道</h3><button class="btn btn-outline" @click="unread=false">显示已读报道</button></template>
     <template v-else-if="following&&!session.me.id"><h3>登录后查看关注的报道</h3><button class="btn btn-primary" @click="session.authOpen=true">登录</button></template>
     <template v-else><h3>{{following?'关注频道或话题，在这里阅读更新':'没有匹配的公开报道'}}</h3><router-link class="btn btn-outline" to="/">浏览全部报道</router-link></template>
   </div>
   <template v-for="(a,i) in list.slice(0,more)" :key="a.id">
    <article class="feed-card">
     <router-link class="thumb" :to="articleProgress(a.id)>5&&articleProgress(a.id)<96?'/article/'+a.id+'?pos='+articleProgress(a.id):'/article/'+a.id">
      <img :src="a.coverImage" :alt="a.title" loading="lazy"/>
      <span v-if="articleProgress(a.id)>5&&articleProgress(a.id)<96" class="thumb-prog-badge">读到 {{articleProgress(a.id)}}%</span>
      <i v-if="articleProgress(a.id)>5" class="thumb-prog-bar" :style="{width:Math.min(100,articleProgress(a.id))+'%'}"></i>
     </router-link>
     <div class="copy">
      <div class="by"><router-link :to="'/?channel='+a.channel">{{labels[a.channel]}}</router-link><span>{{a.author}}</span><span>{{stamp(a)}}</span></div>
      <h3><router-link :to="articleProgress(a.id)>5&&articleProgress(a.id)<96?'/article/'+a.id+'?pos='+articleProgress(a.id):'/article/'+a.id">{{a.title}}</router-link></h3>
      <p>{{a.summary}}</p>
      <div class="meta"><span>{{a.readMinutes}} 分钟阅读　·　{{count(a.viewCount)}} 阅读</span>
       <button class="save" :disabled="pending.includes(a.id)" :aria-pressed="bookmarks.includes(a.id)" :aria-label="bookmarks.includes(a.id)?'取消收藏':'收藏报道'" @click="collect(a.id)"><NewsIcon :name="bookmarks.includes(a.id)?'bookmark-fill':'bookmark'" :size="18"/></button>
      </div>
     </div>
    </article>
    <AdSlotCard v-if="i===Math.min(1,list.length-1)" slot-name="NEWS_FEED" :context="a.channel" :refresh-key="channel+'-'+query+'-'+topic"/>
   </template>
   <button v-if="more<list.length" class="btn btn-outline expand" @click="more+=8">加载更多报道 · 还有 {{list.length-more}} 篇</button>
  </section>
  <aside class="side">
    <router-link v-if="resume&&!session.historyPaused" :to="'/article/'+resume.id+'?pos='+resume.position" class="resume">
     <span>继续阅读　{{resume.position}}% <NewsIcon name="arrow-right"/></span><strong>{{resume.title}}</strong>
     <i :style="{width:resume.position+'%'}"></i>
    </router-link>
    <section class="directory">
     <div class="section-title"><h2>关注频道</h2><router-link to="/?channel=following">我的关注 →</router-link></div>
     <div v-for="c in ['sports','camera','audio','outdoor']" :key="c" class="channel">
      <router-link :to="'/?channel='+c"><img :src="'/news/images/news-'+c+'.jpg'" alt=""/>{{labels[c]}}</router-link><FollowButton :topic="c"/>
     </div>
    </section>
  </aside>
 </div>
 </template>
</div>
</template>
<style scoped>
.news{--muted:#686e78;--rule:#e3e5e9}
.news img{object-fit:cover;display:block}
.news a:hover{color:var(--crimson)}
h1,h2,h3{color:#17191f;text-wrap:pretty}
button{cursor:pointer}
.datebar,.topics,.slides,.section-title,.by,.meta,.channel,.channel a,.picks,.picks>div,.desk{display:flex;align-items:center}
.datebar{padding:17px 0 20px;font-size:13px;color:var(--muted);gap:20px}
.date{flex:none;font-weight:600;border-right:1px solid #d6dade;padding-right:20px}
.topics{gap:22px;overflow:auto;scrollbar-width:none;white-space:nowrap}
.topics b{color:var(--crimson)}.desk{flex:none;margin-left:auto;color:var(--crimson);gap:6px}
.cover,.columns{display:grid;grid-template-columns:minmax(0,1.94fr) minmax(330px,1fr);gap:clamp(26px,3vw,52px);align-items:start}
.cover{margin-bottom:38px}
.photo{aspect-ratio:2.06;position:relative;isolation:isolate;border-radius:10px;overflow:hidden;background:#e4e7e9}
.lead-main,.photo img,.thumb img{width:100%;height:100%;display:block}
.photo img,.thumb img{transition:transform .45s}
.lead-main:hover img,.thumb:hover img{transform:scale(1.04)}
.ribbon{position:absolute;left:20px;top:20px;pointer-events:none;border-radius:4px;background:var(--crimson);color:white;padding:5px 13px;font-weight:bold;font-size:14px;letter-spacing:1.3px}
.slides{position:absolute;right:18px;bottom:16px;background:#090e1bbe;backdrop-filter:blur(10px);color:white;border-radius:24px;padding:2px 5px;font:600 13px/1 Arial;gap:7px}
.slides i{font-style:normal;color:#c3c8d1;margin:0 4px}
.slides button,.save{display:grid;place-items:center;color:inherit;background:none;border:0;width:34px;height:34px;border-radius:50%}
.slides button:hover{background:#ffffff30}
.by{font-size:13px;color:var(--muted);gap:14px;flex-wrap:wrap;line-height:1.4}
.by a{font-weight:700;color:var(--crimson);border-right:1px solid #d6dae2;padding-right:14px}
.spot .by{margin-top:19px;font-size:14px}
h1{font-size:clamp(26px,2.28vw,34px);line-height:1.39;letter-spacing:.02em;margin:9px 0 11px}
.spot p,.copy p{color:#575c65;font-size:16px;line-height:1.75;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden}
.section-title{min-height:44px;gap:15px;border-bottom:2px solid #191b21;padding-bottom:12px}
.section-title>span,.section-title>a,.sort{margin-left:auto;font-size:13px;color:var(--muted)}
h2{font-size:22px;line-height:1.35;overflow-wrap:anywhere;display:flex;gap:10px;align-items:center}
h2:before{content:'';width:5px;height:20px;flex:none;background:var(--crimson)}
.rank{display:grid;grid-template-columns:22px minmax(0,1fr) 26%;gap:11px;border-bottom:1px solid var(--rule);align-items:center;padding:17px 0}
.rank:last-child{border:0}
.rank h3{font-size:16px;color:inherit;line-height:1.55;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden}
.rank small{display:block;margin-top:6px;color:var(--muted);font-size:12px}
.rank img{width:100%;aspect-ratio:1.37;border-radius:6px}
.rank i{align-self:start;font:italic 800 26px/1 Arial;color:#9299a4}
.rank:nth-child(-n+4) i{color:var(--crimson)}
.sort{display:flex;gap:16px;white-space:nowrap;font-size:14px}.chosen{font-weight:bold;color:var(--crimson)}
.feed-card{display:grid;grid-template-columns:minmax(160px,29%) minmax(0,1fr);gap:22px;padding:24px 0;border-bottom:1px solid var(--rule)}
.thumb{position:relative;overflow:hidden;border-radius:8px;aspect-ratio:1.44}
.thumb-prog-badge{position:absolute;left:7px;bottom:8px;z-index:2;padding:2px 7px;border-radius:5px;background:rgba(19,21,27,.82);color:#fff;font-size:11px;font-weight:700;font-variant-numeric:tabular-nums}
.thumb-prog-bar{position:absolute;left:0;bottom:0;z-index:2;height:3px;background:var(--crimson)}
.resume-mobile{display:none}
.news a:focus-visible,.news button:focus-visible{outline:2px solid var(--crimson);outline-offset:2px}
.copy{display:flex;flex-direction:column;min-width:0}
.copy h3{font-size:20px;line-height:1.5;margin:7px 0}
.copy p{font-size:14px;line-height:1.65}
.meta{font-size:13px;margin-top:auto;color:var(--muted);justify-content:space-between}
.save:hover,.save[aria-pressed=true]{color:var(--crimson);background:#ffefee}
.expand{display:flex;margin:26px auto}
.channel{justify-content:space-between;gap:8px;padding:16px 0;border-bottom:1px solid var(--rule)}
.channel a{gap:14px;font-weight:bold}.channel img{height:46px;width:46px;border-radius:50%}
.resume{display:grid;gap:8px;background:#f5f6f8;padding:20px;position:relative;border-radius:7px;overflow:hidden;margin-bottom:28px}
.resume span{color:var(--crimson);font-size:13px;display:flex;align-items:center;gap:8px}
.resume i{position:absolute;bottom:0;height:3px;background:var(--crimson)}
.picks{gap:14px;flex-wrap:wrap}.picks>div{gap:10px;font-size:14px;padding:16px 0 0}
.empty{min-height:240px;display:grid;align-content:center;justify-items:center;text-align:center;gap:20px;color:var(--muted)}
@media(max-width:1080px){.rank{gap:7px;padding:13px 0}.rank h3{font-size:15px}.photo{aspect-ratio:1.72}.copy p{display:none}.thumb{aspect-ratio:1.35}.copy h3{font-size:18px}}
@media(max-width:860px){.cover,.columns{grid-template-columns:minmax(0,1fr)}.photo{aspect-ratio:1.95}.popular{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:0 22px}.popular .section-title{grid-column:1/-1}.rank:last-child{display:none}.cover{margin-bottom:25px}.datebar{gap:12px}.topics{gap:14px}.date{padding-right:12px}.resume-mobile{display:grid;margin:14px 0 18px;padding:14px 16px}.side .resume{display:none}}
@media(max-width:610px){
.datebar{padding:14px 0;font-size:12px}.date{display:none}
.photo{aspect-ratio:1.6}.ribbon{left:12px;top:12px;padding:4px 10px;font-size:12px}.slides{bottom:10px;right:10px;gap:2px;font-size:12px;padding:0 2px}
.spot .by{margin-top:13px}.by,.spot .by{font-size:12px;gap:8px}.by a{padding-right:8px}
h1{font-size:22px;letter-spacing:0;line-height:1.46;margin:9px 0}
.spot p{font-size:14px}
h2{font-size:19px}.section-title{min-height:0;padding-bottom:10px}
.popular{display:block}.rank{grid-template-columns:20px 1fr 25%;gap:9px;padding:13px 0}
.rank i{font-size:21px}.rank h3{font-size:15px;line-height:1.5}.rank small{font-size:11.5px}
.feed-card{grid-template-columns:minmax(0,1fr) 29%;gap:12px;padding:16px 0;align-items:center}
.thumb{order:2;aspect-ratio:1.2}.copy h3{font-size:16px;margin:6px 0 2px}
.copy .by span:last-child{display:none}.meta{font-size:12px}
}
.datebar .date{flex:none}.brief-open{flex:none;display:inline-flex;align-items:center;gap:5px;border-radius:20px;background:#fff0ed;border:1px solid #f3cfc9;color:#a4241b;font-weight:650;padding:6px 11px;cursor:pointer}
.brief-open:hover{background:#ffe1db}
.digest{padding:0;margin:auto;border:0;border-radius:19px;background:#fffefa;color:var(--ink);width:min(94vw,510px);max-height:92dvh;box-shadow:0 20px 75px #0004}
.digest::backdrop{background:#0b132084;backdrop-filter:blur(5px)}:global(body:has(.digest[open])){overflow:hidden}
.brief-wrap{padding:18px 24px 22px}.brief-wrap header,.brief-wrap footer,.brief-wrap a{display:flex;align-items:center;gap:10px}
.brief-wrap header strong{color:var(--crimson);margin-right:auto;letter-spacing:1px}.brief-wrap header span{font:600 13px system-ui;color:#6c7179}
.brief-wrap button{font-size:21px;width:40px;height:40px;border-radius:50%;border:1px solid #ddd;background:white;cursor:pointer}
.brief-steps{display:flex;gap:4px;margin:13px 0}.brief-steps i{flex:1;border-radius:5px;height:3px;background:#e4e2df}.brief-steps .done{background:var(--crimson)}
.brief-wrap article img{width:100%;aspect-ratio:2;object-fit:cover;border-radius:9px;margin-bottom:10px}.brief-wrap small,.brief-wrap p{color:#525965}
.brief-wrap h2{font-size:clamp(20px,3vw,25px);line-height:1.4;margin:10px 0}.brief-wrap p{font-size:15px;line-height:1.85}
.brief-wrap footer{margin-top:22px;padding-top:15px;border-top:1px solid #e6e1db}.brief-wrap a{border-radius:22px;padding:11px 17px;background:var(--crimson);color:white;margin-left:auto;font-weight:600}
@media(max-width:640px){.datebar{gap:10px}.brief-wrap{padding:16px}.topics{gap:12px;mask-image:linear-gradient(90deg,black 90%,transparent)}.slides button{min-width:36px;min-height:36px}}
</style>

<style scoped>
.rank img[src*="motion-"],.feed-card img[src*="motion-"]{object-position:right center}
.desks{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin:22px 0 30px}
.desks a{display:flex;align-items:center;gap:15px;padding:16px;color:#174737;background:#e5efeb;border-radius:10px;transition:box-shadow .18s}
.desks a:nth-child(2){background:#ebedfa;color:#364383}.desks a:nth-child(3){background:#faebde;color:#844126}.desks a:nth-child(4){background:#edf0df;color:#475525}
.desks a:hover{box-shadow:inset 0 0 0 1px currentColor}
.desks i{font:italic 32px Georgia;opacity:.6}.desks small{display:block;font-size:12px;margin-top:4px}.desks svg{margin-left:auto}
.reader-filter{display:flex;gap:12px;align-items:center;justify-content:space-between;color:#586575;font-size:13px;margin:12px 0}
.reader-filter label{white-space:nowrap;cursor:pointer}.reader-filter input{vertical-align:middle;accent-color:#1a6954}
@media(max-width:960px){.desks{grid-template-columns:repeat(2,1fr)}}
@media(max-width:600px){.desks{gap:8px;margin:14px 0}.desks a{padding:10px;gap:8px;font-size:14px}.desks i{font-size:22px}.desks svg{display:none}.stream .section-title{flex-wrap:wrap;gap:10px}}
</style>
