import fs from 'node:fs'
import path from 'node:path'
import {setTimeout as wait} from 'node:timers/promises'
import {spawn,spawnSync} from 'node:child_process'
import {randomBytes} from 'node:crypto'
import {openPort,ready,sandbox} from './infra.mjs'
import assert from 'node:assert/strict'

const root='test-results'
const tmp=path.resolve('.runtime')
const env={...process.env,TEMP:tmp,TMP:tmp,ECO_ACCEPTANCE:'ux',npm_config_cache:path.join(tmp,'npm')}
fs.mkdirSync(tmp,{recursive:true})
fs.mkdirSync(root,{recursive:true})
const node=process.execPath
const run=(exe,args,log='',echo=true)=>{
 const result=spawnSync(exe,args,{env,windowsHide:true,encoding:'utf8',stdio:log?'pipe':'inherit',maxBuffer:8*1024*1024})
 const content=log?(result.stdout||'')+(result.stderr||''):''
 if(log)fs.writeFileSync(path.join(tmp,log),content)
 if(log&&(echo||result.status!==0))console.log(content.slice(-1800))
 if(result.error)throw result.error
 if(result.status!==0)throw Error('检查未通过，请查看 '+(log?'.runtime/'+log:args[0]))
 return content
}
const runs=()=>fs.readdirSync(root).filter(id=>/^\d{17}$/.test(id))
async function independent(shell,id){
 const file=path.join(tmp,'r8-https-'+id+'.log')
 const proc=spawn(shell,['-NoProfile','-File','tools/v3-clean.ps1','-Run',id],{env,windowsHide:true,stdio:['ignore','pipe','pipe']})
 const stream=fs.createWriteStream(file)
 const done=new Promise((resolve,reject)=>{stream.once('finish',resolve);stream.once('error',reject)})
 const exit=new Promise((resolve,reject)=>{proc.once('close',resolve);proc.once('error',reject)})
 for(const pipe of [proc.stdout,proc.stderr])pipe.on('data',buf=>{process.stdout.write(buf);stream.write(buf)})
 let code
 try{code=await exit}finally{stream.end();await done}
 if(code!==0)throw Error('独立测试未完成，请查看 '+file)
 return fs.readFileSync(file,'utf8')
}
const existing=new Set(runs())
const value=process.argv.find(a=>a.startsWith('--full-id='))?.split('=')[1]
let full=value
const lock=path.join(tmp,'acceptance.lock')
let acquired=false
try{
 assert.ok(!fs.existsSync(lock),'另一轮验收尚未结束，请勿重复启动')
 fs.writeFileSync(lock,String(process.pid),{flag:'wx'});acquired=true
 if(!value){
   console.log('1/4　检查已构建的四站和桌面交互')
   run(node,['tools/check.mjs','full'])
   full=runs().find(id=>!existing.has(id))
 }
 assert.ok(/^\d{17}$/.test(full||'')&&(!value||existing.has(full)),'未找到四站报告')
 const summaryFile=path.join(root,full,'summary.json')
 const join=process.argv.includes('--join')&&value&&fs.existsSync(path.join(root,'.running'))
 function validate(){
  const summary=JSON.parse(fs.readFileSync(summaryFile))
  assert.ok(summary.mode==='full'&&!summary.fail&&!summary.skip,'请先处理四站测试失败项')
 }
 if(!join)validate()
 else await ready(sandbox)
 console.log('2/4　会话、路径和报表适配器')
 run(node,['--test','tools/api.test.mjs','tools/paths.test.mjs'],'r8-unit.log')
 run(process.env.ECO_PYTHON||'python',['-B','tools/provider_report_test.py'],'r8-provider.log')
 for(const p of [19080,19081,19082,19083,19440,19441,19442,19443,19444,19445,18321]){
   assert.ok(!await openPort(p),p+' 端口被占用，请等待当前测试结束')
 }
 const id='p2'+randomBytes(3).toString('hex')
 console.log('3/4　全新解压安装、HTTPS 接入、恢复演练　'+id)
 console.log('本轮专项日志 .runtime/r8-https-'+id+'.log')
 const shell=spawnSync('pwsh',['-NoProfile','-Command','exit 0'],{windowsHide:true}).status===0?'pwsh':'powershell.exe'
 const output=await independent(shell,id)
 if(join)for(let n=0;n<180&&!fs.existsSync(summaryFile);n++)await wait(2000)
 validate()
 const lab=output.match(/test-results\/(v3-\d{13})/)?.[1]
 assert.ok(lab,'未找到 HTTPS 报告')
 console.log('4/4　汇总报告　'+full+' '+lab)
 run(node,['tools/v3-report.mjs',full,lab,'--addresses'])
 const report=path.resolve(root,'V3-Addresses.html')
 console.log(report)
 if(!process.argv.includes('--no-open'))spawn('explorer.exe',[report],{stdio:'ignore',windowsHide:true}).unref()
}finally{if(acquired)fs.unlinkSync(lock)}
