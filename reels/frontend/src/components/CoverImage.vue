<script setup lang="ts">
import { ref, watch } from 'vue'

const props = withDefaults(
  defineProps<{
    src: string
    alt?: string
    eager?: boolean
  }>(),
  {
    alt: '',
    eager: false
  }
)

const isPortrait = ref(false)

watch(
  () => props.src,
  () => {
    isPortrait.value = false
  }
)

function onLoad(e: Event) {
  const img = e.target as HTMLImageElement | null
  if (!img || !img.naturalWidth || !img.naturalHeight) return
  isPortrait.value = img.naturalHeight > img.naturalWidth * 1.06
}
</script>

<template>
  <div :class="['cover-box', { portrait: isPortrait }]">
    <img v-if="isPortrait" :src="src" alt="" aria-hidden="true" class="cover-bg" />
    <img
      :src="src"
      :alt="alt"
      :loading="eager ? 'eager' : 'lazy'"
      :fetchpriority="eager ? 'high' : undefined"
      class="cover-fg"
      @load="onLoad"
    />
  </div>
</template>

<style scoped>
.cover-box {
  position: relative;
  width: 100%;
  height: 100%;
  overflow: hidden;
  background: #14151b;
  isolation: isolate;
}
.cover-bg {
  position: absolute;
  inset: -14%;
  width: 128%;
  height: 128%;
  max-width: none;
  object-fit: cover;
  filter: blur(22px) brightness(0.46) saturate(1.25);
  z-index: 0;
  pointer-events: none;
}
.cover-fg {
  position: relative;
  z-index: 1;
  width: 100%;
  height: 100%;
  object-fit: cover;
  transition: transform 0.38s ease;
}
.cover-box.portrait .cover-fg {
  object-fit: contain;
}
</style>
