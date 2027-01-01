<script setup lang="ts">
import {ref,nextTick,watch} from 'vue'
const props=defineProps<{src:string;replace:boolean}>()
const emit=defineEmits<{apply:[string]}>()
const active=ref(false),x=ref(50),y=ref(50),scale=ref(100),error=ref(''),ready=ref(false)
const canvas=ref<HTMLCanvasElement>()
let version=0
let photo:HTMLImageElement|null=null
function draw(){
 const c=canvas.value,img=photo
 if(!c||!img)return
 const ctx=c.getContext('2d')!
 const ratio=Math.max(720/img.width,1280/img.height)*scale.value/100
 const w=img.width*ratio,h=img.height*ratio
 ctx.drawImage(img,(720-w)*x.value/100,(1280-h)*y.value/100,w,h)
}
watch([scale,x,y],draw)
watch(()=>props.src,()=>{version++;photo=null;active.value=false})
async function start(){
 active.value=true;ready.value=false;error.value=''
 const v=++version
 await nextTick()
 try{
  const img=new Image()
  img.src=props.src
  await img.decode()
  if(v!==version)return
  photo=img
  draw()
  ready.value=true
 }catch{error.value='素材解码失败，请重新上传'}
}
function apply(){
 try{
  for(const q of [.9,.76,.56,.4]){
   const data=canvas.value!.toDataURL('image/jpeg',q)
   if(data.length<950000){emit('apply',data);active.value=false;return}
  }
  error.value='画面体积过大，请改用独立竖图'
 }catch{error.value='请上传本地授权图片再裁切'}
}
</script>
<template>
<div class="portrait">
 <button v-if="!active" type="button" @click="start">用主图制作竖版素材　9∶16</button>
 <div v-else class="work">
  <canvas ref="canvas" width="720" height="1280" aria-label="竖版裁切实时预览"/>
  <div>
   <strong>视频竖版 · 720 × 1280</strong>
   <p>调整画面，确保主体和文字完整。主图保持原样。</p>
   <label>放大 {{scale}}%<input type="range" min="100" max="250" v-model.number="scale" aria-label="放大比例"/></label>
   <label>左右位置<input type="range" v-model.number="x" aria-label="左右位置"/></label>
   <label>上下位置<input type="range" v-model.number="y" aria-label="上下位置"/></label>
   <p role="alert" v-if="error">{{error}}</p>
   <div class="actions"><button type="button" :disabled="!ready" @click="apply">{{replace?'替换竖版图':'应用裁切'}}</button><button type="button" @click="x=y=50;scale=100">居中</button><button type="button" @click="active=false">取消</button></div>
  </div>
 </div>
</div>
</template>
<style scoped>
.portrait{margin:12px 0}.work{display:grid;grid-template-columns: minmax(100px,32%) minmax(0,1fr);align-items:center;gap:14px;padding:15px;background:#f6f8fd;border-radius:14px;color:#153158}
canvas{display:block;max-width:100%;border-radius:10px;background:#122941}
.work p,.work label{display:block;color:#4b6381;line-height:1.5;font-size:13px;margin:6px 0}
.work input[type=range]{accent-color:#2454e8;display:block;width:100%;padding:0;min-width:0;height:28px}
.actions{display:flex;gap:6px;flex-wrap:wrap}
.portrait button{font:inherit;color:#1545bb;background:#e8efff;border-radius:9px;padding:9px 11px;cursor:pointer;font-size:13px}
.portrait .actions button:first-child{background:#2252da;color:white}
@media(max-width:510px){.work{grid-template-columns:minmax(0,1fr)}canvas{max-height:198px;margin:auto}}
</style>
