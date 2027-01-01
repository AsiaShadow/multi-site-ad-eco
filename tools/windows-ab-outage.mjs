// Only run after stopping the dedicated A deployment for this test.
import https from 'node:https'
import path from 'node:path'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const base=path.resolve(process.argv[2])
assert(path.dirname(base)===path.resolve('.runtime')&&/^ws-ab-[a-z0-9]{3,14}$/.test(path.basename(base)))
function check(id,port,resource){
 const folder=path.join(base,id==='ads'?'A':'B',id)
 const origin='https://'+(id==='ads'?'127.0.0.1':'localhost')+':'+port
 assert.equal(JSON.parse(fs.readFileSync(path.join(folder,'config.json'),'utf8').replace(/^\uFEFF/,'')).publicOrigin,origin)
 return new Promise((resolve,reject)=>{
   const req=https.get(origin+'/'+id+'/'+resource,{family:4,agent:false,ca:fs.readFileSync(path.join(folder,'private/site-public.cer')),signal:AbortSignal.timeout(12000)},res=>{
     const chunks=[];res.on('data',data=>chunks.push(data))
     res.on('end',()=>{try{resolve({status:res.statusCode,data:JSON.parse(Buffer.concat(chunks))})}catch(e){reject(e)}})
   })
   req.on('error',reject)
 })
}
await assert.rejects(check('ads',18443,'health'),{code:'ECONNREFUSED'})
console.log('PASS A offline, refused connections')
for(const [id,port,endpoint] of [['mall',18444,'products'],['news',18445,'articles'],['reels',18446,'videos']]){
 const {data,status}=await check(id,port,'health')
 assert.equal(data.site,id)
 assert.equal(data.database,'ok')
 assert(data.platform&&data.platform!=='ok')
 const r=await check(id,port,'api/local/'+endpoint)
 assert.equal(r.status,200)
 const rows=(id==='mall'?r.data.data:r.data).items
 assert(rows.length>0)
 console.log('PASS',id,'health',status,'database',data.database,'platform',String(data.platform).slice(0,35),'local',endpoint,'HTTP 200, rows',rows.length)
}
