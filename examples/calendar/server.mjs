// Standalone publisher. No database, site cookies or client-side API secrets.
import {publisher} from '../publisher.mjs'
import http from 'node:http'
import {readFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {resolve} from 'node:path'

export function createCalendar({site,key,base='http://localhost:18280',port=18320,challenge='',slot}){
  if(challenge&&!/^[a-f0-9]{64}$/.test(challenge))throw Error('请输入验证文件内容')
  const client=key||!challenge?publisher({site,key,base,slot,timeout:1800}):null
  const html=readFileSync(new URL('calendar.html',import.meta.url))
  const receipts=new Map()
  return http.createServer(async(req,res)=>{
    res.setHeader('Cache-Control','no-store')
    res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('Referrer-Policy','no-referrer')
    const reply=(code,body='',type='application/json')=>{
      res.writeHead(code,{'Content-Type':type+';charset=utf-8'});res.end(body)
    }
    const host='http://'+req.headers.host
    const activePort=port||req.socket.localPort
    const origin='http://127.0.0.1:'+activePort
    const local='http://localhost:'+activePort
    if(host!==origin&&host!==local)return reply(403)
    if(req.method==='GET'&&req.url==='/.well-known/adpulse.txt'&&challenge)return reply(200,challenge,'text/plain')
    if(req.method==='GET'&&req.url==='/')return reply(200,html,'text/html')
    if(req.method==='GET'&&req.url==='/favicon.ico')return reply(204)
    if(req.method!=='POST'||req.headers.origin!==host)return reply(403)
    if(!client)return reply(204)
    try{
      if(req.url==='/promotion'){
        const ad=await client.request('audio')
        if(!ad)return reply(204)
        const {token,title,image,url,brand,reason}=ad
        const landing=new URL(url,base),cover=new URL(image,base)
        if(!['http:','https:'].includes(landing.protocol)||!['data:','https:','http:'].includes(cover.protocol))return reply(204)
        for(const [id,expires] of receipts)if(expires<Date.now())receipts.delete(id)
        if(receipts.size>=500)receipts.delete(receipts.keys().next().value)
        receipts.set(token,Date.now()+900000)
        return reply(200,JSON.stringify({title,brand,reason,token,url:landing.href,image:cover.href}))
      }
      const hit=req.url.match(/^\/event\/(DISPLAY|VIEWABLE|CLICK)$/)
      if(!hit)return reply(404)
      const token=req.headers['x-receipt']
      if(!(receipts.get(token)>Date.now()))return reply(403)
      await client.report(token,hit[1])
      return reply(204)
    }catch(e){return reply(req.url==='/promotion'?204:e.status||503)}
  })
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  createCalendar({site:process.env.AD_SITE,key:process.env.AD_KEY,challenge:process.env.AD_CHALLENGE,slot:process.env.AD_SLOT,base:process.env.AD_BASE}).listen(18320,'127.0.0.1',()=>console.log('http://127.0.0.1:18320/'))
}
