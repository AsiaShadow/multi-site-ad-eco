<script setup lang="ts">
defineProps<{
  name:
    | 'play'
    | 'pause'
    | 'volume-on'
    | 'volume-off'
    | 'heart'
    | 'heart-fill'
    | 'comment'
    | 'bookmark'
    | 'bookmark-fill'
    | 'share'
    | 'refresh'
    | 'up'
    | 'down'
    | 'keyboard'
    | 'close'
    | 'sparkles'
    | 'check'
    | 'alert'
    | 'bag'
    | 'newspaper'
    | 'chart'
    | 'music'
    | 'arrow-right'
    | 'user'
  size?: number
}>()
</script>

<template>
  <svg
    :width="size || 16"
    :height="size || 16"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.8"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
    class="r-ico"
  >
    <template v-if="name === 'play'">
      <path fill="currentColor" stroke="none" d="M7.5 5.2 19 12 7.5 18.8V5.2Z" />
    </template>
    <template v-else-if="name === 'pause'">
      <rect x="6" y="5" width="4" height="14" rx="1" fill="currentColor" stroke="none" />
      <rect x="14" y="5" width="4" height="14" rx="1" fill="currentColor" stroke="none" />
    </template>
    <template v-else-if="name === 'volume-on'">
      <path d="M11 5 6 9H3v6h3l5 4V5Z" />
      <path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12" />
    </template>
    <template v-else-if="name === 'volume-off'">
      <path d="M11 5 6 9H3v6h3l5 4V5Z" />
      <path d="m22 9-6 6M16 9l6 6" />
    </template>
    <template v-else-if="name === 'heart'">
      <path d="M19.5 12.6 12 20l-7.5-7.4a5 5 0 0 1 7.5-6.6 5 5 0 0 1 7.5 6.6Z" />
    </template>
    <template v-else-if="name === 'heart-fill'">
      <path fill="currentColor" d="M19.5 12.6 12 20l-7.5-7.4a5 5 0 0 1 7.5-6.6 5 5 0 0 1 7.5 6.6Z" />
    </template>
    <template v-else-if="name === 'comment'">
      <path d="M20 12a7.5 7.5 0 0 1-7.5 7.5c-1.3 0-2.5-.3-3.6-.9L4 20l1.4-4.5A7.5 7.5 0 1 1 20 12Z" />
    </template>
    <template v-else-if="name === 'bookmark'">
      <path d="M6 4.5A1.5 1.5 0 0 1 7.5 3h9A1.5 1.5 0 0 1 18 4.5V21l-6-3.8L6 21V4.5Z" />
    </template>
    <template v-else-if="name === 'bookmark-fill'">
      <path fill="currentColor" d="M6 4.5A1.5 1.5 0 0 1 7.5 3h9A1.5 1.5 0 0 1 18 4.5V21l-6-3.8L6 21V4.5Z" />
    </template>
    <template v-else-if="name === 'share'">
      <path d="M14 5l6 6-6 6" />
      <path d="M20 11H9a5 5 0 0 0-5 5v3" />
    </template>
    <template v-else-if="name === 'refresh'">
      <path d="M20 11a8 8 0 1 0 2 5.3" />
      <path d="M20 4v7h-7" />
    </template>
    <template v-else-if="name === 'up'">
      <path d="m6 15 6-6 6 6" />
    </template>
    <template v-else-if="name === 'down'">
      <path d="m6 9 6 6 6-6" />
    </template>
    <template v-else-if="name === 'keyboard'">
      <rect x="2.5" y="6" width="19" height="12" rx="2.5" />
      <path d="M6.5 10h.01M10 10h.01M14 10h.01M17.5 10h.01M7.5 14h9" />
    </template>
    <template v-else-if="name === 'close'">
      <path d="M18 6 6 18M6 6l12 12" />
    </template>
    <template v-else-if="name === 'sparkles'">
      <path d="m12 3 1.7 4.8L18.5 9.5l-4.8 1.7L12 16l-1.7-4.8L5.5 9.5l4.8-1.7L12 3Z" />
      <path d="M19 15v4M17 17h4" />
    </template>
    <template v-else-if="name === 'check'">
      <path d="m5 12.5 4.5 4.5L19 7.5" />
    </template>
    <template v-else-if="name === 'alert'">
      <circle cx="12" cy="12" r="9" />
      <path d="M12 8v4.5M12 16h.01" />
    </template>
    <template v-else-if="name === 'bag'">
      <path d="M6 8h12l-1 12.5a1.5 1.5 0 0 1-1.5 1.5h-7A1.5 1.5 0 0 1 7 20.5L6 8Z" />
      <path d="M9 8V6a3 3 0 0 1 6 0v2" />
    </template>
    <template v-else-if="name === 'newspaper'">
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M7 8h10M7 12h6M7 16h8" />
    </template>
    <template v-else-if="name === 'chart'">
      <path d="M4 19h16M7 16v-5M12 16V7M17 16v-8" />
    </template>
    <template v-else-if="name === 'music'">
      <path d="M9 18V6l11-2v12" />
      <circle cx="6.5" cy="18" r="2.5" />
      <circle cx="17.5" cy="16" r="2.5" />
    </template>
    <template v-else-if="name === 'arrow-right'">
      <path d="M5 12h14m-6-6 6 6-6 6" />
    </template>
    <template v-else-if="name === 'user'">
      <circle cx="12" cy="8" r="4" />
      <path d="M4.5 20a7.5 7.5 0 0 1 15 0" />
    </template>
  </svg>
</template>

<style scoped>
.r-ico {
  display: inline-block;
  flex-shrink: 0;
  vertical-align: middle;
}
</style>
