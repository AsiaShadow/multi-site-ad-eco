<script setup lang="ts">
import {ref,watch} from 'vue'
import {newsApi,CHANNEL_LABELS} from '../api/client'
import {newsSession,refreshHistorySummary,notify} from '../stores/session'
const items=ref<Awaited<ReturnType<typeof newsApi.editor>>['items']>([])
const busy=ref(false),confirmId=ref(0),err=ref('')
async function load(data?:{id:number;withdrawn:boolean}){
  err.value='';busy.value=true
  try{
    items.value=(await newsApi.editor(data)).items
    confirmId.value=0
    if(data){notify(data.withdrawn?'报道已撤回':'报道已恢复','success');await refreshHistorySummary()}
  }catch(e:any){err.value=e.message}finally{busy.value=false}
}
watch(()=>newsSession.me.role,r=>{items.value=[];if(r==='EDITOR')load()},{immediate:true})
</script>
<template><section class="container desk">
  <h1>稿件管理</h1>
  <p v-if="newsSession.me.role!=='EDITOR'">仅供本报编辑使用</p>
  <template v-else>
    <p>撤回后，读者将无法打开正文，阅读历史仅保留失效提示。</p>
    <p v-if="err" role="alert">{{err}} <button class="btn btn-outline" @click="load()">重试</button></p>
    <article v-for="a in items" :key="a.id">
      <span>{{CHANNEL_LABELS[a.channel]}} · {{a.withdrawn?'已撤回':'已发布'}}</span>
      <b>{{a.title}}</b>
      <div v-if="confirmId===a.id">
        <button class="btn btn-outline" @click="confirmId=0">取消</button>
        <button class="btn btn-crimson" :disabled="busy" @click="load({id:a.id,withdrawn:!a.withdrawn})">{{a.withdrawn?'确认恢复':'确认撤回'}}</button>
      </div>
      <button v-else class="btn btn-outline" :disabled="busy" @click="confirmId=a.id">{{a.withdrawn?'恢复':'撤稿'}}</button>
    </article>
  </template>
</section></template>
<style scoped>.desk{padding-top:36px}p{color:#636872;padding:12px 0}article{display:flex;gap:14px;align-items:center;padding:22px 0;border-top:1px solid var(--border)}b{flex:1;font-size:17px}span{font-size:13px;color:var(--ink-2)}@media(max-width:650px){article{flex-wrap:wrap;justify-content:space-between}b{order:3;flex-basis:100%}}</style>
