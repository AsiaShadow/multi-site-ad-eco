<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'
import { api, CATEGORY_LABELS, type Product } from '../api/client'
import Icon from '../components/Icon.vue'
import { notify, session } from '../stores/session'

const items = ref<Product[]>([])
const loading = ref(false)

async function load() {
  if (session.me.id <= 0) {
    items.value = []
    return
  }
  loading.value = true
  try {
    items.value = await api.listFavorites()
  } catch (e: any) {
    notify(e.message || '加载收藏失败', 'error')
  } finally {
    loading.value = false
  }
}

async function removeFav(p: Product) {
  try {
    await api.toggleFavorite(p.id)
    items.value = items.value.filter((i) => i.id !== p.id)
    notify('已移出收藏', 'info')
  } catch (e: any) {
    notify(e.message || '操作失败', 'error')
  }
}

onMounted(load)
watch(() => session.me.id, load)
</script>

<template>
  <div class="container fav-page">
    <div class="page-head">
      <div>
        <h1>我的收藏</h1>
        <p>随时查看已收藏的精选装备与价格变动</p>
      </div>
      <router-link to="/" class="btn btn-outline btn-sm">继续浏览</router-link>
    </div>

    <div v-if="session.me.id <= 0" class="card empty">
      <span class="empty-ico"><Icon name="heart" :size="26" /></span>
      <h3>登录后查看我的收藏</h3>
      <p>跨设备同步保存心仪商品</p>
      <button class="btn btn-primary btn-sm" @click="session.authOpen = true">立即登录</button>
    </div>

    <div v-else-if="loading" class="card empty">加载收藏中…</div>

    <div v-else-if="items.length === 0" class="card empty">
      <span class="empty-ico"><Icon name="heart" :size="26" /></span>
      <h3>收藏夹暂无商品</h3>
      <p>在商品卡片或详情页点击心形图标即可加入收藏</p>
      <router-link to="/" class="btn btn-primary btn-sm">前往首页</router-link>
    </div>

    <div v-else class="fav-grid">
      <div v-for="p in items" :key="p.id" class="fav-card card">
        <router-link :to="`/product/${p.id}`" class="thumb-link">
          <img :src="p.coverImage" :alt="p.title" />
        </router-link>
        <div class="fav-body">
          <span :class="['badge', `badge-${p.category}`]">{{ CATEGORY_LABELS[p.category] }}</span>
          <router-link :to="`/product/${p.id}`" class="fav-title">{{ p.title }}</router-link>
          <div class="fav-foot">
            <strong>¥{{ p.price.toLocaleString('zh-CN') }}</strong>
            <button class="btn btn-ghost btn-sm" @click="removeFav(p)">
              <Icon name="trash" :size="14" /> 移除
            </button>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.fav-page { padding-top: 24px; }
.page-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 14px;
  margin-bottom: 20px;
  flex-wrap: wrap;
}
.page-head h1 { font-size: 24px; font-weight: 800; }
.page-head p { font-size: 13px; color: var(--ink-2); margin-top: 3px; }
.empty {
  padding: 56px 20px;
  text-align: center;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  color: var(--ink-2);
}
.empty-ico {
  width: 56px;
  height: 56px;
  border-radius: 50%;
  background: var(--surface-soft);
  color: var(--ink-3);
  display: grid;
  place-items: center;
}
.empty h3 { font-size: 16px; color: var(--ink); }
.empty p { font-size: 13px; color: var(--ink-3); }
.fav-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 16px; }
.fav-card { overflow: hidden; display: flex; flex-direction: column; }
.thumb-link { aspect-ratio: 4 / 3; overflow: hidden; background: var(--surface-soft); }
.thumb-link img { width: 100%; height: 100%; object-fit: cover; }
.fav-body { padding: 14px; display: flex; flex-direction: column; gap: 8px; flex: 1; }
.fav-title { font-size: 14.5px; font-weight: 700; }
.fav-foot { margin-top: auto; display: flex; justify-content: space-between; align-items: center; }
.fav-foot strong { color: var(--accent); font-size: 18px; }
@media (max-width: 900px) { .fav-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 520px) { .fav-grid { grid-template-columns: 1fr; } }
</style>
