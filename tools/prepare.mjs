import './project-paths.mjs'
import fs from 'node:fs'
import path from 'node:path'
import {createHash} from 'node:crypto'
import {spawnSync} from 'node:child_process'
import {edgePath} from './infra.mjs'

function run(exe,args,cwd='.'){
  const p=spawnSync(exe,args,{cwd,windowsHide:true,stdio:'inherit'})
  if(p.status!==0)throw p.error||Error(exe+' 安装失败，退出码 '+p.status)
}
for(const dir of ['.','ads/frontend','mall/frontend','news/frontend','reels/frontend']){
  const file=name=>path.join(dir,name)
  const key=createHash('sha256').update(process.versions.node.split('.')[0])
  for(const name of ['package.json','package-lock.json'])key.update(fs.readFileSync(file(name)))
  const digest=key.digest('hex')
  const mark=file('node_modules/.eco-install')
  const pkg=JSON.parse(fs.readFileSync(file('package.json')))
  const present=Object.keys({...pkg.dependencies,...pkg.devDependencies}).every(n=>fs.existsSync(file('node_modules/'+n+'/package.json')))
  if(present&&fs.existsSync(mark)&&fs.readFileSync(mark,'utf8')===digest)continue
  console.log('npm ci',dir)
  // The sample videos are included, so ffmpeg-static need not download an encoder.
  run('cmd.exe',['/d','/c','npm.cmd','ci','--include=dev','--no-fund','--no-audit',...(dir==='reels/frontend'?['--ignore-scripts']:[])],dir)
  fs.writeFileSync(mark,digest)
}
if(!edgePath()){
  console.log('安装项目专用 Chromium 测试浏览器')
  run(process.execPath,['node_modules/playwright-core/cli.js','install','chromium','--only-shell'])
  if(!edgePath())throw Error('找不到浏览器，请指定 ECO_BROWSER。')
}
console.log('浏览器',edgePath())
