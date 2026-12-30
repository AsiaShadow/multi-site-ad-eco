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
    | 'music'
    | 'arrow-right'
    | 'arrow-left'
    | 'user'
    | 'home'
    | 'film'
    | 'clock'
    | 'upload'
    | 'shield'
    | 'search'
    | 'trash'
    | 'eye-off'
    | 'bell'
    | 'maximize'
    | 'lock'
    | 'check-circle'
    | 'plus'
    | 'history'
    | 'theater'
    | 'flag'
    | 'more'
    | 'bar-chart'
    | 'skip-next'
    | 'users'
    | 'list'
    | 'chevron-down'
    | 'help'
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
    <template v-else-if="name === 'music'">
      <path d="M9 18V6l11-2v12" />
      <circle cx="6.5" cy="18" r="2.5" />
      <circle cx="17.5" cy="16" r="2.5" />
    </template>
    <template v-else-if="name === 'arrow-right'">
      <path d="M5 12h14m-6-6 6 6-6 6" />
    </template>
    <template v-else-if="name === 'arrow-left'">
      <path d="M19 12H5m6 6-6-6 6-6" />
    </template>
    <template v-else-if="name === 'user'">
      <circle cx="12" cy="8" r="4" />
      <path d="M4.5 20a7.5 7.5 0 0 1 15 0" />
    </template>
    <template v-else-if="name === 'home'">
      <path d="m3 10.5 9-7 9 7V20a1 1 0 0 1-1 1h-5.5v-6.5h-5V21H4a1 1 0 0 1-1-1v-9.5Z" />
    </template>
    <template v-else-if="name === 'film'">
      <rect x="4" y="3" width="16" height="18" rx="2.5" />
      <path d="m10 9 5 3-5 3V9Z" fill="currentColor" stroke="none" />
    </template>
    <template v-else-if="name === 'clock'">
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7.5V12l3 1.8" />
    </template>
    <template v-else-if="name === 'upload'">
      <path d="M12 16V4m0 0-4.5 4.5M12 4l4.5 4.5" />
      <path d="M4 17v2a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-2" />
    </template>
    <template v-else-if="name === 'shield'">
      <path d="M12 3 4.5 6v6c0 4.5 3.2 7.8 7.5 9 4.3-1.2 7.5-4.5 7.5-9V6L12 3Z" />
      <path d="m9 12 2 2 4-4" />
    </template>
    <template v-else-if="name === 'search'">
      <circle cx="11" cy="11" r="7.5" />
      <path d="m20 20-3.8-3.8" />
    </template>
    <template v-else-if="name === 'trash'">
      <path d="M4 7h16M10 11v6M14 11v6M6 7l1 13a1.5 1.5 0 0 0 1.5 1.5h7A1.5 1.5 0 0 0 17 20l1-13M9 7V4.5A1.5 1.5 0 0 1 10.5 3h3A1.5 1.5 0 0 1 15 4.5V7" />
    </template>
    <template v-else-if="name === 'eye-off'">
      <path d="M3 3l18 18M10.6 10.6a2 2 0 0 0 2.8 2.8" />
      <path d="M9.4 5.2A9.7 9.7 0 0 1 12 5c6 0 9.5 7 9.5 7a16 16 0 0 1-3.2 4.1M6.3 6.3A16 16 0 0 0 2.5 12s3.5 7 9.5 7a9.7 9.7 0 0 0 4-.8" />
    </template>
    <template v-else-if="name === 'bell'">
      <path d="M18 8a6 6 0 1 0-12 0c0 7-3 8.5-3 8.5h18S18 15 18 8Z" />
      <path d="M10.3 20a2 2 0 0 0 3.4 0" />
    </template>
    <template v-else-if="name === 'maximize'">
      <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
    </template>
    <template v-else-if="name === 'lock'">
      <rect x="5" y="11" width="14" height="9" rx="2" />
      <path d="M8 11V8a4 4 0 0 1 8 0v3" />
    </template>
    <template v-else-if="name === 'check-circle'">
      <circle cx="12" cy="12" r="9" />
      <path d="m8.5 12.5 2.4 2.4 4.8-5.2" />
    </template>
    <path v-else-if="name === 'history'" d="M3 4v5h5M3 9a9 9 0 1 1 0 6m9-8v5l3 2" />
    <path v-else-if="name === 'theater'" d="M2 5h20v14H2z M6 15h12" />
    <path v-else-if="name === 'flag'" d="M5 21V4c6-5 9 5 15 0v10c-6 5-9-5-15 0" />
    <path v-else-if="name === 'more'" stroke-width="3.2" d="M12 5h.01M12 12h.01M12 19h.01" />
    <template v-else-if="name === 'plus'">
      <path d="M12 5v14M5 12h14" />
    </template>
    <template v-else-if="name === 'bar-chart'">
      <path d="M4 20h16" />
      <rect x="6" y="11" width="3" height="6" rx="0.8" />
      <rect x="10.5" y="7" width="3" height="10" rx="0.8" />
      <rect x="15" y="4" width="3" height="13" rx="0.8" />
    </template>
    <template v-else-if="name === 'skip-next'">
      <path fill="currentColor" stroke="none" d="M5.5 6.2 14.5 12l-9 5.8V6.2Z" />
      <path d="M17.5 6v12" stroke-width="2.2" />
    </template>
    <template v-else-if="name === 'users'">
      <circle cx="9" cy="8.5" r="3.2" />
      <path d="M3.5 19a5.5 5.5 0 0 1 11 0" />
      <circle cx="16.8" cy="9.5" r="2.4" />
      <path d="M16.2 14.2a4.3 4.3 0 0 1 4.3 4.8" />
    </template>
    <template v-else-if="name === 'list'">
      <path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01" />
    </template>
    <template v-else-if="name === 'chevron-down'">
      <path d="m6 9 6 6 6-6" />
    </template>
    <template v-else-if="name === 'help'">
      <circle cx="12" cy="12" r="9" />
      <path d="M9.5 9.4a2.6 2.6 0 0 1 5 .9c0 1.6-2.5 2-2.5 3.4" />
      <path d="M12 17h.01" />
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
