import {checkPorts} from './instance.mjs'
import fs from 'node:fs'
import path from 'node:path'
import {spawn,spawnSync} from 'node:child_process'
import {setTimeout as sleep} from 'node:timers/promises'
import {start,stop,openPort,run,root} from './infra.mjs'
import {ensureReset} from './reset.mjs'
const mode=process.argv[2]||'center'
const url='http://127.0.0.1:18290'
async function status(){
 if(!await openPort(18290))return
 const r=await fetch(url+'/status',{signal:AbortSignal.timeout(5000)})
 const result=await r.json()
 if(result.app!=='eco-test')throw Error('端口 18290 被其他程序占用')
 return result
}
async function closeProject(){
 const state=await status()
 if(state?.current?.running)throw Error('测试正在运行。请等本轮结束后再操作。')
 if(state)await fetch(url+'/quit',{method:'POST',headers:{'Origin':url,'X-Eco-Action':'run'}})
 await stop(true);await stop()
 if(await openPort(18336)){
   const keys=JSON.parse(fs.readFileSync('.runtime/private.json'))
   const bin=path.join(process.env.ECO_MYSQL||'C:/Program Files/MySQL/MySQL Server 9.6','bin')
   const opt={env:{...process.env,MYSQL_PWD:keys.root},encoding:'utf8',windowsHide:true}
   const args=['--no-defaults','--protocol=TCP','-h127.0.0.1','-P18336','-uroot']
   const uuid=spawnSync(path.join(bin,'mysql.exe'),[...args,'-BN','-e','SELECT @@server_uuid'],opt)
   if(uuid.status!==0||!uuid.stdout.trim()||!fs.readFileSync('.runtime/data/auto.cnf','utf8').includes(uuid.stdout.trim()))throw Error('拒绝关闭未知数据库')
   const result=spawnSync(path.join(bin,'mysqladmin.exe'),[...args,'shutdown'],opt)
   if(result.status!==0)throw Error(result.stderr)
 }
}
try{
 await checkPorts()
 if(['stop','reset','build'].includes(mode)){
   await closeProject()
   if(mode==='reset')await ensureReset()
 }
 if(mode==='center'){
   if(!await status()){
     const fd=fs.openSync('.runtime/center.log','a')
     const proc=spawn(process.execPath,['tools/server.mjs'],{windowsHide:true,stdio:['ignore',fd,fd],detached:true})
     proc.unref()
     for(let n=0;n<50&&!await openPort(18290);n++)await sleep(240)
     if(!await status())throw Error('无法启动，详情请查看 .runtime/center.log')
   }else{
     await fetch(url+'/quick',{method:'POST',headers:{'Origin':url,'X-Eco-Action':'run'}})
   }
   console.log(url)
 }else if(['start','build','reset'].includes(mode)){
   await start(false,mode==='build')
   console.log('http://localhost:18280/ads/')
 }else if(mode==='stop'){console.log('已停止项目服务。')}
 else throw Error('未知启动模式')
}catch(e){console.error(e.message);process.exitCode=1}