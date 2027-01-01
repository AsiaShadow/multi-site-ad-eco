<script setup lang="ts">
import {ref} from 'vue'
import {ShieldCheck} from 'lucide-vue-next'
type Row=Record<string,any>
const props=defineProps<{api:(url:string,body:Row)=>Promise<Row>}>()
const form=ref({username:'',contact:'',ticket:'',verified:false})
const busy=ref(false),error=ref(''),code=ref('')
async function issue(){
 if(busy.value||code.value)return
 error.value='';busy.value=true
 try{code.value=(await props.api('console/commerce-invite',form.value)).verification}
 catch(e:any){error.value=e.message}
 finally{busy.value=false}
}
</script>
<template>
 <form v-if="!code" class="invite" @submit.prevent="issue">
  <p>用于商城负责人暂存未完成的申请。请先通过独立渠道核实联系方式，再按申请人的填写内容签发。直接提交申请无需验证码。</p>
  <label>负责人账号<input v-model.trim="form.username" required minlength="3" maxlength="40" autocomplete="off"/></label>
  <label>负责人及业务联系方式<input v-model.trim="form.contact" required minlength="4" maxlength="120" placeholder="应与申请表完全一致" autocomplete="off"/></label>
  <label>核验工单号<input v-model.trim="form.ticket" required minlength="6" maxlength="80" placeholder="6–80 位字母、数字、下划线或短横线"/></label>
  <label class="confirm"><input type="checkbox" v-model="form.verified" required/>已人工确认账号和联系方式，仅通过已核实的渠道发送</label>
  <p v-if="error" class="error" role="alert">{{error}}</p>
  <button class="primary" :disabled="busy||!form.verified"><ShieldCheck/>{{busy?'签发中…':'签发一次性验证码'}}</button>
 </form>
 <div v-else class="invite" role="status">
  <b>已为 {{form.username}} 签发 · 15 分钟内有效</b>
  <label>草稿验证码<input readonly :value="code" @focus="($event.target as HTMLInputElement).select()"/></label>
  <p>仅展示一次。请人工发送至已核实的联系方式，不要发布在网站上。重新签发后旧码失效。</p>
 </div>
</template>
<style scoped>
.invite{display:grid;gap:14px;overflow-wrap:anywhere;min-width:0}.invite label,.invite p{margin:0;min-width:0;line-height:1.65}
.invite .confirm{display:flex;align-items:flex-start;gap:8px}.confirm input{flex:none;width:16px;height:16px;margin-top:4px;accent-color:var(--blue)}
.invite input[readonly]{font:600 18px var(--mono);letter-spacing:1px;color:var(--blue);background:var(--blue-soft)}
</style>
