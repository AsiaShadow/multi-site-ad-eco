'use strict'
function select(){
 const key=['commerce','merchant'].includes(location.hash.slice(1))?location.hash.slice(1):'publisher'
 for(const item of document.querySelectorAll('[data-tab]')){
  if(item.dataset.tab===key)item.setAttribute('aria-current','page')
  else item.removeAttribute('aria-current')
 }
 for(const panel of document.querySelectorAll('[data-panel]'))panel.hidden=panel.dataset.panel!==key
}
window.addEventListener('hashchange',select)
select()
const form=document.querySelector('#tag-form'),code=document.querySelector('#tag'),copy=document.querySelector('#copy')
form.addEventListener('input',()=>{form.elements.slot.setCustomValidity('');code.textContent='';copy.hidden=true})
form.addEventListener('submit',e=>{
 e.preventDefault()
 if(!form.reportValidity())return
 const fields=new FormData(form)
 const site=fields.get('site'),slots=Array.from(new Set(fields.get('slot').trim().split(/[\s,，]+/)))
 if(!/^[a-z][a-z0-9_]{1,11}$/.test(site)||!slots.length||slots.some(x=>!/^[A-Z0-9_]{3,32}$/.test(x))){
  form.elements.slot.setCustomValidity('请填写 3 至 32 位大写字母、数字或下划线组成的广告位编号。')
  form.reportValidity();return
 }
 code.textContent=['<script async src="'+location.origin+'/ads/sdk.js"></script>',...slots.map(s=>'<div class="adpulse-ad" data-site="'+site+'" data-slot="'+s+'"></div>')].join('\n')
 copy.hidden=false;copy.textContent='复制'
})
copy.addEventListener('click',async()=>{
 try{await navigator.clipboard.writeText(code.textContent);copy.textContent='已复制'}
 catch{copy.textContent='请选中代码手动复制'}
})
