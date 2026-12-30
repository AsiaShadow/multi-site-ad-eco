<script setup lang="ts">
import { ref } from 'vue'
import { Search, X } from 'lucide-vue-next'
defineProps<{ placeholder: string }>()
const value = defineModel<string>({ required: true })
const input = ref<HTMLInputElement>()
function clear() {
  value.value = ''
  input.value?.focus()
}
</script>

<template>
  <div class="input search">
    <Search aria-hidden="true"/>
    <input ref="input" type="search" v-model="value" :placeholder="placeholder"
           :aria-label="placeholder" @keydown.esc.stop.prevent="clear"/>
    <button v-if="value" type="button" class="clear-filter" aria-label="清空搜索" @click="clear">
      <X :size="14" aria-hidden="true"/>
    </button>
  </div>
</template>

<style scoped>
input::-webkit-search-cancel-button { display: none }
.clear-filter { display: grid; place-items: center; flex: none; width: 22px; height: 22px; padding: 0; border: 0; border-radius: 50%; background: #edf1f6; color: #485669; cursor: pointer }
.clear-filter:hover { background: #dce7f6 }
.clear-filter svg { position: static; transform: none; width: 14px; height: 14px }
</style>
