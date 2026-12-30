<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { CHANNEL_LABELS, newsApi, type Article } from '../api/client'
import ReadingNav from '../components/ReadingNav.vue'
import FollowButton from '../components/FollowButton.vue'
import AdSlotCard from '../components/AdSlotCard.vue'
import NewsIcon from '../components/NewsIcon.vue'
import { newsSession, notify, recordArticleVisit, refreshHistorySummary } from '../stores/session'

type FontSizeKey = 'sm' | 'md' | 'lg'

const route = useRoute()
const article = ref<Article | null>(null)
const loading = ref(true)
const errorMsg = ref('')
const commentText = ref('')
const posting = ref(false)
const readProgress = ref(0)
const bookmarkBanner = ref(false)
const prose=ref<HTMLElement>()
const focused=ref(false)
let loadVersion=0
async function share(){
 try{await navigator.clipboard.writeText(location.href);notify('已复制报道链接','success')}
 catch{notify('请复制地址栏中的报道链接','info')}
}
function backTop(){window.scrollTo({top:0,behavior:'smooth'})}
let readTimer: number | null = null
let historyQualified = false
let lastSavedPct = -1
let activeEpoch = 0

function clearReadTimer() {
  if (readTimer !== null) {
    clearTimeout(readTimer)
    readTimer = null
  }
}

function flushReadingProgress(force = false) {
  if (!article.value || newsSession.me.id <= 0 || newsSession.historyPaused) return
  if (!historyQualified) return
  const pct = readProgress.value
  if (pct===lastSavedPct||(!force && Math.abs(pct - lastSavedPct) < 10 && pct < 95)) return
  lastSavedPct = pct
  recordArticleVisit(article.value.id,pct,activeEpoch).then(()=>{if(force&&activeEpoch===newsSession.historyEpoch)refreshHistorySummary()})
}

const savedFont = (localStorage.getItem('tidenews-font') as FontSizeKey) || 'md'
const fontSize = ref<FontSizeKey>(['sm', 'md', 'lg'].includes(savedFont) ? savedFont : 'md')

function setFont(size: FontSizeKey) {
  fontSize.value = size
  try {
    localStorage.setItem('tidenews-font', size)
  } catch {
    // ignore storage errors
  }
}

function readingLength(){
  if(!prose.value)return 0
  const bottom=prose.value.getBoundingClientRect().bottom+window.scrollY
  return Math.max(1,bottom-window.innerHeight+48)
}
function updateProgress(){
  if(!prose.value||loading.value||document.hidden)return
  readProgress.value=Math.min(100,Math.max(0,Math.round(100*window.scrollY/readingLength())))
  if(readProgress.value>=25&&!historyQualified){
    historyQualified=true
    flushReadingProgress(true)
  }else if(historyQualified)flushReadingProgress()
}
async function load(id:number){
  const version=++loadVersion
  clearReadTimer()
  flushReadingProgress(true)
  historyQualified=false
  lastSavedPct=-1
  readProgress.value=0
  activeEpoch=newsSession.historyEpoch
  loading.value=true
  article.value=null
  errorMsg.value=''
  bookmarkBanner.value=false
  commentText.value=''
  try{
    const result=await newsApi.getArticle(id)
    if(version!==loadVersion)return
    article.value=result
    loading.value=false
    await nextTick()
    if(version!==loadVersion)return
    const saved=newsSession.recentHistory.find(h=>h.id===id&&h.available)
    const pct=route.query.fromStart==='1'?0:Number(route.query.pos||saved?.position||0)
    if(pct>5&&pct<98){
      window.scrollTo({top:Math.round(pct*readingLength()/100),behavior:'instant'})
    }
    updateProgress()
    armTimer()
  }catch(e:any){if(version===loadVersion){errorMsg.value=e.message||'加载报道失败';loading.value=false}}
}
function armTimer(){
  clearReadTimer()
  if(document.hidden){flushReadingProgress(true);return}
  if(!article.value||!newsSession.me.id||newsSession.historyPaused||historyQualified)return
  readTimer=window.setTimeout(()=>{
    if(!document.hidden){historyQualified=true;flushReadingProgress(true)}
  },5000)
}

