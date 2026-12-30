<script setup lang="ts">
import {ref} from 'vue'
import {reelsApi,type ShortVideo} from '../api/client'
import {reelsSession,notify} from '../stores/session'
import ReelIcon from './ReelIcon.vue'
const props=defineProps<{video:ShortVideo}>()
const dialog=ref<HTMLDialogElement>(), reason=ref(''),busy=ref(false),error=ref('')
function open(){
  if(!reelsSession.me.id){reelsSession.authOpen=true;return}
  error.value=''
  dialog.value?.showModal()
}
async function send(){
  if(!reason.value.trim()||busy.value)return
  busy.value=true
  try{
    await reelsApi.report(props.video.id,reason.value.trim())
    dialog.value?.close()
    reason.value=''
    notify('举报已提交给平台审核员','success')
  }catch(e:any){error.value=e.message}finally{busy.value=false}
}
</script>
<template>
  <button v-if="reelsSession.me.role!=='ADMIN'" type="button" class="btn btn-glass btn-sm" @click="open"><ReelIcon name="flag" :size="15"/>举报</button>
  <Teleport to="body"><dialog ref="dialog" aria-label="举报视频">
    <form @submit.prevent="send">
      <h3>举报视频</h3><p>{{video.title}}</p>
      <textarea autofocus aria-label="举报原因" class="textarea" rows="4" required maxlength="300" placeholder="请描述具体问题和出现的时间点" v-model="reason"></textarea>
      <p v-if="error" role="alert">{{error}}</p>
      <footer><button class="btn btn-glass" type="button" @click="dialog?.close()">取消</button><button class="btn btn-rose" :disabled="busy||!reason.trim()">提交举报</button></footer>
    </form>
  </dialog></Teleport>
</template>
<style scoped>
dialog{margin:auto;width:min(420px,92vw);padding:24px;background:#1a1b21;color:white;border:1px solid var(--border-strong);border-radius:18px}
dialog::backdrop{background:#07080bba;backdrop-filter:blur(6px)}
p{margin:12px 0 18px;font-size:14px;line-height:1.55;color:#c6c6cf;overflow-wrap:anywhere}
p[role=alert]{color:#ff8899}footer{display:flex;gap:10px;justify-content:flex-end;margin-top:18px}
</style>
