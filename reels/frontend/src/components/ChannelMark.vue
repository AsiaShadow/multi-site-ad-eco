<script setup lang="ts">
defineProps<{name:string;category:string}>()
</script>
<template><span :class="['monogram',category]" aria-hidden="true">{{ Array.from(name)[0]?.toUpperCase() }}</span></template>
<style scoped>
.monogram{--a:#f98f67;--b:#ad304d;display:inline-grid;place-items:center;color:white;border-radius:50%;width:36px;height:36px;flex:none;font-size:15px;font-weight:bold;background:linear-gradient(145deg,var(--a),var(--b));border:1px solid #ffffff26}
.camera{--a:#aca0ff;--b:#503bb3}.audio{--a:#ffaf48;--b:#b44222}.outdoor{--a:#48b79b;--b:#1a5e64}
</style>