async function handleLike() {
  if (!article.value) return
  if (newsSession.me.id <= 0) {
    newsSession.authOpen = true
    notify('请先登录后再点赞', 'info')
    return
  }
  try {
    const res = await newsApi.toggleLike(article.value.id)
    article.value.liked = res.liked
    article.value.likeCount = res.likeCount
  } catch (e: any) {
    notify(e.message || '操作失败', 'error')
  }
}

async function handleBookmark() {
  if (!article.value) return
  if (newsSession.me.id <= 0) {
    newsSession.authOpen = true
    notify('请先登录后再收藏文章', 'info')
    return
  }
  try {
    const res = await newsApi.toggleBookmark(article.value.id)
    article.value.bookmarked = res.bookmarked
    bookmarkBanner.value = res.bookmarked
    notify(res.bookmarked ? '已加入我的收藏夹' : '已从收藏夹移除', res.bookmarked ? 'success' : 'info')
  } catch (e: any) {
    notify(e.message || '操作失败', 'error')
  }
}

async function submitComment() {
  if (!article.value || !commentText.value.trim()) return
  if (newsSession.me.id <= 0) {
    newsSession.authOpen = true
    notify('请先登录后再发表评论', 'info')
    return
  }
  posting.value = true
  try {
    const added = await newsApi.addComment(
      article.value.id,
      commentText.value.trim(),
      newsSession.me.username || '潮汐读者'
    )
    article.value.comments = [added, ...(article.value.comments || [])]
    commentText.value = ''
    notify('评论已发表', 'success')
  } catch (e: any) {
    notify(e.message || '发表失败', 'error')
  } finally {
    posting.value = false
  }
}

onMounted(()=>{
  window.addEventListener('scroll',updateProgress,{passive:true})
  window.addEventListener('resize',updateProgress)
  document.addEventListener('visibilitychange',armTimer)
})
onBeforeUnmount(()=>{
  loadVersion++
  clearReadTimer()
  flushReadingProgress(true)
  window.removeEventListener('scroll',updateProgress)
  window.removeEventListener('resize',updateProgress)
  document.removeEventListener('visibilitychange',armTimer)
})
watch(()=>[route.params.id,newsSession.loaded,newsSession.me.id],()=>{
  const id=Number(route.params.id)
  if(newsSession.loaded&&id>0)load(id)
},{immediate:true})
</script>

