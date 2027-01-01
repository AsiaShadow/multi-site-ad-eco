<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { CHANNEL_LABELS, newsApi, type Article } from '../api/client'
import NewsIcon from '../components/NewsIcon.vue'
import { newsSession, notify } from '../stores/session'

const items = ref<Article[]>([])
const loading = ref(false)

const query = ref(''), channel = ref('all'), status = ref('all')
const error = ref(''), progressError = ref(false), removing = ref(0)
const positions = ref(new Map<number, number>())
let generation = 0
function clearFilters() {
  query.value = ''
  channel.value = status.value = 'all'
}
const stories = computed(() => items.value.map(article => {
  const position = positions.value.get(article.id)
  const done = position != null && position >= 95
  const resume = position != null && position > 5 && !done
  return { ...article, position, done, resume }
}))
const visible = computed(() => {
  const q = query.value.trim().toLowerCase()
  return stories.value.filter(a =>
    (channel.value === 'all' || a.channel === channel.value)
    && (status.value === 'all' || (status.value === 'resume' ? a.resume : a.done))
    && [a.title,a.author,a.summary].some(value => value?.toLowerCase().includes(q)))
})
async function load() {
  const token = ++generation
  items.value = []
  positions.value.clear()
  loading.value = progressError.value = false
  status.value = 'all'
  error.value = ''
  removing.value = 0
  if (newsSession.me.id <= 0) return
  loading.value = true
  try {
    const [list, history] = await Promise.allSettled([newsApi.listBookmarks(), newsApi.getHistory()])
    if (token !== generation) return
    if (list.status === 'rejected') throw list.reason
    items.value = list.value.items
    if (history.status === 'fulfilled') {
      for (const item of history.value.items) {
        if (item.available) positions.value.set(item.id, Math.max(0, Math.min(100, Math.round(item.position))))
      }
    } else progressError.value = true
  } catch {
    if (token === generation) error.value = '暂时无法读取收藏夹'
  } finally {
    if (token === generation) loading.value = false
  }
}
async function removeBookmark(a: Article) {
  if (removing.value) return
  const token = generation
  removing.value = a.id
  try {
    const result = await newsApi.toggleBookmark(a.id)
    if (token !== generation) return
    if (!result.bookmarked) {
      items.value = items.value.filter(x => x.id !== a.id)
      notify('已移出收藏夹', 'info')
    } else notify('收藏状态有变化，文章仍在收藏夹', 'info')
  } catch {
    if (token === generation) notify('操作失败，请重试', 'error')
  } finally {
    if (token === generation) removing.value = 0
  }
}
watch(() => newsSession.me.id, () => { clearFilters(); load() }, { immediate:true })
</script>

<template>
  <div class="container bm-page">
    <div class="head">
      <div>
        <h1>我的收藏夹</h1>
        <p>随时回看已收藏的深度报道与专题评测</p>
      </div>
      <router-link to="/" class="btn btn-outline btn-sm">返回头条</router-link>
    </div>

    <div v-if="newsSession.me.id <= 0" class="card empty">
      <span class="empty-ico"><NewsIcon name="bookmark" :size="26" /></span>
      <h3>登录后查看收藏文章</h3>
      <p>跨设备同步你的阅读列表</p>
      <button class="btn btn-primary btn-sm" @click="newsSession.authOpen = true">立即登录</button>
    </div>
    <div v-else-if="loading" class="card empty">加载中…</div>
    <div v-else-if="error" class="card empty" role="alert">{{error}}<button class="btn btn-outline" @click="load">重试</button></div>
    <div v-else-if="items.length === 0" class="card empty">
      <span class="empty-ico"><NewsIcon name="bookmark" :size="26" /></span>
      <h3>收藏夹还是空的</h3>
      <p>阅读文章时点击「收藏文章」即可添加到这里</p>
      <router-link to="/" class="btn btn-primary btn-sm">浏览头条报道</router-link>
    </div>
    <template v-else>
      <section class="card filters" aria-label="整理收藏">
        <input type="search" aria-label="搜索收藏文章" placeholder="搜索标题、作者或摘要" maxlength="100" v-model="query" @keydown.esc="query=''">
        <select v-model="channel" aria-label="收藏频道">
          <option v-for="(name,key) in CHANNEL_LABELS" :key="key" :value="key">{{key==='all'?'全部频道':name}}</option>
        </select>
        <div class="tabs">
          <button v-for="(label,key) in {all:'全部',resume:'接着读',done:'已读完'}" :key="key"
            :aria-pressed="status===key" :disabled="progressError && key!=='all'" @click="status=key">{{label}}</button>
          <small role="status">{{visible.length}} / {{items.length}} 篇</small>
        </div>
        <p v-if="progressError" role="alert">阅读进度暂不可用，收藏仍可浏览。<button :disabled="!!removing" @click="load">重试</button></p>
      </section>
      <div v-if="!visible.length" class="card empty"><h3>没有符合条件的收藏</h3><button class="btn btn-outline" @click="clearFilters">重置筛选</button></div>
      <div v-else class="grid">
        <article v-for="a in visible" :key="a.id" class="card item">
          <router-link :to="'/article/'+a.id+(a.resume?'?pos='+a.position:'')" class="story">
            <img :src="a.coverImage" alt="" loading="lazy">
            <div class="body">
              <div class="top-row"><span :class="['ch-badge', 'ch-'+a.channel]">{{CHANNEL_LABELS[a.channel]}}</span>
                <small>{{a.author}} · {{a.readMinutes}} 分钟</small></div>
              <h3>{{a.title}}</h3><p>{{a.summary}}</p>
            </div>
          </router-link>
          <div class="track" v-if="a.position != null"><i :style="{width:(a.done?100:a.position)+'%'}"></i></div>
          <footer>
            <router-link v-if="a.resume" class="resume" :to="'/article/'+a.id+'?pos='+a.position">继续阅读 {{a.position}}%</router-link>
            <span v-if="a.done">已读完</span>
            <router-link v-if="a.resume || a.done" :to="'/article/'+a.id+'?fromStart=1'">从头读</router-link>
            <router-link v-else :to="'/article/'+a.id">打开文章 →</router-link>
            <button class="rm-btn" :disabled="!!removing" @click="removeBookmark(a)">{{removing===a.id?'移除中…':'取消收藏'}}</button>
          </footer>
        </article>
      </div>
    </template>
  </div>
