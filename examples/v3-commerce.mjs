// Node 20+. Import only in the shop backend. Never expose a site key or subject in HTML.
export function commerce({base,site,key,environment='live',onReceipt}){
 const endpoint=new URL(base)
 if((endpoint.protocol!=='https:'&&!(endpoint.protocol==='http:'&&['127.0.0.1','localhost'].includes(endpoint.hostname)))||
   endpoint.username||endpoint.password||!key||!site||!['sandbox','live'].includes(environment))throw Error('请检查服务端接入配置')
 async function send(path,data,method='POST'){
   const res=await fetch(endpoint.origin+'/ads/api/'+path,{method,redirect:'error',signal:AbortSignal.timeout(5000),
     headers:{'Content-Type':'application/json','X-Site':site,'X-Key':key},body:JSON.stringify(data)})
   if(onReceipt)onReceipt({path,status:res.status,trace:res.headers.get('x-trace-id')})
   if(!res.ok)throw Object.assign(Error('聚量接口 '+path+' 返回 '+res.status),{status:res.status,trace:res.headers.get('x-trace-id')})
   return res.json()
 }
 const call=(path,params)=>send('v3/'+path,{...params,environment})
 return {
   check:()=>call('check',{}),
   product:(id,{title,category,landing,revision,available})=>{
     if(typeof id==='string')return call('products',{sku:id,title,category,landing,revision,available})
     if(!Number.isSafeInteger(id)||id<1||environment!=='live')throw Error('请在正式环境同步有效商品')
     return call('products',{productId:id,title,category,landing,revision,available})
   },
   catalog:()=>call('catalog',{}),
   plans:()=>call('list',{}),
   mapCategory:(externalCode,category,revision)=>call('category-mappings',{externalCode,category,revision}),
   campaign:(sku,fields)=>call('campaigns',{...fields,...(typeof sku==='string'?{sku}:{productId:sku})}),
   measurement:({sku,clickRef,sourceSite},action='status')=>call('measurement',{sku,clickRef,sourceSite,action}),
   arrive:({sku,clickRef,sourceSite,consent,measurementReceipt})=>call('arrivals',{sku,clickRef,sourceSite,consent,measurementReceipt}),
   checkout:({sku,clickRef,sourceSite,consent,measurementReceipt,order,cents})=>call('orders',{sku,clickRef,sourceSite,consent,measurementReceipt,order,cents}),
   identity:(subject,action='status',{target,ticket,id}={})=>call('identity',{subject,action,target,ticket,id}),
   consent:(visitor,action='status',scope,targets)=>call('consents',{visitor,action,scope,targets}),
   report:({subject,visitor,ticket},{productId,category,type,eventId,occurred,receipt,catalogRevision})=>
     call('behaviors',{subject,visitor,ticket,...(typeof productId==="string"?{sku:productId}:{productId}),category,type,eventId,occurred,receipt,catalogRevision}),
   confirmAction:({eventRef,productId,receipt,type,occurred})=>call('signal-proof',{eventRef,...(typeof productId==='string'?{sku:productId}:{productId}),receipt,type,occurred}),
   erase:(subject,items,through)=>call('erase',{subject,items,through})
 }
}
