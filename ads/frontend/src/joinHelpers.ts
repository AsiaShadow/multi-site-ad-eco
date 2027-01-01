// Generated suggestions are editable. The server remains authoritative about origin and uniqueness.
export function suggestSite(form:Record<string,any>,prefix:string,last:string):string{
 let u:URL
 const raw=String(form.origin||'').trim()
 const value=/^(?:[a-z0-9-]+\.)+[a-z0-9-]+(?::\d{1,5})?\/?$/i.test(raw)?'https://'+raw:raw
 try{u=new URL(value)}catch{return last}
 if(u.username||u.password||!['http:','https:'].includes(u.protocol))return last
 if(u.pathname==='/'&&!u.search&&!u.hash)form.origin=u.origin
 if(form.isClaim||form.site&&form.site!==last)return last
 const host=u.hostname.replace(/^www\./,'')
 const code=host.split('.')[0].replace(/[^a-z0-9]/g,'').slice(0,7)
 let n=0
 for(const c of u.origin)n=(n*31+c.charCodeAt(0))%46656
 const suffix=n.toString(36).padStart(3,'0')
 return form.site=prefix+code+suffix
}
export function asPath(form:Record<string,any>,key:string){
 try{
  const site=new URL(form.origin),u=new URL(form[key])
  if(site.origin===u.origin&&!u.username&&!u.password&&!u.hash&&!u.search)form[key]=u.pathname
 }catch{ /* allow plain paths, validation is server-side */ }
}
export function saveText(name:string,body:string){
 const url=URL.createObjectURL(new Blob([body],{type:'text/plain;charset=utf-8'}))
 const link=document.createElement('a');link.href=url;link.download=name;link.click()
 setTimeout(()=>URL.revokeObjectURL(url),1500)
}
export function saveTicket(kind:string,site:string,receipt:string){
 const hint=kind==='电商'?'电商平台入驻':'第三方网站入驻'
 saveText('私有回执-'+site+'-请勿上传.txt', [
  '聚量智投 · '+kind+'申请进度（私有文件，请妥善保管，不能放到网站上）',
  '站点代号 '+site,
  location.origin+'/ads/ → '+hint+' → 查询进度',
  '查询码',receipt,
  '公开的验证文件请另外下载，文件名为 adpulse.txt。'
 ].join('\r\n'))
}
