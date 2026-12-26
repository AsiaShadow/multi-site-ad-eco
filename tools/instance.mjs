import fs from 'node:fs'
import {randomUUID} from 'node:crypto'
import {openPort} from './infra.mjs'
import {pathToFileURL} from 'node:url'

export function identity(){
  const file='.runtime/instance.id'
  fs.mkdirSync('.runtime',{recursive:true})
  if(!fs.existsSync(file))fs.writeFileSync(file,randomUUID(),{flag:'wx'})
  return fs.readFileSync(file,'utf8').trim()
}
export async function checkPorts(){
  const id=identity()
  for(const port of [18280,18281,18290,18336,18285,18286]){
    if(!await openPort(port))continue
    let ours=false
    try{
      if(port===18336){
        // database.mjs and launcher.mjs additionally authenticate and verify the server UUID.
        ours=fs.existsSync('.runtime/data/auto.cnf')&&fs.existsSync('.runtime/private.json')
      }else if(port===18285||port===18286){
        ours=await openPort(port-5)
      }else{
        const center=port===18290
        const r=await fetch('http://127.0.0.1:'+port+(center?'/status':'/ads/instance.txt'),{redirect:'error',signal:AbortSignal.timeout(3500)})
        ours=r.ok&&(center?(await r.json()).instance:await r.text())===id
      }
    }catch{}
    if(!ours)throw Error('端口 '+port+' 已被其他实例占用，未操作该服务。')
  }
}
if(import.meta.url===pathToFileURL(process.argv[1]).href){
  try{await checkPorts()}catch(e){console.error(e.message);process.exitCode=1}
}
