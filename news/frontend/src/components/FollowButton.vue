<script setup lang="ts">
import {computed} from 'vue'
import {newsSession,toggleTopic} from '../stores/session'
import {CHANNEL_LABELS} from '../api/client'
defineProps<{topic:string}>()
const following=computed(()=>newsSession.topics)
</script>
<template>
<button class="follow" :aria-label="(following.includes(topic)?'取消关注':'关注')+(CHANNEL_LABELS[topic]||topic)" :aria-pressed="following.includes(topic)" :disabled="newsSession.topicBusy" @click.stop="toggleTopic(topic)">{{ following.includes(topic)?'已关注':'＋ 关注' }}</button>
</template>
<style scoped>
.follow{padding:6px 13px;font-size:13px;border:1px solid #e74b45;color:#cd2926;border-radius:30px;background:#fff;cursor:pointer;font-weight:600;white-space:nowrap}
.follow:hover{background:#fff0ef}.follow[aria-pressed=true]{background:#f3f4f6;border-color:#e9e9eb;color:#5c626c}
</style>
