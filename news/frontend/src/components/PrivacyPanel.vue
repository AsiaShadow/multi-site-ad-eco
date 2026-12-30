<script setup lang="ts">
import { onMounted, onUnmounted } from 'vue'
import { refreshMe } from '../stores/session'
import { bindPrivacy } from '../../../../common/privacy'
let cleanup: (() => void) | undefined
onMounted(() => { cleanup = bindPrivacy(refreshMe) })
onUnmounted(() => cleanup?.())
</script>
<template><span hidden /></template>
