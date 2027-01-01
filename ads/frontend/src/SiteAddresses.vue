<script setup lang="ts">
import {computed,ref,onMounted,onUnmounted,watch} from 'vue'
import {Activity,Store,Newspaper,MonitorPlay,ArrowUpRight,Download,RotateCcw,Network,Check,RefreshCw} from 'lucide-vue-next'
type Row=Record<string,any>
type Fields={scheme:string,host:string,port:string}
const props=defineProps<{api:(path:string,body?:Row)=>Promise<Row>,names:Row}>()
const emit=defineEmits<{saved:[],dirty:[value:boolean]}>()
const sites=['ads','mall','news','reels']
const icons=[Activity,Store,Newspaper,MonitorPlay]
const remote=ref<Row>(), draft=ref<Record<string,Fields>>({})
const busy=ref(false), error=ref(''), notice=ref('')
function parse(origin:string){
 const url=new URL(origin)
 return {scheme:url.protocol.slice(0,-1),host:url.hostname,port:url.port||(url.protocol==='https:'?'443':'80')}
}
function setFields(origins:Row){
 draft.value=Object.fromEntries(sites.map(id=>[id,parse(origins[id])]))
 error.value=notice.value=''
}
function protocol(id:string){
 const x=draft.value[id]
 if(x.port==='80'||x.port==='443')x.port=x.scheme==='https'?'443':'80'
}
function destination(f:Fields){
 const host=f.host.toLowerCase(),port=f.port
 const ip=/^[\d.]+$/.test(host)
 const valid=ip?host.split('.').length===4&&host.split('.').every(s=>/^(0|[1-9]\d{0,2})$/.test(s)&&Number(s)<=255)
 :host==='localhost'||(host.includes('.')&&/^[a-z]/.test(host.split('.').pop()||'')&&host.split('.').every(s=>/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(s)))
 if(!valid||host.length>253)return {error:'请填写 IPv4 或域名，不含协议、端口或路径'}
 if(!/^\d{1,5}$/.test(port)||!Number(port)||Number(port)>65535)return {error:'端口范围为 1 至 65535'}
 if(f.scheme==='http'&&!['localhost','127.0.0.1'].includes(host))return {error:'跨机部署请使用 HTTPS，HTTP 仅供本机演示'}
 return {origin:new URL(f.scheme+'://'+host+':'+port).origin}
}
const targets=computed(()=>Object.fromEntries(sites.map(id=>[id,destination(draft.value[id])])))
const changed=computed(()=>remote.value?sites.filter(id=>targets.value[id].origin!==remote.value!.origins[id]):[])
const pending=computed(()=>sites.filter(id=>remote.value!.origins[id]!==remote.value!.defaults[id]))
const ready=computed(()=>!changed.value.length&&sites.every(id=>remote.value!.origins[id].startsWith('https://')))
watch(changed,list=>emit('dirty',!!list.length))
function beforeLeave(event:BeforeUnloadEvent){
 if(changed.value.length){event.preventDefault();event.returnValue=true}
}
onMounted(()=>{window.addEventListener('beforeunload',beforeLeave);sync()})
onUnmounted(()=>{window.removeEventListener('beforeunload',beforeLeave);emit('dirty',false)})
async function sync(save=false){
 if(busy.value)return
 let body
 if(save){
  const origins=Object.fromEntries(sites.map(id=>[id,targets.value[id].origin]))
  if(!changed.value.length||sites.some(id=>!origins[id]))return
  const review=changed.value.map(id=>props.names[id]+' → '+origins[id]+'/'+id+'/').join('\n')
  if(!window.confirm('将更新所有工作台的公开链接，请确认目标站点由你控制。\n\n'+review+'\n\n服务器监听和授权配置需另行同步。'))return
  body={revision:remote.value!.revision,...origins}
 }else if(changed.value.length&&!window.confirm('重新加载将放弃当前修改，是否继续？'))return
 busy.value=true
 error.value=notice.value=''
 try{
  const result=await props.api('console/addresses',body)
  setFields(result.origins)
  remote.value=result
  if(save){notice.value='地址已保存，关联站点已更新';emit('saved')}
 }catch(e:any){error.value=e.message}
 finally{busy.value=false}
}
function download(id:string){
 const {ads,mall,news,reels}=remote.value!.origins
 const cfg={port:19080+sites.indexOf(id),publicOrigin:remote.value!.origins[id],browserOrigin:ads,
  apiBase:ads+'/ads/api',...(id==='ads'?{origins:{mall,news,reels}}:{}),mysqlPort:3306,prefix:'eco_v3_'}
 const a=document.createElement('a')
 a.href=URL.createObjectURL(new Blob([JSON.stringify(cfg,null,2)+'\n'],{type:'application/json'}))
 a.download=id+'-config.json'
 a.click()
 setTimeout(()=>URL.revokeObjectURL(a.href),3000)
}
</script>
<template>
<section class="addresses" :aria-busy="busy">
 <div class="topline">
  <div><b>公开访问地址</b><p>填写浏览器访问的 IP 或域名及外部端口，站点路径自动补齐。</p></div>
  <button class="btn" :disabled="busy" @click="sync()"><RefreshCw/>重新加载</button>
 </div>
 <p v-if="error" class="errline" role="alert">{{error}}</p>
 <template v-if="remote">
  <form @submit.prevent="sync(true)" @input="notice='';error=''">
   <div class="destinations">
    <section v-for="(id,i) in sites" :key="id" :class="['endpoint',id,{modified:changed.includes(id)}]">
     <div class="heading">
      <span class="symbol"><component :is="icons[i]"/></span>
      <strong>{{names[id]}}</strong><code>/{{id}}/</code>
      <small>{{changed.includes(id)?'未保存':pending.includes(id)?'自定义':'部署默认'}}</small>
     </div>
     <div class="fields">
      <label>协议<select v-model="draft[id].scheme" :aria-label="names[id]+'协议'" :disabled="busy" @change="protocol(id)">
       <option value="https">HTTPS</option><option value="http">HTTP</option>
      </select></label>
      <label>IP 或域名<input v-model.trim="draft[id].host" :aria-label="names[id]+'主机'" :disabled="busy" maxlength="253" spellcheck="false" autocomplete="off"></label>
      <label>端口<input v-model.trim="draft[id].port" :aria-label="names[id]+'端口'" :disabled="busy" maxlength="5" inputmode="numeric" autocomplete="off"></label>
     </div>
     <div class="destination">
      <span v-if="targets[id].error" class="errline" role="alert">{{targets[id].error}}</span>
      <a v-else :href="targets[id].origin+'/'+id+'/'" target="_blank" rel="noopener noreferrer" title="在新标签页打开预览">{{targets[id].origin}}/{{id}}/<ArrowUpRight/></a>
     </div>
     <p v-if="changed.includes(id)">当前生效　{{remote.origins[id]}}</p>
    </section>
   </div>
   <div class="actions">
    <span role="status">{{changed.length?'已修改 '+changed.length+' 个站点':notice|| (remote.changedAt?'上次更新　'+remote.changedAt.slice(0,19):'正在使用部署默认值')}}</span>
    <button type="button" class="link" :disabled="busy||!pending.length&&!changed.length" @click="setFields(remote.defaults)"><RotateCcw/>恢复部署默认</button>
    <button type="button" class="btn" :disabled="busy||!changed.length" @click="setFields(remote.origins)">撤销修改</button>
    <button type="submit" class="primary" :disabled="busy||!changed.length||sites.some(id=>targets[id].error)"><Check/>保存地址</button>
   </div>
  </form>
  <section class="deploy">
   <b><Network/>分服务器部署</b>
   <p>保存后更新左栏、商城商品链接和接入示例。{{pending.length?'与聚量当前部署配置不同的站点有 '+pending.map(id=>names[id]).join('、')+'。':''}}服务器监听、反向代理、证书及跨站授权不会自动改变。</p>
   <p v-if="!ready">四站均使用 HTTPS 并保存后，可下载各站的 config.json 模板。</p>
   <template v-else>
    <p>模板不含密钥。保留现有内网端口、数据库前缀和内部 API 设置，合并到各站 config.json 后，停服执行安装并重启。</p>
    <div class="files"><button v-for="id in sites" :key="id" class="btn" @click="download(id)"><Download/>{{id}}-config.json</button></div>
   </template>
  </section>
 </template>
 <p v-else-if="busy" role="status">正在读取站点地址…</p>
