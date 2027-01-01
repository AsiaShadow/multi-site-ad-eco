// Shop CLI. By default validate locally without network requests. No keys should appear in the product file.
import fs from 'node:fs'
import {validate} from './v4-validate.mjs'
import {commerce} from './v3-commerce.mjs'
const {ECO_API,ECO_SITE:site,ECO_KEY:key,ECO_ENV:environment='sandbox'}=process.env
const [action='--validate',file='product.json']=process.argv.slice(2)
try{
 if(!['--check','--validate','--sync'].includes(action))throw Error('用法 --validate / --check / --sync [product.json]')
 let product
 if(action!=='--check'){
  product=JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''))
  if(!product||typeof product.sku!=='string'||Object.hasOwn(product,'environment'))throw Error('请使用示例的 sku 格式，环境只在服务器配置')
  validate('products',{...product,environment:'live'})
  console.log('商品字段格式通过。')
 }
 if(action!=='--validate'){
  if(!ECO_API||!ECO_API.endsWith('/ads/api')||!site||!key)throw Error('请在服务器设置 ECO_API、ECO_SITE 与 ECO_KEY')
  const client=commerce({base:ECO_API,site,key,environment,onReceipt:r=>console.log(r.path,r.status,r.trace||'')})
  if(action==='--check'){
   await client.check()
   console.log('检查通过',site,environment,'· 未写入商品')
  }else{
   if(environment!=='live')throw Error('同步只能使用正式环境，先完成沙箱和正式检查')
   const r=await client.product(product.sku,product)
   console.log('同步成功，版本',r.item.revision,'· 请在商城接入中刷新目录')
  }
 }
}catch(e){
 console.error(e.rule?'请检查商品文件中的字段和类型':e.status?'请用追踪号在商城接入的自动同步面板查询原因':
   e instanceof SyntaxError||e.code?'请检查 UTF-8 商品文件和路径':e instanceof TypeError?'连接失败，请核对 HTTPS 地址和证书信任':e.message)
 process.exitCode=1
}