</template>

<style scoped>
.bm-page { padding-top: 24px; }
.head { display: flex; justify-content: space-between; align-items: center; gap: 12px; margin-bottom: 18px; flex-wrap: wrap; }
.head h1 { font-family: var(--serif); font-size: 24px; }
.head p { font-size: 13px; color: var(--ink-2); margin-top: 3px; }
.empty { padding: 52px 20px; text-align: center; display: flex; flex-direction: column; align-items: center; gap: 10px; color: var(--ink-2); }
.empty-ico { width: 56px; height: 56px; border-radius: 50%; background: var(--surface-soft); color: var(--ink-3); display: grid; place-items: center; }
.empty h3 { font-size: 16px; color: var(--ink); }
.empty p { font-size: 13px; color: var(--ink-3); }
.grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 16px; }
.item { overflow: hidden; transition: transform 0.16s, box-shadow 0.16s; }
.item:hover { transform: translateY(-2px); box-shadow: var(--shadow-md); }
.item img { width: 100%; aspect-ratio: 16 / 10; object-fit: cover; }
.body { padding: 14px; }
.top-row { display: flex; justify-content: space-between; align-items: center; }
.rm-btn { border: none; background: transparent; font-size: 12px; color: var(--ink-3); cursor: pointer; }
.rm-btn:hover { color: var(--crimson); }
.body h3 { font-family: var(--serif); font-size: 16px; margin: 8px 0 6px; }
.body p { font-size: 12.5px; color: var(--ink-2); display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
@media (max-width: 820px) { .grid { grid-template-columns: 1fr; } }
.filters{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:12px;padding:14px;margin-bottom:18px}
.filters input,.filters select{min-width:0;color:var(--ink);background:var(--surface-soft);padding:10px;border:1px solid var(--line);border-radius:8px;font:inherit;font-size:14px}
.tabs,.item footer{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.tabs,.filters p{grid-column:1/-1}
.tabs small,.rm-btn{margin-left:auto}
.filters button{padding:8px 12px;border-radius:20px;background:var(--surface-soft);border:0;color:var(--ink);cursor:pointer}
.filters button[aria-pressed=true]{color:white;background:var(--crimson)}
.filters button:disabled{opacity:.5;cursor:default}
.item{display:flex;flex-direction:column}
.story{display:block;flex:1;overflow-wrap:anywhere}
.top-row small,.tabs small,.item footer{color:var(--ink-2);font-size:12px}
.item footer{padding:7px 14px;gap:12px}
.item footer a,.rm-btn{padding:10px 0}
.item footer a:hover,.story:hover h3,.item .resume{color:var(--crimson)}
.track{height:3px;background:var(--surface-soft);margin:0 14px}
.track i{height:100%;background:var(--crimson);display:block}
@media(min-width:650px) and (max-width:980px){.grid{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media(max-width:480px){.filters{padding:10px;gap:10px}.item img{aspect-ratio:2.2}.tabs button{font-size:13px;padding:9px 10px}}
</style>