</section>
</template>
<style scoped>
.addresses{container-type:inline-size;font-size:14px}
.topline,.heading,.actions,.files,.deploy b,.destination a{display:flex;align-items:center;gap:10px}
.topline{justify-content:space-between;flex-wrap:wrap;margin-bottom:18px}
.addresses b,.heading strong{font-size:16px}
.addresses p{color:var(--sub);font-size:13px;line-height:1.7;margin:5px 0 0;overflow-wrap:anywhere}
.destinations{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px}
.endpoint,.deploy{border-radius:16px;background:white;border:1px solid var(--line);padding:21px;box-shadow:0 3px 10px #10245304;min-width:0}
.endpoint{--tone:var(--blue);--paper:var(--blue-soft)}
.mall{--tone:#c04f18;--paper:#fff3e8}
.news{--tone:#08736e;--paper:#e5f7f4}
.reels{--tone:#7642ca;--paper:#f3efff}
.symbol{display:grid;place-items:center;background:var(--paper);color:var(--tone);width:36px;height:36px;border-radius:11px}
.symbol svg,.deploy b svg{width:20px;height:20px}
.heading code{color:var(--sub);font:12px var(--mono)}
.heading small{margin-left:auto;border-radius:6px;padding:5px 8px;color:var(--ink-2);background:var(--surface-muted);font-size:12px}
.modified{border-color:var(--blue-border)}
.modified small{color:var(--blue);background:var(--blue-soft)}
.fields{display:grid;grid-template-columns:98px minmax(0,1fr) 82px;gap:10px;margin:19px 0 13px}
.fields label{display:grid;gap:7px;font-size:13px;color:var(--ink-2);min-width:0}
.fields input,.fields select{width:100%;height:39px;min-width:0;padding-left:10px;font-size:14px}
.fields input{font-family:var(--mono)}
.destination{background:var(--surface-subtle);padding:11px 12px;border-radius:9px;font-size:13px;line-height:1.5}
.destination a{color:var(--blue);font-family:var(--mono);justify-content:space-between;overflow-wrap:anywhere;text-decoration:none}
.destination a:hover{text-decoration:underline}
.destination svg{flex:none;width:16px;height:16px}
.actions,.files{flex-wrap:wrap}
.actions{margin:20px 0 24px}
.actions span{margin-right:auto;color:var(--sub);font-size:13px}
.actions .link{margin-right:6px}
.addresses button:disabled{opacity:.5;cursor:default}
.deploy{background:#edf3fd;border-color:#dce6fa;box-shadow:none}
.deploy b{color:#26467c;font-size:14px}
.deploy p{color:#485e80}
.files{margin-top:13px}
.addresses .errline{color:var(--crimson)}
p.errline{margin:10px 0;background:var(--crimson-soft);padding:10px;border-radius:8px}
@container(max-width:850px){.destinations{grid-template-columns:1fr}.actions span{width:100%}}
@container(max-width:438px){
 .endpoint,.deploy{padding:15px}
 .fields{grid-template-columns:1fr 1fr}
 .fields label:nth-child(2){grid-column:1/-1;grid-row:1}
 .heading{gap:7px}.heading strong{font-size:15px}
 .actions{gap:8px}.actions button{padding:8px;font-size:13px}
 .actions .link{margin:0;padding:0}.actions svg{display:none}
 .heading small{padding:4px}.files button{width:100%}
}
</style>
