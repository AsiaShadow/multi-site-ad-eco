<script setup lang="ts">
import {computed,ref} from 'vue'
import {ArrowRight,FileSpreadsheet,Download,Plus,ArrowLeft,CheckCircle2} from 'lucide-vue-next'
import {parseCatalog,labels,sampleCsv,type Product} from './catalogFile'
type Row=Record<string,any>
const props=defineProps<{shop:Row,api:(path:string,body?:Row)=>Promise<any>,busy:boolean}>()
const emit=defineEmits(['refresh','plan'])
const mode=ref<'form'|'file'|'list'>('list'),error=ref(''),message=ref(''),pending=ref(false)
const result=ref<Row>(),rows=ref<Product[]>([]),editing=ref(false),filename=ref(''),query=ref('')
const empty=():Product=>({sku:'',title:'',category:'',landing:'',available:true})
const form=ref(empty())
const products=computed<Row[]>(()=>[...props.shop.items,...(props.shop.offline||[]).map((x:Row)=>({...x,offline:true}))])
const filtered=computed(()=>products.value.filter(x=>!query.value||[x.sku,x.title].some(v=>String(v).toLowerCase().includes(query.value.trim().toLowerCase()))))
const canWrite=computed(()=>!!(props.shop.ownerAccess&&props.shop.manualAccess))
const more=ref(6)
const locked=computed(()=>props.busy||pending.value)
function reset(view:'form'|'file'|'list',item?:Row){
 mode.value=view;error.value='';message.value='';result.value=undefined;filename.value='';rows.value=[]
 editing.value=!!item
 form.value=item?{sku:item.sku,title:item.title,category:item.category,landing:item.landing,available:!item.offline}:empty()
}
function template(){
 const url=URL.createObjectURL(new Blob([sampleCsv],{type:'text/csv;charset=utf-8'}))
 const a=document.createElement('a');a.href=url;a.download='商品导入模板.csv';a.click()
 setTimeout(()=>URL.revokeObjectURL(url),1000)
}
async function upload(e:Event){
 const el=e.target as HTMLInputElement,file=el.files?.[0];el.value=''
 if(!file)return
 reset('file');pending.value=true
 try{
  if(file.size>512000)throw Error('单个文件不能超过 500 KB')
  rows.value=parseCatalog(await file.text());filename.value=file.name
 }catch(e:any){error.value=e.message}
 finally{pending.value=false}
 if(rows.value.length)await check()
}
async function check(apply=false){
 if(locked.value)return
 if(mode.value==='form'&&!apply)rows.value=[{...form.value}]
 pending.value=true;error.value=''
 try{
  const data=await props.api('console/catalog-import',{site:props.shop.site,rows:rows.value,...(apply?{confirm:result.value?.stamp}:{})})
  if(data.applied){
   reset('list')
   query.value=''
   message.value=`目录已保存 · 新增 ${data.added}，更新 ${data.changed}，下架 ${data.disabled}，无变化 ${data.unchanged}`
   emit('refresh')
  }else result.value=data
 }catch(e:any){error.value=e.message;result.value=undefined}
 finally{pending.value=false}
}
</script>
<template>
<section class="intake" aria-label="商品目录">
 <div class="bar">
  <div><h3>商品目录 <span>{{shop.items.length}} 件在售</span></h3>
   <p v-if="!shop.ownerAccess">请联系商城负责人维护商品目录。</p>
   <p v-else-if="!shop.manualAccess">当前无法手动录入，请联系管理员核对站点和商品权限。</p>
   <p v-else>录入商品后即可创建普通广告，上传素材并送审。无需技术人员参与。</p></div>
  <div class="buttons" v-if="mode==='list'&&canWrite">
   <button class="btn" :disabled="locked" @click="reset('file')"><FileSpreadsheet/>表格导入</button>
   <button class="primary" :disabled="locked" @click="reset('form')"><Plus/>录入商品</button>
  </div>
  <button v-if="mode!=='list'" class="link" :disabled="pending" @click="reset('list')"><ArrowLeft/>返回目录</button>
 </div>
 <div v-if="message" role="status" class="saved"><CheckCircle2 :size="18"/>{{message}}</div>
 <template v-if="mode==='list'">
  <input v-if="products.length>6||query" type="search" placeholder="查找商品名称或编号" aria-label="查找目录商品" v-model="query" @input="more=6">
  <div v-if="!filtered.length" class="hint">{{query?'没有匹配的商品':'目录还是空的。可先录入一件商品，也可以批量导入。'}}</div>
  <div v-for="x in filtered.slice(0,more)" :key="x.id" class="item">
   <div><b>{{x.title}}</b><p>{{x.sku||x.id}} · {{labels[x.category]}} · {{x.manual?'手动维护':'接口同步'}}{{x.offline?' · 已下架':''}}</p></div>
   <div class="buttons">
    <button v-if="x.manual&&canWrite" class="link" :disabled="locked" @click="reset('form',x)">{{x.offline?'重新上架':'编辑'}}</button>
    <button v-if="!x.offline&&shop.planAccess&&(shop.checkedAt||x.manual&&canWrite)" class="btn" :disabled="locked" @click="emit('plan',x.id)">创建广告<ArrowRight/></button>
   </div>
  </div>
  <button class="link" v-if="filtered.length>more" @click="more+=12">再显示 {{Math.min(12,filtered.length-more)}} 件</button>
 </template>
 <form v-else-if="mode==='form'&&!result" @submit.prevent="check()">
  <label>商品编号<input v-model.trim="form.sku" :readonly="editing" required placeholder="如 EAR-01" maxlength="96"></label>
  <label>商品名称<input v-model.trim="form.title" required placeholder="与商品页一致的名称" maxlength="90"></label>
  <label>商品类目<select required v-model="form.category"><option disabled value="">选择类目</option><option v-for="(name,key) in labels" :key="key" :value="key">{{name}}</option></select></label>
  <label>销售状态<select v-model="form.available"><option :value="true">在售</option><option v-if="editing" :value="false">下架</option></select></label>
  <label class="full">商品链接<input v-model.trim="form.landing" required :placeholder="shop.origin+'/products/1'" maxlength="500"><small>填写 {{shop.origin}} 下的完整链接或以 / 开头的路径。请去掉问号后的参数与锚点。</small></label>
  <button class="primary" :disabled="locked">检查并预览<ArrowRight/></button>
 </form>
 <div v-else-if="mode==='file'&&!result" class="upload">
  <h4>从表格批量导入</h4>
  <p>下载模板，替换示例行，另存为 UTF-8 CSV。每次最多 100 件。类目使用音频、运动、摄影或户外，状态填写在售或下架。链接仅限 {{shop.origin}}。</p>
  <div class="buttons"><button class="btn" @click="template"><Download/>下载模板</button>
   <label class="file">选择文件并预览<input aria-label="选择商品表格" type="file" accept=".csv,.tsv,text/csv" :disabled="locked" @change="upload"></label></div>
  <button v-if="rows.length" class="link" :disabled="locked" @click="check()">重新检查 {{filename}}</button>
 </div>
 <div v-if="result" class="preview-list">
  <b>{{filename||'核对商品'}} · {{rows.length}} 件</b>
  <div v-if="result.errors.length" role="alert" class="errors">
   <strong>有 {{result.errors.length}} 处需要修正，全部商品均未写入</strong>
   <p v-for="e in result.errors" :key="e.line">{{mode==='file'?'表格第 '+(e.line+1)+' 行 · ':''}}{{e.reason}}</p>
  </div>
  <div class="scroll">
   <div v-for="r in result.rows" :key="r.sku" class="item"><div><b>{{r.sku}} · {{r.title}}</b><p>{{labels[r.category]}} · {{r.landing}}</p></div><strong>{{r.result}}</strong></div>
  </div>
  <p v-if="result.changed||result.disabled" class="warning">更新或下架会暂停关联计划。变更后需要重新送审。</p>
  <div class="buttons">
   <button class="btn" :disabled="pending" @click="result=undefined;error=''">{{mode==='file'?'重选文件':'返回修改'}}</button>
   <button class="primary" v-if="result.stamp&&result.unchanged<rows.length" :disabled="locked" @click="check(true)">确认保存 {{rows.length-result.unchanged}} 件</button>
  </div>
 </div>
 <p v-if="pending" role="status">正在核对目录…</p>
 <p v-if="error" role="alert" class="errors">{{error}}</p>
