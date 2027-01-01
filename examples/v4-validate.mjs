// Node.js 20+, offline. This checks the published wire subset only. Permissions,
// database state, origin verification and user consent remain server decisions.
import fs from 'node:fs'
import {pathToFileURL} from 'node:url'
const contact=/(?:@|%40|(?:^|\D)1[3-9]\d{9}(?:$|\D))/i
const restricted=new Set(['eventId','visitor','requestId','sku','category','context.category','externalCode','items[]','slot'])
const bad=(rule,field)=>{throw Object.assign(Error('['+rule+'] '+field+' 不符合接入规范'),{rule,field})}
export function contract(){
 const file=[new URL('./adpulse-api.json',import.meta.url),new URL('../adpulse-api.json',import.meta.url),new URL('../docs/v4.0/adpulse-api.json',import.meta.url),new URL('./openapi.json',import.meta.url),new URL('../openapi.json',import.meta.url)].find(p=>fs.existsSync(p))
 if(!file)throw Error('请将站点提供的 adpulse-api.json 放在本文件旁')
 return JSON.parse(fs.readFileSync(file,'utf8'))
}
function check(s,value,field){
 if(s.oneOf&&!s.properties)return check(s.oneOf[typeof value==='string'?1:0],value,field)
 if(s.type==='object'){
   if(!value||typeof value!=='object'||Array.isArray(value))bad('D02',field)
   for(const [key,item] of Object.entries(value)){
     if(!Object.hasOwn(s.properties,key))bad('D01',field+'.*')
     check(s.properties[key],item,field==='$'?key:field+'.'+key)
   }
   for(const key of s.required||[])if(!Object.hasOwn(value,key))bad(field==='$'?'D05':'D01',key)
   if(s.oneOf&&s.oneOf.filter(x=>x.required.every(k=>Object.hasOwn(value,k))).length!==1)bad('D06','sku/productId')
   if(s.anyOf){
     const has=k=>Object.hasOwn(value,k)
     if(has('ticket')!==has('visitor')||has('ticket')&&has('subject'))bad('D06','visitor/ticket')
     if(!has('ticket')&&!has('subject')&&s.properties.eventId)bad('D05','subject')
   }
   return
 }
 if(s.type==='array'){
   if(!Array.isArray(value))bad('D02',field)
   if(value.length>s.maxItems||value.length<(s.minItems||0))bad('D03',field)
   for(const item of value)check(s.items,item,field+'[]')
   return
 }
 if(s.type==='boolean'){if(typeof value!=='boolean')bad('D02',field);return}
 if(s.type==='integer'){if(!Number.isSafeInteger(value)||value<s.minimum)bad('D02',field);return}
 if(Array.isArray(s.type)&&typeof value==='number'){
   if(!Number.isFinite(value)||value<s.minimum)bad('D03',field)
   return
 }
 if(typeof value!=='string')bad('D02',field)
 if(value.length>s.maxLength||s.pattern&&!new RegExp(s.pattern).test(value)||s.enum&&!s.enum.includes(value))bad('D03',field)
 if(restricted.has(field)&&contact.test(value))bad('D04',field)
}
export function validate(action,body,spec=contract()){
 const wire=spec.paths['/'+action]?.post.requestBody.content['application/json']
 if(!wire)bad('D01','$')
 check(wire.schema,body,'$')
 return true
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
   const spec=contract(),[action,file]=process.argv.slice(2)
   if(action){
     validate(action,JSON.parse(fs.readFileSync(file,'utf8')),spec)
     console.log('请求结构通过，请继续核对权限与业务状态。')
   }else{
     for(const [op,row] of Object.entries(spec.paths))validate(op.slice(1),row.post.requestBody.content['application/json'].example,spec)
     console.log('本地字段检查通过，共 '+Object.keys(spec.paths).length+' 组示例。未向任何站点发送数据。')
   }
 }catch(e){console.error(e.rule?e.message:'请检查契约、操作名和 UTF-8 JSON 文件。');process.exitCode=1}
}
