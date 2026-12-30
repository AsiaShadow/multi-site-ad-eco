import './project-paths.mjs'
import fs from 'node:fs'
import path from 'node:path'
import net from 'node:net'
import {spawn} from 'node:child_process'
import {setTimeout as sleep} from 'node:timers/promises'
export const main='http://localhost:18280', sandbox='http://localhost:18281'
export const sites={ads:'聚量智投',mall:'星选商城',news:'潮汐资讯',reels:'光年视界'}
export const endpoints={ads:'me',mall:'local/products',news:'local/articles',reels:'local/videos'}
export const openPort=port=>new Promise(ok=>{
 const s=net.connect(port,'127.0.0.1')
 function done(status){s.destroy();ok(status)}
 s.setTimeout(900,()=>done(false)).once('error',()=>done(false)).once('connect',()=>done(true))
})
export async function run(script,...args){
 return new Promise((ok,fail)=>{
   let output=''
   const proc=spawn(process.execPath,['tools/'+script+'.mjs',...args],{windowsHide:true,stdio:['ignore','pipe','pipe']})
   for(const pipe of [proc.stdout,proc.stderr])pipe.on('data',buf=>{output=(output+buf).slice(-3500);process.stdout.write(buf)})
   proc.on('error',fail)
   proc.on('close',code=>code?fail(Error(script+' '+args.join(' ')+' 失败。'+output.slice(-1200))):ok())
 })
}
export async function ready(url){
 for(let n=0;n<90;n++){
  try{
   const answers=await Promise.all(Object.keys(sites).map(s=>fetch(url+'/'+s+'/api/me',{signal:AbortSignal.timeout(2000)}).then(r=>r.json())))
   if(answers.every(x=>x.id===0))return
  }catch{}
  await sleep(500)
 }
 throw Error('服务未就绪，请查看 .runtime 内对应 Tomcat 的 logs 文件夹')
}
export async function stop(qa=false){
 const port=qa?18281:18280
 if(!await openPort(port))return
 await run('build',...(qa?['qa']:[]),'stop')
 for(let n=0;n<60&&await openPort(port);n++)await sleep(500)
 if(await openPort(port))throw Error(port+' 端口仍在使用，未覆盖现有进程')
}
export async function start(qa=false,build=false){
 const url=qa?sandbox:main, port=qa?18281:18280
 if(!qa&&build){await stop(true);await stop()}
 if(!await openPort(18336)||!await openPort(port)){
   await run('database',...(qa?['qa']:[]))
   if(!qa&&!fs.existsSync('.runtime/demo.seeded')){
     await run('demo')
     if(fs.existsSync('.runtime/demo.seeded'))await run('database')
   }
 }
 if(!await openPort(port)){
   if(qa)await run('build','qa')
   else if(build||!Object.keys(sites).every(s=>fs.existsSync('.runtime/tomcat/webapps/'+s+'/index.html')&&fs.existsSync('.runtime/tomcat/webapps/'+s+'/WEB-INF/runtime.properties')))await run('build')
   await run('build',...(qa?['qa']:[]),'serve')
 }
 await ready(url)
}
export function edgePath(){
 const candidates=[process.env.ECO_BROWSER,'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe','C:/Program Files/Microsoft/Edge/Application/msedge.exe','C:/Program Files/Google/Chrome/Application/chrome.exe']
 const downloads=process.env.PLAYWRIGHT_BROWSERS_PATH||'.runtime/browsers'
 if(fs.existsSync(downloads)){
   for(const file of fs.readdirSync(downloads,{recursive:true})){
     if(/(chrome-headless-shell|headless_shell)\.exe$/i.test(file))candidates.push(path.resolve(downloads,file))
   }
 }
 return candidates.find(p=>p&&fs.existsSync(p))
}
export const root=path.resolve('test-results')
