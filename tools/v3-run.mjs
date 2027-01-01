import {start,openPort,run} from './infra.mjs'
import fs from 'node:fs'
import path from 'node:path'
import {spawn} from 'node:child_process'
for(const p of [19080,19081,19082,19083,19440,19441,19442,19443,19444,19445]){
  if(await openPort(p))throw Error('端口占用，未启动实验 '+p)
}
if(fs.existsSync('test-results/.running'))throw Error('请先等待四站回归完成')
await start()
await run('bundle')
await run('v3-lab','--install-lab')
const before=Date.now()
try{await run('v3-test')}
finally{
  const id=fs.readdirSync('test-results').filter(x=>/^v3-\d+$/.test(x)&&Number(x.slice(3))>=before).sort().at(-1)
  if(id){
    const report=path.resolve('test-results',id,'report.html')
    if(fs.existsSync(report)){
      console.log(report)
      if(process.platform==='win32')spawn('explorer.exe',[report],{windowsHide:true,stdio:'ignore'})
    }
  }
}