<template>
  <!-- 顶部实时阅读进度条 -->
  <div class="read-progress-track" aria-hidden="true">
    <div class="read-progress-bar" :style="{ width: readProgress + '%' }"></div>
  </div>

  <div :class="['container','article-page',{focus:focused}]">
    <div v-if="loading" class="card box">正在加载文章全文…</div>
    <div v-else-if="errorMsg || !article" class="card box">
      <NewsIcon name="alert" :size="26" />
      <p>{{ errorMsg || '文章不存在' }}</p>
      <router-link to="/" class="btn btn-primary btn-sm">返回头条首页</router-link>
    </div>

    <div v-else class="detail-wrap">
      <aside class="tools">
        <button class="btn" :aria-pressed="focused" @click="focused=!focused"><NewsIcon name="type"/> {{focused?'标准阅读':'专注阅读'}}</button>
        <button class="btn" :aria-pressed="!!article.bookmarked" @click="handleBookmark"><NewsIcon :name="article.bookmarked?'bookmark-fill':'bookmark'"/> {{article.bookmarked?'已收藏':'收藏'}}</button>
        <button class="btn" @click="share"><NewsIcon name="external"/>分享</button>
        <button class="btn" @click="backTop">回到顶部 ↑</button>
      </aside>
      <article class="card prose-card">
        <div class="article-topbar">
          <div class="crumb">
            <router-link to="/">潮汐资讯</router-link>
            <span>/</span>
            <router-link :to="'/?channel='+article.channel">{{CHANNEL_LABELS[article.channel]}}</router-link>
            <FollowButton :topic="article.channel"/>
          </div>

          <div class="reader-tools" aria-label="正文字号调节">
            <span class="rt-label"><NewsIcon name="type" :size="13" /> 字号</span>
            <div class="font-seg">
              <button :class="['f-btn', { active: fontSize === 'sm' }]" @click="setFont('sm')">小</button>
              <button :class="['f-btn', { active: fontSize === 'md' }]" @click="setFont('md')">标准</button>
              <button :class="['f-btn', { active: fontSize === 'lg' }]" @click="setFont('lg')">大</button>
            </div>
            <span class="pct-pill">已读 {{ readProgress }}%</span>
          </div>
        </div>

        <h1 class="art-title">{{ article.title }}</h1>
        <p class="art-summary">{{ article.summary }}</p>

        <div class="art-meta">
          <span><strong>{{ article.author }}</strong></span>
          <span>{{ article.sourceName }}</span>
          <time>{{article.publishedAt?.slice(0,16)}}</time>
          <span class="meta-i"><NewsIcon name="clock" :size="13" /> 约 {{ article.readMinutes }} 分钟</span>
          <span class="meta-i"><NewsIcon name="eye" :size="13" /> {{ article.viewCount.toLocaleString() }} 阅读</span>
        </div>

        <figure class="cover-fig">
          <img :src="article.coverImage" :alt="article.title" />
        </figure>

        <ReadingNav :key="article.id" :article="article" :prose="prose" @resize="updateProgress"/>
        <div ref="prose" :class="['art-content', `fs-${fontSize}`]" v-html="article.content"></div>

        <div class="tag-row">
          <router-link v-for="t in article.tagList" :key="t" class="tag" :to="{path:'/',query:{topic:t}}"># {{t}}</router-link>
        </div>

        <div v-if="bookmarkBanner" class="bm-feedback">
          <span><NewsIcon name="check" :size="14" /> 已保存至你的阅读收藏夹</span>
          <router-link to="/bookmarks" class="bm-link">查看收藏夹 →</router-link>
        </div>

        <div class="interact-bar">
          <button :class="['btn', article.liked ? 'btn-crimson' : 'btn-outline']" @click="handleLike">
            <NewsIcon :name="article.liked ? 'heart-fill' : 'heart'" :size="15" />
            <span>{{ article.liked ? '已赞' : '点赞' }} ({{ article.likeCount }})</span>
          </button>
          <button :class="['btn', article.bookmarked ? 'btn-primary' : 'btn-outline']" @click="handleBookmark">
            <NewsIcon :name="article.bookmarked ? 'bookmark-fill' : 'bookmark'" :size="15" />
            <span>{{ article.bookmarked ? '已收藏' : '收藏文章' }}</span>
          </button>
          <router-link to="/" class="btn btn-outline back-btn">
            <NewsIcon name="arrow-left" :size="14" />
            <span>返回头条</span>
          </router-link>
        </div>
      </article>

      <!-- 文末原生推广位 NEWS_BOTTOM -->
      <section class="bottom-ad-wrap">
        <AdSlotCard slot-name="NEWS_BOTTOM" :context="article.channel" :refresh-key="article.id" />
      </section>

      <!-- 评论区 -->
      <section class="card comment-sec">
        <h3><NewsIcon name="message" :size="17" /> 读者热议 ({{ article.comments?.length || 0 }})</h3>
        <form class="comment-form" @submit.prevent="submitComment">
          <textarea
            v-model="commentText"
            rows="3"
            placeholder="分享你对这篇报道的看法…"
          ></textarea>
          <div class="cf-foot">
            <span class="hint">{{ newsSession.me.id > 0 ? `以 ${newsSession.me.username} 身份发表` : '登录后可参与讨论' }}</span>
            <button type="submit" class="btn btn-primary btn-sm" :disabled="posting">
              {{ posting ? '发表中…' : '发表评论' }}
            </button>
          </div>
        </form>

        <div v-if="!article.comments || article.comments.length === 0" class="no-cmt">
          暂无评论，欢迎写下第一条观点
        </div>
        <div v-else class="cmt-list">
          <div v-for="c in article.comments" :key="c.id" class="cmt-item">
            <div class="cmt-head">
              <strong>{{ c.authorName }}</strong>
              <span>{{ c.createdAt }}</span>
            </div>
            <p>{{ c.content }}</p>
          </div>
        </div>
      </section>

      <!-- 延伸阅读 -->
      <section v-if="article.related && article.related.length > 0" class="related-sec">
        <h3>同频道延伸阅读</h3>
        <div class="rel-grid">
          <router-link v-for="r in article.related" :key="r.id" :to="`/article/${r.id}`" class="rel-card card">
            <img :src="r.coverImage" :alt="r.title" />
            <div class="rel-body">
              <h4>{{ r.title }}</h4>
              <span>{{ r.viewCount.toLocaleString() }} 阅读</span>
            </div>
          </router-link>
        </div>
      </section>
    </div>
  </div>
