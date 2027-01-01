<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { CHANNEL_LABELS, newsApi, type Article } from '../api/client'
import { getReadMemory, saveReadMemory } from '../api/readMemory'
import ReadingNav from '../components/ReadingNav.vue'
import FollowButton from '../components/FollowButton.vue'
import AdSlotCard from '../components/AdSlotCard.vue'
import NewsIcon from '../components/NewsIcon.vue'
import { newsSession, notify, recordArticleVisit, refreshHistorySummary } from '../stores/session'

type FontSizeKey = 'sm' | 'md' | 'lg'
type TypefaceKey = 'sans' | 'serif'
interface ReadingSpot {
  pct: number
  scrollY: number
}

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
const scrolledPastHeader=ref(false)
const resumeNoticePct=ref(0)
const returnSpot=ref<ReadingSpot | null>(null)
let pendingRestorePct=0
let userHasScrolledManually=false
let programmaticScrollUntil=0
let lastLocalSavedPct=-1
let loadVersion=0

const remainingMinutes = computed(() => {
  const total = article.value?.readMinutes || 0
  if (total <= 0) return 0
  if (readProgress.value >= 96) return 0
  return Math.max(1, Math.ceil((total * (100 - readProgress.value)) / 100))
})

function scrollBehavior(): ScrollBehavior {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth'
}

function captureReturnSpot() {
  if (window.scrollY > 260 && readProgress.value >= 12) {
    returnSpot.value = { pct: readProgress.value, scrollY: window.scrollY }
  }
}

function returnToLastSpot() {
  const spot = returnSpot.value
  if (!spot) return
  const targetY = spot.scrollY > 0 ? spot.scrollY : Math.round((spot.pct * readingLength()) / 100)
  programmaticScrollUntil = Date.now() + 700
  window.scrollTo({ top: targetY, behavior: scrollBehavior() })
  returnSpot.value = null
  resumeNoticePct.value = 0
}

function restartFromTop() {
  captureReturnSpot()
  resumeNoticePct.value = 0
  pendingRestorePct = 0
  programmaticScrollUntil = Date.now() + 700
  window.scrollTo({ top: 0, behavior: scrollBehavior() })
}

function onCoverLoaded() {
  if (pendingRestorePct > 5 && pendingRestorePct < 98 && !userHasScrolledManually && prose.value) {
    programmaticScrollUntil = Date.now() + 400
    window.scrollTo({ top: Math.round((pendingRestorePct * readingLength()) / 100), behavior: 'instant' })
    updateProgress()
  }
}

async function share(){
 try{await navigator.clipboard.writeText(location.href);notify('已复制报道链接','success')}
 catch{notify('请复制地址栏中的报道链接','info')}
}
function backTop(){
 captureReturnSpot()
 programmaticScrollUntil = Date.now() + 700
 window.scrollTo({top:0,behavior:scrollBehavior()})
}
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

function setting(key:string){
  try{return localStorage.getItem('tidenews-'+key)}catch{return null}
}
const savedFont = (setting('font') as FontSizeKey) || 'md'
const savedTypeface = (setting('typeface') as TypefaceKey) || 'sans'
const contrast=ref(setting('contrast')==='strong')
const typeface=ref<TypefaceKey>(savedTypeface === 'serif' ? 'serif' : 'sans')
function holdPosition(){
  const anchor=Array.from(prose.value?.children||[]).find(x=>x.getBoundingClientRect().bottom>100)
  const top=anchor?.getBoundingClientRect().top
  nextTick(()=>{
    if(anchor&&top!==undefined&&top<window.innerHeight)window.scrollBy({top:anchor.getBoundingClientRect().top-top,behavior:'instant'})
    updateProgress()
  })
}
function changeContrast(){
  holdPosition()
  contrast.value=!contrast.value
  try{localStorage.setItem('tidenews-contrast',contrast.value?'strong':'normal')}catch{}
}
function toggleTypeface(){
  holdPosition()
  typeface.value = typeface.value === 'serif' ? 'sans' : 'serif'
  try{localStorage.setItem('tidenews-typeface',typeface.value)}catch{}
}
const fontSize = ref<FontSizeKey>(['sm', 'md', 'lg'].includes(savedFont) ? savedFont : 'md')

