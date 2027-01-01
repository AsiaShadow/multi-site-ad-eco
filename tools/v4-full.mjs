// Only runs the local build, the dedicated QA databases and fresh loopback HTTPS installations.
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import {spawn,spawnSync} from 'node:child_process'
import {randomBytes} from 'node:crypto'
import {openPort,start,sandbox} from './infra.mjs'

const node=process.execPath, tmp=path.resolve('.runtime'), out=path.resolve('test-results')
fs.mkdirSync(tmp,{recursive:true})
fs.mkdirSync(out,{recursive:true})
Object.assign(process.env,{TMP:tmp,TEMP:tmp,ECO_ACCEPTANCE:'ux',PYTHONIOENCODING:'utf-8',npm_config_cache:path.join(tmp,'npm')})
const options=process.argv.slice(2)
const complete=!options.includes('--probe')&&!options.includes('--units')
const nav=path.join(out,'V4.0-验收总览.html')
const journal=[]
let issue=false
function progress(title,failed=false){
 if(!complete)return
 journal.push(title)
 const line=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
 const links=fs.readdirSync(out).filter(n=>/^(?:v[34]-\d{13}|\d{17})$/.test(n)&&fs.existsSync(path.join(out,n,'report.html'))&&fs.statSync(path.join(out,n,'report.html')).mtimeMs>=started).map(n=>'<li><a href="'+n+'/report.html">'+n+'</a></li>')
 fs.writeFileSync(nav,'<!doctype html><meta charset="utf-8"><title>V4.0 验收进度</title><style>body{max-width:850px;width:90%;margin:50px auto;background:#f4f7fb;color:#193452;font:16px/1.9 system-ui}li{overflow-wrap:anywhere}a{color:#1459c0}</style><h1>V4.0 · '+(failed?'验收未完成':'正在运行')+'</h1><p>本轮开始于 '+new Date(started).toLocaleString('zh-CN')+'。未执行和阻塞的项目不计为通过。刷新可查看进度。</p><ol>'+journal.map(t=>'<li>'+line(t)+'</li>').join('')+'</ol><ul>'+links.join('')+'</ul>')
}
const started=Date.now()
const run=async(name,exe,args)=>{
 const file=path.join(tmp,'v4-'+name+'.log')
 const pipe=fs.createWriteStream(file)
 const proc=spawn(exe,args,{windowsHide:true,stdio:['ignore','pipe','pipe']})
 const done=new Promise((yes,no)=>{pipe.once('finish',yes);pipe.once('error',no)})
 for(const src of [proc.stdout,proc.stderr])src.on('data',data=>{pipe.write(data);process.stdout.write(data)})
 let code
 try{code=await new Promise((yes,no)=>{proc.once('close',yes);proc.once('error',no)})}
 finally{pipe.end();await done}
 const log=fs.readFileSync(file,'utf8')
 if(code!==0)throw Error('检查失败，日志见 '+file)
 return log
}
const id=(s,pattern)=>{const value=s.match(pattern)?.[1];assert(value,'未能定位本轮报告');return value}
const units=async()=>{
 await run('unit',node,['--test','tools/api.test.mjs','tools/paths.test.mjs','tools/report-examples.test.mjs'])
 await run('python',process.env.ECO_PYTHON||'python',['-B','tools/provider_report_test.py'])
}
const probe=async()=>{
 const web=path.join(tmp,'tomcat/webapps/ads/WEB-INF'),dest=path.join(tmp,'v4-probe')
 fs.mkdirSync(dest,{recursive:true})
 const jdk=name=>process.env.ECO_JDK?path.join(process.env.ECO_JDK,'bin',name+'.exe'):name
 const cp=path.join(web,'classes')+path.delimiter+path.join(web,'lib','*')
 await run('javac',jdk('javac'),['--release','21','-proc:none','-encoding','UTF-8','-cp',cp,'-d',dest,'tools/CommerceProbeTest.java'])
 await run('probe',jdk('java'),['-cp',dest+path.delimiter+cp,'eco.CommerceProbeTest'])
}
const lab=async()=>{
 for(const port of [19080,19081,19082,19083,19440,19441,19442,19443,19444,19445,18321])
  assert(!await openPort(port),'请先等待其他独立测试结束，端口占用 '+port)
 const shell=spawnSync('pwsh',['-NoProfile','-Command','exit 0'],{windowsHide:true}).status===0?'pwsh':'powershell.exe'
 const name='v4'+randomBytes(3).toString('hex')
 return id(await run('lab-'+name,shell,['-NoProfile','-File','tools/v3-clean.ps1','-Run',name]),/test-results[\\/](v3-\d{13})/)
}
const lock=path.join(tmp,'acceptance.lock')
assert(!fs.existsSync(path.join(out,'.running')),'测试中心正在运行，请等待其结束')
const fd=fs.openSync(lock,'wx')
try{
 fs.writeFileSync(fd,''+process.pid)
 progress('正在核对服务版本和接口样例。')
 if(options.includes('--probe'))await probe()
 else{
  await start()
  await start(true)
  const specUrl=sandbox+'/ads/api/v3/adpulse-api.json'
  const spec=await fetch(specUrl).then(r=>r.json())
  assert.equal(spec.info?.version,'4.0.0','请先构建并启动 V4.0')
  assert.deepEqual(spec,JSON.parse(fs.readFileSync('docs/v4.0/adpulse-api.json')),'接入文档与运行版本不一致')
  if(options.includes('--units'))await units()
  else{
   progress('正在检查四站功能、页面与响应速度。')
   console.log('1/5  四站功能、页面和压力回归')
   const full=id(await run('full',node,['tools/check.mjs','full']),/test-results[\\/](\d{17})/)
   progress('四站回归通过。正在运行 接入简化版专项、本地工具检查与独立 HTTPS 验收。')
   const local=async()=>{
    console.log('2/5  接入、授权、证据和媒体交互')
    const specId=id(await run('spec',node,['tools/v4-accept.mjs']),/test-results[\\/](v4-\d{13})/)
    console.log('3/5  接口、数据适配器和本地 TLS 验权')
    await units();await probe()
    progress('接入简化版专项、脚本与本地 TLS 验权通过。')
    return specId
   }
   // Only the full regression and the independent lab share a fixture port.
   // Both below run after the full regression. Their database names and ports are separate.
   console.log('同步启动独立 HTTPS 安装和四库恢复')
   const results=await Promise.allSettled([local(),lab(),run('showcase',node,['tools/showcase-test.mjs'])])
   const problem=results.find(task=>task.status==='rejected')
   if(problem)throw problem.reason
   const [p0,https]=results.map(task=>task.value)
   console.log('4/5  独立 HTTPS 安装和四库恢复已完成')
   console.log('5/5  生成验收总览')
   await run('report',node,['tools/v4-report.mjs',full,p0,https])
   if(!options.includes('--no-open'))spawn('explorer.exe',[path.join(out,'V4.0-验收总览.html')],{windowsHide:true,stdio:'ignore'}).unref()
  }
 }
}catch(e){
 issue=true
 progress('本轮中止。'+e.message.slice(0,240),true)
 throw e
}finally{
 fs.closeSync(fd);fs.unlinkSync(lock)
 if(complete&&issue&&!options.includes('--no-open')&&fs.existsSync(nav))spawn('explorer.exe',[nav],{windowsHide:true,stdio:'ignore'}).unref()
}
