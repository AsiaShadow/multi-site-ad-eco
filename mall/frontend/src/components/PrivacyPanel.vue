<script setup lang="ts">
import { onMounted, onUnmounted, shallowRef } from 'vue'
import { refreshMe } from '../stores/session'
import { bindPrivacy } from '../../../../common/privacy'
import { canRecommend } from '../stores/recommendation'
import AutoConsent from './AutoConsent.vue'
const mount = shallowRef<HTMLElement>()
let closePanel = () => {}
let cleanup: (() => void) | undefined
onMounted(() => {
  cleanup = bindPrivacy(refreshMe, (element,close) => {
    closePanel=close
    mount.value=element
  })
})
onUnmounted(() => cleanup?.())
</script>
<template>
  <Teleport v-if="canRecommend && mount" :to="mount">
    <AutoConsent @close="closePanel()" />
  </Teleport>
</template>