function setFont(size: FontSizeKey) {
  holdPosition()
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
function persistLocalProgress(force = false) {
  if (!article.value || newsSession.historyPaused) return
  const pct = readProgress.value
  if (!force && Math.abs(pct - lastLocalSavedPct) < 4 && pct < 95) return
  if (pct < 4 && window.scrollY < 160) return
  lastLocalSavedPct = pct
  saveReadMemory(
    newsSession.me.id,
    {
      id: article.value.id,
      title: article.value.title,
      channel: article.value.channel,
      pct,
      scrollY: window.scrollY
    },
    newsSession.historyPaused
  )
}

function updateProgress(){
  if(!prose.value||loading.value||document.hidden)return
  if(Date.now()>programmaticScrollUntil){
    userHasScrolledManually=true
    pendingRestorePct=0
  }
  scrolledPastHeader.value=window.scrollY>220
  readProgress.value=Math.min(100,Math.max(0,Math.round(100*window.scrollY/readingLength())))
  if(returnSpot.value && Math.abs(window.scrollY - returnSpot.value.scrollY) < 120){
    returnSpot.value=null
  }
  persistLocalProgress()
  if(readProgress.value>=25&&!historyQualified){
    historyQualified=true
    flushReadingProgress(true)
  }else if(historyQualified)flushReadingProgress()
}
async function load(id:number){
  const version=++loadVersion
  clearReadTimer()
  flushReadingProgress(true)
  persistLocalProgress(true)
  historyQualified=false
  lastSavedPct=-1
  lastLocalSavedPct=-1
  readProgress.value=0
  scrolledPastHeader.value=false
  resumeNoticePct.value=0
  returnSpot.value=null
  pendingRestorePct=0
  userHasScrolledManually=false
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
    const localSaved=newsSession.historyPaused?null:getReadMemory(newsSession.me.id,id)
    const candidatePct=Math.max(Number(route.query.pos||0), saved?.position||0, localSaved?.pct||0)
    if(route.query.fromStart==='1'){
      if(candidatePct>5 && candidatePct<96){
        returnSpot.value={pct:candidatePct,scrollY:localSaved?.scrollY||0}
      }
    }else if(candidatePct>5&&candidatePct<98){
      pendingRestorePct=candidatePct
      programmaticScrollUntil=Date.now()+400
      const targetY=localSaved&&Math.abs(localSaved.pct-candidatePct)<=2&&localSaved.scrollY>120
        ? localSaved.scrollY
        : Math.round(candidatePct*readingLength()/100)
      window.scrollTo({top:targetY,behavior:'instant'})
      resumeNoticePct.value=candidatePct
    }
    updateProgress()
    armTimer()
  }catch(e:any){if(version===loadVersion){errorMsg.value=e.message||'加载报道失败';loading.value=false}}
}
function armTimer(){
  clearReadTimer()
  if(document.hidden){flushReadingProgress(true);persistLocalProgress(true);return}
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
  persistLocalProgress(true)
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
  <div
    class="read-progress-track"
    role="progressbar"
    aria-label="文章阅读进度"
    :aria-valuenow="readProgress"
    aria-valuemin="0"
    aria-valuemax="100"
  >
    <div class="read-progress-bar" :style="{ width: readProgress + '%' }"></div>
  </div>

  <div :class="['container','article-page',{focus:focused,contrast}]">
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
        <button v-if="returnSpot" class="btn return-rail-btn" @click="returnToLastSpot">返回 {{ returnSpot.pct }}%</button>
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

          <div class="reader-tools" aria-label="阅读样式">
            <span class="rt-label"><NewsIcon name="type" :size="13" /> 字号</span>
            <div class="font-seg">
              <button class="f-btn" :class="{active:fontSize==='sm'}" :aria-pressed="fontSize==='sm'" @click="setFont('sm')">小</button>
              <button class="f-btn" :class="{active:fontSize==='md'}" :aria-pressed="fontSize==='md'" @click="setFont('md')">标准</button>
              <button class="f-btn" :class="{active:fontSize==='lg'}" :aria-pressed="fontSize==='lg'" @click="setFont('lg')">大</button>
            </div>
            <button
              class="line-space"
              type="button"
              :aria-pressed="typeface === 'serif'"
              aria-label="切换正文衬线字体"
              @click="toggleTypeface"
            >
              {{ typeface === 'serif' ? '黑体' : '衬线' }}
            </button>
            <button class="line-space" type="button" :aria-pressed="contrast" @click="changeContrast" aria-label="增强正文对比度">高对比</button>
            <span class="pct-pill">
              已读 {{ readProgress }}%<template v-if="article.readMinutes"> · {{ readProgress >= 96 ? '已读完' : `约剩 ${remainingMinutes} 分钟` }}</template>
            </span>
          </div>
        </div>

        <div v-if="resumeNoticePct > 0" class="resume-banner" role="status" aria-live="polite">
          <div class="rb-copy">
            <NewsIcon name="clock" :size="14" />
            <span>已回到上次阅读位置（约 {{ resumeNoticePct }}%）</span>
          </div>
          <div class="rb-acts">
            <button type="button" class="rb-btn" @click="restartFromTop">从头阅读</button>
            <button type="button" class="rb-close" aria-label="关闭提示" @click="resumeNoticePct = 0">
              <NewsIcon name="close" :size="13" />
            </button>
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
          <img :src="article.coverImage" :alt="article.title" @load="onCoverLoaded" />
        </figure>

        <ReadingNav
          :key="article.id"
          :article="article"
          :prose="prose"
          :return-pct="returnSpot?.pct || 0"
          @resize="updateProgress"
          @before-jump="captureReturnSpot"
          @return-last="returnToLastSpot"
        />
        <div ref="prose" :class="['art-content', `fs-${fontSize}`, { serif: typeface === 'serif' }]" v-html="article.content"></div>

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

    <!-- 移动端底部轻量阅读进度与定位条 -->
    <div v-if="article && (scrolledPastHeader || returnSpot)" class="mob-read-bar" role="region" aria-label="移动端阅读控制">
      <div class="mob-read-prog">
        <span class="mob-pct">已读 {{ readProgress }}%</span>
        <span class="mob-bar-track"><i :style="{ width: readProgress + '%' }"></i></span>
      </div>
      <div class="mob-read-acts">
        <button v-if="returnSpot" type="button" class="mob-chip accent" @click="returnToLastSpot">
          返回 {{ returnSpot.pct }}%
        </button>
        <button v-else type="button" class="mob-chip" @click="backTop">回顶部 ↑</button>
        <button type="button" class="mob-chip" :aria-pressed="focused" @click="focused = !focused">
          {{ focused ? '标准' : '专注' }}
        </button>
        <button
          type="button"
          class="mob-chip"
          :aria-pressed="!!article.bookmarked"
          :aria-label="article.bookmarked ? '取消收藏' : '收藏'"
          @click="handleBookmark"
        >
          <NewsIcon :name="article.bookmarked ? 'bookmark-fill' : 'bookmark'" :size="14" />
        </button>
      </div>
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
.art-content { color: #242429; text-wrap: pretty; }
.art-content.serif { font-family: var(--serif); letter-spacing: 0.015em; }
.art-content.fs-sm { font-size: 15px; line-height: 1.85; }
.art-content.fs-md { font-size: 17px; line-height: 1.94; }
.art-content.fs-lg { font-size: 19.5px; line-height: 2.02; }
.art-content :deep(p) { margin-bottom: 1.15em; }
.art-content :deep(h2) { font-family: var(--serif); font-size: 1.28em; font-weight: 800; line-height: 1.4; color: var(--ink); margin: 1.8em 0 0.7em; padding-left: 11px; border-left: 3px solid var(--crimson); }
.art-content :deep(h3) { font-size: 1.12em; font-weight: 700; line-height: 1.45; color: var(--ink); margin: 1.45em 0 0.55em; }
.art-content :deep(blockquote) { margin: 1.3em 0; padding: 12px 16px; border-left: 3px solid #cbd5e1; background: #f8f9fb; color: var(--ink-2); border-radius: 0 8px 8px 0; }
.art-content :deep(ul), .art-content :deep(ol) { margin: 0 0 1.2em; padding-left: 1.4em; }
.art-content :deep(li) { margin-bottom: 0.45em; }
.art-content :deep(img) { max-width: 100%; height: auto; border-radius: 8px; margin: 1.1em 0; }
.art-content :deep(hr) { border: 0; border-top: 1px solid var(--border); margin: 1.8em 0; }

.resume-banner {
  margin: 0 0 14px;
  padding: 9px 12px;
  border-radius: 9px;
  background: #fff5f3;
  border: 1px solid #f4cbc5;
  color: #8f221b;
  font-size: 13px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}
.rb-copy { display: inline-flex; align-items: center; gap: 6px; font-weight: 600; }
.rb-acts { display: inline-flex; align-items: center; gap: 6px; margin-left: auto; }
.rb-btn {
  border: 1px solid #e6ada5;
  background: #fff;
  color: #9c211a;
  padding: 3px 10px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}
.rb-btn:hover { background: #ffe8e5; }
.rb-close {
  width: 24px;
  height: 24px;
  border: 0;
  background: transparent;
  color: #9c211a;
  border-radius: 50%;
  display: grid;
  place-items: center;
  cursor: pointer;
}
.rb-close:hover { background: rgba(156, 33, 26, 0.1); }
.return-rail-btn {
  color: var(--crimson) !important;
  background: #fff1ef !important;
  border: 1px solid #f4c6c0 !important;
}
.mob-read-bar { display: none; }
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
.tag:hover{color:var(--crimson)}.focus .prose-card{background:#fbf7ed;padding:26px 34px;border-radius:12px;--nav-surface:#fbf7edfa}
.focus .art-content{font-family:var(--serif)}.focus .art-summary{background:transparent}
.focus .art-content :deep(blockquote){background:#f3ede0;border-left-color:#d1b98f}
.f-btn:focus-visible,.line-space:focus-visible,.rb-btn:focus-visible,.rb-close:focus-visible,.mob-chip:focus-visible{outline:2px solid var(--crimson);outline-offset:2px}
@media(max-width:1150px){
 .tools{position:static;flex-direction:row;justify-content:space-between;gap:4px}
 .tools .btn{font-size:13px;padding:9px 12px}
}
@media(max-width:610px){
 .article-page{padding-top:16px;padding-bottom:72px}.detail-wrap{gap:12px}.article-topbar{gap:10px;margin-bottom:10px}
 .tools .btn{padding:7px;font-size:12px}.tools .btn:last-child{display:none}
 .reader-tools{gap:5px}.art-title{font-size:24px;line-height:1.47}
 .art-summary{font-size:15px;padding:10px 12px}.art-meta{font-size:12px;gap:5px 10px}
 .cover-fig{aspect-ratio:1.6;margin:16px 0}
 .focus .prose-card{padding:12px}.art-content.fs-md{font-size:17px;line-height:1.9}
 .art-content.fs-lg{font-size:19px}.art-meta time{order:3}
 .mob-read-bar{
  position:fixed;
  left:10px;
  right:10px;
  bottom:max(10px, env(safe-area-inset-bottom));
  z-index:45;
  display:flex;
  align-items:center;
  justify-content:space-between;
  gap:8px;
  padding:8px 11px;
  border-radius:12px;
  background:rgba(255,255,255,0.96);
  border:1px solid var(--border-strong);
  box-shadow:0 10px 28px rgba(16,24,40,0.16);
  backdrop-filter:blur(10px);
 }
 .mob-read-prog{display:flex;align-items:center;gap:7px;min-width:0;flex:1}
 .mob-pct{font-size:11.5px;font-weight:700;color:var(--ink);font-variant-numeric:tabular-nums;white-space:nowrap}
 .mob-bar-track{flex:1;max-width:72px;height:4px;border-radius:999px;background:var(--surface-soft);overflow:hidden}
 .mob-bar-track i{display:block;height:100%;background:var(--crimson)}
 .mob-read-acts{display:flex;align-items:center;gap:5px;flex-shrink:0}
 .mob-chip{
  height:28px;
  padding:0 9px;
  border-radius:999px;
  border:1px solid var(--border);
  background:#fff;
  color:var(--ink-2);
  font-size:11.5px;
  font-weight:600;
  display:inline-flex;
  align-items:center;
  justify-content:center;
  cursor:pointer;
  white-space:nowrap;
 }
 .mob-chip.accent,.mob-chip[aria-pressed=true]{background:#fff1ef;color:var(--crimson);border-color:#f4c6c0}
}
.reader-tools{flex-wrap:wrap}
.line-space{min-height:32px;padding:4px 10px;border-radius:8px;border:1px solid #dfe1e5;background:white;color:#445268;font-size:13px;cursor:pointer}
.line-space[aria-pressed=true]{background:#fff3f0;color:#9c211a;border-color:#e1b6b1}
.contrast .art-content,.contrast .art-content :deep(p){color:#030712;font-weight:550}
.contrast .art-summary,.contrast .art-meta,.contrast .art-meta strong{color:#101827}
.contrast .art-content :deep(a){text-decoration:underline;color:#782425}
.art-content{transition:none}
@media(max-width:600px){.reader-tools{width:100%;row-gap:8px}.reader-tools .rt-label{display:none}.reader-tools .pct-pill{margin-left:auto}}
</style>
