import fs from 'node:fs'
import path from 'node:path'
import {suite} from './suite.mjs'
import {root} from './infra.mjs'
import {pathToFileURL} from 'node:url'

fs.mkdirSync(root,{recursive:true})
const lock=path.join(root,'.running')
export const template=()=>fs.readFileSync('tools/center.html','utf8')
export function recent(){
 return fs.readdirSync(root).filter(x=>/^\d{17}$/.test(x)).sort().reverse().map(id=>{
   try{return JSON.parse(fs.readFileSync(path.join(root,id,'summary.json')))}catch{return null}
 }).filter(Boolean)
}
export function runChecks(mode,update=()=>{}){
 if(!['quick','full'].includes(mode))throw Error('测试模式无效')
 if(fs.existsSync(lock)){
   const pid=Number(fs.readFileSync(lock,'utf8'))
   let active=false
   if(pid>0)try{process.kill(pid,0);active=true}catch(e){active=e.code!=='ESRCH'}
   if(active)throw Error('另一个测试任务正在运行，请等待完成。')
   fs.unlinkSync(lock)
 }
 fs.writeFileSync(lock,''+process.pid,{flag:'wx'})
 const start=Date.now(),id=new Date(start).toISOString().replace(/\D/g,'')
 const dir=path.join(root,id)
 const result={id,start,mode,services:{},tests:[],phase:'准备启动',running:true}
 async function run(){
   try{
    fs.mkdirSync(dir)
    update(result)
    await suite(result,dir,()=>update(result))
   }catch(e){
    result.tests.push({group:'执行环境',title:'未完成测试流程',status:'fail',detail:String(e.message).replace(/[a-f0-9]{40,}/ig,'[已隐藏]').slice(0,900)})
   }finally{
    try{
     result.duration=Date.now()-start
     result.phase='已完成';result.running=false
     for(const t of result.tests)if(t.status==='running')t.status='skip'
     const {tests,services,logs,...summary}=result
     for(const state of ['pass','fail','skip'])summary[state]=tests.filter(i=>i.status===state).length
     fs.writeFileSync(path.join(dir,'report.json'),JSON.stringify(result,null,2))
     const json=JSON.stringify(result).replaceAll('<','\\u003c')
     fs.writeFileSync(path.join(dir,'report.html'),template().replace('/*RESULT*/null',()=>json))
     fs.writeFileSync(path.join(dir,'summary.json'),JSON.stringify(summary))
     update(result)
    }finally{fs.unlinkSync(lock)}
   }
   return result
 }
 return run()
}
if(import.meta.url===pathToFileURL(process.argv[1]).href){
 let last
 const result=await runChecks(process.argv[2]||'full',r=>{if(last!==r.phase){console.log(r.phase);last=r.phase}})
 const bad=result.tests.filter(t=>t.status!=='pass')
 console.log('Tests:',result.tests.length,'Issues:',bad.length,'test-results/'+result.id+'/report.html',bad)
 if(bad.length)process.exitCode=1
}