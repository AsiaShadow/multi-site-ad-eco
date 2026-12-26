<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'
import { CHANNEL_LABELS, newsApi, type Article } from '../api/client'
import NewsIcon from '../components/NewsIcon.vue'
import { newsSession, notify } from '../stores/session'

const items = ref<Article[]>([])
const loading = ref(false)

async function load() {
  if (newsSession.me.id <= 0) {
    items.value = []
    return
  }
  loading.value = true
  try {
    const res = await newsApi.listBookmarks()
    items.value = res.items
  } catch (e: any) {
    notify(e.message || '加载收藏失败', 'error')
  } finally {
    loading.value = false
  }
}

async function removeBookmark(a: Article, e: Event) {
  e.preventDefault()
  e.stopPropagation()
  try {
    await newsApi.toggleBookmark(a.id)
    items.value = items.value.filter((x) => x.id !== a.id)
    notify('已移出收藏夹', 'info')
  } catch (err: any) {
    notify(err.message || '操作失败', 'error')
  }
}

onMounted(load)
watch(() => newsSession.me.id, load)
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
    <div v-else-if="items.length === 0" class="card empty">
      <span class="empty-ico"><NewsIcon name="bookmark" :size="26" /></span>
      <h3>收藏夹还是空的</h3>
      <p>阅读文章时点击「收藏文章」即可添加到这里</p>
      <router-link to="/" class="btn btn-primary btn-sm">浏览头条报道</router-link>
    </div>
    <div v-else class="grid">
      <router-link v-for="a in items" :key="a.id" :to="`/article/${a.id}`" class="card item">
        <img :src="a.coverImage" :alt="a.title" />
        <div class="body">
          <div class="top-row">
            <span :class="['ch-badge', `ch-${a.channel}`]">{{ CHANNEL_LABELS[a.channel] }}</span>
            <button class="rm-btn" @click="removeBookmark(a, $event)">取消收藏</button>
          </div>
          <h3>{{ a.title }}</h3>
          <p>{{ a.summary }}</p>
        </div>
      </router-link>
    </div>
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
</style>
