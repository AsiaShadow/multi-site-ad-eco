import {identity} from './instance.mjs'
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import {runChecks,template,recent} from './check.mjs'
import {root} from './infra.mjs'
const addr='127.0.0.1:18290'
let current=null
const server=http.createServer((req,res)=>{
 function send(code,body,type='application/json; charset=utf-8'){
   res.writeHead(code,{'Content-Type':type,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Referrer-Policy':'no-referrer','Cross-Origin-Resource-Policy':'same-origin'})
   res.end(Buffer.isBuffer(body)||typeof body==='string'?body:JSON.stringify(body))
 }
 try{
   if(req.headers.host!==addr)return send(403,{error:'仅允许本机访问'})
   const url=req.url
   if(req.method==='GET'){
     if(url==='/')return send(200,template(),'text/html; charset=utf-8')
     if(url==='/status')return send(200,{app:'eco-test',instance:identity(),current,history:recent().slice(0,40)})
     if(url==='/favicon.ico')return send(204,'')
     const link=url.match(/^\/runs\/(\d{17})\/(report\.(?:json|html)|[a-z0-9-]+\.jpg)$/)
     if(link){
       const file=path.join(root,link[1],link[2])
       if(fs.existsSync(file))return send(200,fs.readFileSync(file),file.endsWith('.jpg')?'image/jpeg':file.endsWith('.json')?'application/json':'text/html; charset=utf-8')
     }
   }
   if(req.method==='POST'&&req.headers.origin==='http://'+addr&&req.headers['x-eco-action']==='run'){
     if(current?.running)return send(409,{error:'测试仍在进行'})
     if(url==='/quit'){send(200,{});server.close();return}
     if(url==='/quick'||url==='/full'){
        runChecks(url.slice(1),r=>{current=r}).catch(e=>{console.error(e);current=null})
        return send(202,{ok:true})
     }
   }
   return send(404,{error:'页面不存在'})
 }catch(e){send(400,{error:e.message})}
})
server.listen(18290,'127.0.0.1',()=>{
 console.log('http://'+addr)
 // A command-line run may already hold the test lock. Keep reports available.
 try{
   runChecks('quick',r=>{current=r}).catch(e=>console.error(e.message))
 }catch(e){console.warn(e.message)}
})