</template>

<style scoped>
.read-progress-track {
  position: fixed;
  left: 0;
  right: 0;
  top: 0;
  height: 3px;
  background: transparent;
  z-index: 60;
  pointer-events: none;
}
.read-progress-bar {
  height: 100%;
  background: var(--crimson);
  transition: width 0.1s linear;
}
.article-page { padding-top: 22px; }
.box { padding: 52px 20px; text-align: center; display: flex; flex-direction: column; align-items: center; gap: 12px; color: var(--ink-2); }
.detail-wrap { max-width: 840px; margin: 0 auto; display: flex; flex-direction: column; gap: 20px; }
.prose-card { padding: 34px 40px; }
.article-topbar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
  margin-bottom: 16px;
}
.crumb { display: flex; align-items: center; gap: 8px; font-size: 13px; color: var(--ink-3); }
.reader-tools { display: flex; align-items: center; gap: 8px; }
.rt-label { display: inline-flex; align-items: center; gap: 4px; font-size: 12px; color: var(--ink-3); }
.font-seg {
  display: inline-flex;
  background: var(--surface-soft);
  padding: 2px;
  border-radius: 8px;
}
.f-btn {
  border: none;
  background: transparent;
  padding: 3px 9px;
  border-radius: 6px;
  font-size: 12px;
  font-weight: 600;
  color: var(--ink-2);
  cursor: pointer;
}
.f-btn.active { background: #fff; color: var(--ink); box-shadow: var(--shadow-sm); }
.pct-pill { font-size: 11.5px; color: var(--ink-3); font-variant-numeric: tabular-nums; min-width: 58px; text-align: right; }

.art-title { font-family: var(--serif); font-size: clamp(24px, 3vw, 34px); line-height: 1.3; font-weight: 800; }
.art-summary {
  margin-top: 14px;
  padding: 14px 16px;
  border-left: 3px solid var(--crimson);
  background: var(--paper);
  font-size: 15px;
  color: var(--ink-2);
}
.art-meta {
  margin-top: 16px;
  display: flex;
  flex-wrap: wrap;
  gap: 14px;
  font-size: 13px;
  color: var(--ink-3);
  padding-bottom: 18px;
  border-bottom: 1px solid var(--border);
}
.meta-i { display: inline-flex; align-items: center; gap: 4px; }
.cover-fig { margin: 22px 0; border-radius: 12px; overflow: hidden; }
.cover-fig img { width: 100%; max-height: 440px; object-fit: cover; }
.art-content { color: #242429; transition: font-size 0.16s ease; }
.art-content.fs-sm { font-size: 15px; line-height: 1.85; }
.art-content.fs-md { font-size: 17px; line-height: 1.94; }
.art-content.fs-lg { font-size: 19.5px; line-height: 2.02; }
.art-content :deep(p) { margin-bottom: 18px; }
.tag-row { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 20px; }
.tag { font-size: 12px; color: var(--ink-2); background: var(--surface-soft); padding: 4px 10px; border-radius: 6px; }
.bm-feedback {
  margin-top: 16px;
  padding: 10px 14px;
  border-radius: 10px;
  background: #ecfdf5;
  border: 1px solid #a7f3d0;
  color: #047857;
  font-size: 13px;
  font-weight: 600;
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 10px;
}
.bm-link { text-decoration: underline; }
.interact-bar {
  margin-top: 22px;
  padding-top: 18px;
  border-top: 1px solid var(--border);
  display: flex;
  gap: 10px;
  flex-wrap: wrap;
}
.back-btn { margin-left: auto; }
.comment-sec { padding: 24px 28px; }
.comment-sec h3 { display: flex; align-items: center; gap: 8px; font-family: var(--serif); font-size: 18px; margin-bottom: 14px; }
.comment-form textarea {
  width: 100%;
  padding: 12px;
  border-radius: 10px;
  border: 1px solid var(--border-strong);
  font-size: 14px;
  resize: vertical;
}
.cf-foot { margin-top: 10px; display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px; }
.hint { font-size: 12px; color: var(--ink-3); }
.no-cmt { padding: 24px 0; text-align: center; font-size: 13px; color: var(--ink-3); }
.cmt-list { margin-top: 18px; display: flex; flex-direction: column; gap: 12px; }
.cmt-item { padding: 12px 14px; border-radius: 10px; background: var(--paper); }
.cmt-head { display: flex; justify-content: space-between; font-size: 12px; color: var(--ink-3); margin-bottom: 5px; }
.cmt-head strong { color: var(--ink); font-size: 13px; }
.cmt-item p { font-size: 14px; color: var(--ink-2); }

.related-sec h3 { font-family: var(--serif); font-size: 18px; margin-bottom: 12px; }
.rel-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; }
.rel-card { display: grid; grid-template-columns: 120px 1fr; gap: 12px; padding: 10px; align-items: center; transition: border-color 0.15s; }
.rel-card:hover { border-color: var(--border-strong); }
.rel-card img { width: 120px; height: 84px; border-radius: 8px; object-fit: cover; }
.rel-body h4 { font-size: 14px; font-weight: 700; line-height: 1.38; margin-bottom: 6px; }
.rel-body span { font-size: 11px; color: var(--ink-3); }

@media (max-width: 720px) {
  .prose-card { padding: 20px 16px; }
  .comment-sec { padding: 18px 16px; }
  .back-btn { margin-left: 0; }
  .rel-grid { grid-template-columns: 1fr; }
}

.article-page{padding-top:30px;--ink-3:#69717d}
.detail-wrap{position:relative;max-width:790px}
.prose-card{border:0;padding:0;box-shadow:none;background:transparent}
.tools{position:fixed;left:calc(50% - 548px);top:170px;display:flex;flex-direction:column;gap:12px;z-index:4}
.tools .btn{color:#4a505c;background:#f3f5f7;padding:12px 15px;border-radius:8px}
.tools .btn:hover,.tools .btn[aria-pressed=true]{color:var(--crimson);background:#ffedec}
.crumb{font-weight:600;color:var(--crimson);font-size:14px}.crumb span{color:#b7bbc1}
.art-title{font:800 clamp(26px,2.7vw,38px)/1.42 var(--font);letter-spacing:.01em}
.art-summary{font-size:17px;background:#f6f7f9;line-height:1.8;padding:15px 18px}
.art-meta{font-size:14px;gap:10px 20px;border-bottom:0;padding-bottom:0}
.cover-fig{aspect-ratio:1.98;border-radius:8px;margin:25px 0}.cover-fig img{height:100%;max-height:none}
.art-content.fs-md{font-size:18px;line-height:2}.art-content.fs-lg{font-size:21px;line-height:2}
.tag:hover{color:var(--crimson)}.focus .prose-card{background:#fbf7ed;padding:26px 34px;border-radius:12px}
.focus .art-content{font-family:var(--serif)}.focus .art-summary{background:transparent}
@media(max-width:1150px){
 .tools{position:static;flex-direction:row;justify-content:space-between;gap:4px}
 .tools .btn{font-size:13px;padding:9px 12px}
}
@media(max-width:610px){
 .article-page{padding-top:16px}.detail-wrap{gap:12px}.article-topbar{gap:10px;margin-bottom:10px}
 .tools .btn{padding:7px;font-size:12px}.tools .btn:last-child{display:none}
 .reader-tools{gap:5px}.art-title{font-size:24px;line-height:1.47}
 .art-summary{font-size:15px;padding:10px 12px}.art-meta{font-size:12px;gap:5px 10px}
 .cover-fig{aspect-ratio:1.6;margin:16px 0}
 .focus .prose-card{padding:12px}.art-content.fs-md{font-size:17px;line-height:1.9}
 .art-content.fs-lg{font-size:19px}.art-meta time{order:3}
}
</style>
