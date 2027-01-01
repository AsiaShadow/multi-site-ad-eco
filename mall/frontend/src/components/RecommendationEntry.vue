<script setup lang="ts">
import Icon from './Icon.vue'
import { openPrivacyPanel } from '../stores/session'
import { canRecommend } from '../stores/recommendation'

defineProps<{compact?:boolean}>()
</script>

<template>
  <button v-if="canRecommend" data-auto-entry type="button" class="recommend-entry" :class="{compact}"
          aria-haspopup="dialog" @click="openPrivacyPanel">
    <span class="mark"><Icon name="shield" :size="18" /></span>
    <span class="message">
      <strong>合作网站广告推荐</strong>
      <span>{{ compact ? '选择网站后，浏览商品就能更新推荐' : '在商城授权一次，之后浏览商品时自动更新推荐，无需绑定账号' }}</span>
    </span>
    <span class="action">管理授权 <Icon name="arrow-right" :size="14" /></span>
  </button>
</template>

<style scoped>
.recommend-entry {
  width:100%; display:flex; align-items:center; gap:12px; text-align:left;
  background:#f1f7f3; border:1px solid #dce9df; border-radius:14px;
  color:#1d4b3c; padding:11px 17px; cursor:pointer; margin-top:10px;
  transition:border-color .16s, background-color .16s;
}
.recommend-entry:hover { border-color:#8eb5a2; background:#ecf5ef }
.mark { flex:none; display:grid; place-items:center; width:32px; height:32px; background:#deeee5; border-radius:50% }
.message { display:flex; flex:1; flex-wrap:wrap; align-items:baseline; gap:2px 13px; font-size:13px; line-height:1.5; color:#486457 }
.message strong { font-size:14px; color:#173f31 }
.action { flex:none; display:flex; align-items:center; gap:5px; font-size:13px; font-weight:650 }
.compact { padding:10px 13px; margin:14px 0 0; gap:10px }
.compact .message { display:grid; font-size:12px }
.compact .message strong { font-size:13px }
@media(max-width:600px){
  .recommend-entry { padding:10px 12px; gap:9px }
  .message { display:grid; font-size:12px }
  .message strong { font-size:13px }
  .mark { width:28px; height:28px }
  .action { font-size:12px }
}
@media(max-width:375px){ .mark { display:none } }
</style>
