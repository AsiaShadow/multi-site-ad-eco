// Exercise the live patch only against a disposable loopback installation of the previous package.
import fs from 'node:fs'
import path from 'node:path'
import {X509Certificate,createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {setTimeout as wait} from 'node:timers/promises'
import {chromium} from 'playwright-core'
import {edgePath} from './infra.mjs'
const base=path.resolve('.runtime/ws-login-patch'),app=base+'/ads',patch=base+'/ads-login-update'
const read=file=>fs.readFileSync(app+'/'+file)
const url=JSON.parse(read('config.json')).publicOrigin+'/ads/'
assert.equal(url,'https://127.0.0.1:25643/ads/')
const key=new X509Certificate(read('private/site-public.cer')).publicKey.export({type:'spki',format:'der'})
const spki=createHash('sha256').update(key).digest('base64')
const files=['config.json','ads.war','checksums.json','private/login.txt','private/state.json','private/run/conf/site.p12',
  'private/run/webapps/ads/WEB-INF/runtime.properties','private/transfer/mall.join.json','private/transfer/news.join.json','private/transfer/reels.join.json']
const snapshot=()=>files.map(file=>createHash('sha256').update(read(file)).digest('hex'))
const original=snapshot()
function run(name){
 const result=spawnSync('cmd.exe',['/d','/c',name+'.cmd'],{cwd:patch,env:{...process.env,ADECO_NO_PAUSE:'1'},encoding:'utf8',windowsHide:true,timeout:30000})
 if(result.status!==0)throw Error((result.stdout||'')+(result.stderr||'')+String(result.error||''))
 assert.deepEqual(snapshot(),original,'Server configuration or seed credentials changed')
 console.log('PASS',name,'configuration unchanged')
}
const browser=await chromium.launch({executablePath:edgePath(),headless:true,args:['--ignore-certificate-errors-spki-list='+spki,'--no-proxy-server']})
try{
 const active=await browser.newPage()
 active.setDefaultTimeout(16000)
 const {user,password}=JSON.parse(read('private/state.json')).accounts.find(a=>a.user==='admin')
 async function login(p){
  await p.locator('input[autocomplete=username]').fill(user)
  await p.locator('input[autocomplete=current-password]').fill(password)
  await p.locator('.sign button.primary').click()
  if(p.viewportSize().width<600)await p.getByRole('button',{name:'展开菜单',exact:true}).click()
  await p.locator('nav button').filter({hasText:'站点地址'}).waitFor()
 }
 async function seePage(demo,shot=false){
  const p=await browser.newPage({viewport:{width:1440,height:930}})
  p.setDefaultTimeout(15000)
  try{
   for(let i=0;i<8;i++){
    await p.goto(url+'?ui-check='+Date.now())
    await p.locator('.sign input[autocomplete=username]').waitFor()
    if((await p.locator('.sign .demo').count()>0)===demo)break
    await wait(1400)
   }
   assert.equal(await p.locator('.sign .demo button').count(),demo?3:0)
   if(!demo){
    if(shot)await p.screenshot({path:base+'/updated.png'})
    assert.doesNotMatch(await p.locator('.sign').innerText(),/演示身份|演示发布商|本地演示环境/)
    for(const name of ['news','reels','admin']){
      await p.locator('input[autocomplete=username]').fill(name)
      assert.equal(await p.locator('input[autocomplete=current-password]').inputValue(),'')
      assert.equal(await p.locator('.sign select').count(),0)
    }
    await p.getByRole('button',{name:'申请机构运营席位'}).click()
    await p.locator('.sign select').first().waitFor()
    await p.getByRole('button',{name:'返回登录'}).click()
    await p.setViewportSize({width:390,height:844})
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=390))
    await login(p)
    console.log('PASS manual login and registration switch, mobile layout')
   }
  }finally{await p.close()}
 }
 run('02-rollback')
 await active.goto(url)
 await login(active)
 await seePage(true)
 run('01-update')
 run('01-update')
 await seePage(false,true)
 run('02-rollback')
 await seePage(true)
 run('01-update')
 await seePage(false)
 await active.reload()
 await active.locator('nav button').filter({hasText:'站点地址'}).waitFor()
 console.log('PASS pre-update session persisted across patch and rollback')
}finally{await browser.close()}
