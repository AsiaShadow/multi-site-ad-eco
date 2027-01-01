const columns=['商品编号','商品名称','类目','商品链接','状态']
export const labels:Record<string,string>={audio:'音频',sports:'运动',camera:'摄影',outdoor:'户外'}
export const sampleCsv='\uFEFF'+columns.join(',')+'\r\nDEMO-001,示例耳机请替换,音频,/products/1,在售\r\n'
export type Product={sku:string,title:string,category:string,landing:string,available:boolean}
export function parseCatalog(text:string):Product[]{
 const raw=text.replace(/^\uFEFF/,'').trimEnd()
 if(!raw||raw.includes('\uFFFD')||raw.includes('\0'))throw Error('请使用 UTF-8 编码的 CSV 文件')
 const sep=raw.split(/[\r\n]/,1)[0].includes('\t')?'\t':','
 const table:string[][]=[]
 let line:string[]=[],value='',quoted=false,ended=false
 for(let i=0;i<=raw.length;i++){
  const c=raw[i]??'\n'
  if(quoted){
   if(c==='"'){
    if(raw[i+1]==='"'){value+='"';i++}else{quoted=false;ended=true}
   }else if(/[\n\r]/.test(c))throw Error('第 '+(table.length+1)+' 行存在换行或未闭合的引号')
   else value+=c
  }else if(c===sep||c==='\r'||c==='\n'){
   line.push(value.trim());value='';ended=false
   if(c!==sep){
    if(c==='\r'&&raw[i+1]==='\n')i++
    if(line.length!==5)throw Error('第 '+(table.length+1)+' 行应有 5 列，逗号请用英文双引号包裹')
    table.push(line);line=[]
   }
  }else if(c==='"'&&!ended&&!value)quoted=true
  else if(ended||c==='"')throw Error('第 '+(table.length+1)+' 行的引号格式有误')
  else value+=c
 }
 if(table.shift()?.join(',')!==columns.join(','))throw Error('表头有误，请下载模板并保留首行和列顺序')
 if(!table.length||table.length>100)throw Error('每批请填写 1 至 100 件商品')
 return table.map(([sku,title,cat,landing,state],index)=>{
  const category=Object.keys(labels).find(k=>k===cat||labels[k]===cat)
  if(!category)throw Error('第 '+(index+2)+' 行类目应为音频、运动、摄影或户外')
  if(!['在售','下架'].includes(state))throw Error('第 '+(index+2)+' 行状态应为在售或下架')
  return {sku,title,category,landing,available:state==='在售'}
 })
}