</section>
</template>
<style scoped>
.intake{display:grid;gap:14px;min-width:0;color:var(--ink);border-block:1px solid var(--line);padding:20px 0}
.intake>*{min-width:0}.bar,.buttons,.item,.saved{display:flex;align-items:center;flex-wrap:wrap;gap:10px}
.bar,.item{justify-content:space-between}.bar>div:first-child,.item>div:first-child{flex:1;min-width:min(100%,180px)}
h3,h4,p{margin:0}h3{font-size:17px}h3 span{color:var(--blue);background:var(--blue-soft);font-weight:550;border-radius:8px;padding:4px 8px;font-size:12px;margin-left:6px}
p,small{font-size:13px;color:var(--sub);line-height:1.65;margin-top:5px}
.item{padding:10px 0;border-top:1px solid var(--line);font-size:14px;overflow-wrap:anywhere}
.item p{font-size:12px}.hint,.upload,form,.preview-list{border-radius:14px;padding:18px;background:var(--surface-subtle);font-size:14px}
.upload,.preview-list{display:grid;gap:12px}.hint{color:var(--sub);text-align:center;padding:30px 14px}
form{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}label{display:grid;gap:7px;min-width:0;color:var(--ink-2);font-weight:550;font-size:13px}
input,select{min-width:0;width:100%;font-weight:400;background:white;min-height:40px}small{font-weight:400;margin:0}
.full{grid-column:1/-1}.saved,.warning,.errors{padding:10px 12px;font-size:13px;border-radius:10px}
.saved{background:var(--emerald-soft);color:#076247}.errors,.errors p{color:#992237;background:#fff1f1}.warning{background:#fff3df;color:#865100}
.file{background:var(--blue);color:white;position:relative;border-radius:10px;padding:11px 16px;overflow:hidden;cursor:pointer}
.file input{position:absolute;inset:0;opacity:0;cursor:pointer}.file:focus-within{outline:3px solid var(--blue-border)}
.scroll{max-height:310px;overflow:auto;min-width:0}.scroll strong{color:var(--blue)}
@media(max-width:660px){form{grid-template-columns:minmax(0,1fr)}form,.upload,.preview-list{padding:12px}.buttons{gap:8px}.item .buttons{width:100%;justify-content:flex-end}}
</style>
