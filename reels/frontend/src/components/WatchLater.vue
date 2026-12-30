<script setup lang="ts">
import {ref} from 'vue'
import {reelsApi,type ShortVideo} from '../api/client'
import {reelsSession,notify} from '../stores/session'
import ReelIcon from './ReelIcon.vue'
const props=defineProps<{video:ShortVideo;label?:boolean}>()
const emit=defineEmits<{change:[value:boolean]}>()
const busy=ref(false)
async function save(){
  if(!reelsSession.me.id){reelsSession.authOpen=true;return}
  const video=props.video
  busy.value=true
  try {
    const res=await reelsApi.setLater(video.id,!video.later)
    video.later=res.later
    emit('change',res.later)
    notify(res.later?'已加入稍后观看':'已从稍后观看移除','success')
  }catch(e:any){notify(e.message,'error')}finally{busy.value=false}
}
</script>
<template><button type="button" class="later" :aria-pressed="!!video.later" :aria-label="video.later?'移出稍后观看':'加入稍后观看'" :title="video.later?'移出稍后观看':'加入稍后观看'" :disabled="busy" @click.stop="save"><ReelIcon :name="video.later?'check':'clock'" :size="18"/><span v-if="label">{{video.later?'已加入':'稍后看'}}</span></button></template>
<style scoped>.later{border:1px solid #ffffff30;border-radius:50%;background:#111319a6;backdrop-filter:blur(14px);color:white;cursor:pointer;display:inline-flex;justify-content:center;align-items:center;gap:6px;height:36px;min-width:36px;font-size:14px;font-weight:600}.later:hover{background:#42444b}.later[aria-pressed=true]{background:#d72f49}</style>
