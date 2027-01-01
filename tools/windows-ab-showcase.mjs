// Open actual fresh-install scenarios in disposable, localhost-only Windows deployments.
// Read through the normal UI. Never submit a moderation decision, grant consent or click an ad.
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import {X509Certificate,createHash} from 'node:crypto'
import {chromium} from 'playwright-core'
import {edgePath} from './infra.mjs'
import {demoPassword} from './windows/demo-users.mjs'
const root=path.resolve(process.argv[2])
assert(path.dirname(root)===path.resolve('.runtime')&&/^ws-ab-[a-z0-9]{3,14}$/.test(path.basename(root)))
const jobs=[
 ['ads','admin','/','.metrics .metric',4],
 ['mall','buyer','/history','.hist-card',16],
 ['news','editor','/editor','[data-testid^="review-item-"]',3],
 ['reels','reviewer','/review','.q-item',3]
]
const pins=[],urls={}
for(const [index,[site]] of jobs.entries()){
 const dir=path.join(root,index?'B':'A',site)
 const {config,bind,installed}=JSON.parse(fs.readFileSync(path.join(dir,'private/state.json'),'utf8').replace(/^\uFEFF/,''))
 const origin='https://'+(index?'localhost':'127.0.0.1')+':'+(18443+index)
 assert(bind==='127.0.0.1'&&installed&&config.publicOrigin===origin)
 urls[site]=origin+'/'+site+'/'
 const cert=new X509Certificate(fs.readFileSync(path.join(dir,'private/site-public.cer')))
 pins.push(createHash('sha256').update(cert.publicKey.export({type:'spki',format:'der'})).digest('base64'))
}
const browser=await chromium.launch({executablePath:edgePath(),headless:true,args:['--ignore-certificate-errors-spki-list='+pins.join(','),'--no-proxy-server']})
const evidence=path.join(root,'proof')
try{
 for(const [site,user,view,selector,min] of jobs){
   const ctx=await browser.newContext({viewport:{width:1420,height:908},locale:'zh-CN'})
   const p=await ctx.newPage()
   p.setDefaultTimeout(15000)
   const errors=[]
   p.on('pageerror',e=>errors.push(e.name))
   await p.route('**/*',route=>Object.values(urls).some(s=>route.request().url().startsWith(s))?route.continue():route.abort())
   try{
    await p.goto(urls[site]+'health')
    const response=await p.evaluate(async({address,user,password})=>{
      const resp=await fetch(address+'api/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:user,password})})
      return resp.ok?(await resp.json()).username:null
    },{address:urls[site],user,password:demoPassword})
    assert.equal(response,user,site+' demo login')
    await p.goto(urls[site]+'#'+view)
    const items=p.locator(selector)
    await items.nth(min-1).waitFor({state:'attached'})
    await items.first().waitFor()
    if(site==='ads'){
      assert.match(await p.locator('.metrics').innerText(),/[1-9]/)
      await p.locator('nav button').filter({hasText:'数据报表'}).click()
      await p.getByText('查看示例数据',{exact:true}).waitFor()
      await p.locator('.report-kpis').waitFor()
      await p.waitForFunction(()=>Array.from(document.querySelectorAll('.report-kpis strong')).some(e=>/[1-9]/.test(e.textContent||'')))
      assert.match(await p.locator('.report-kpis').innerText(),/[1-9]/)
    }else if(site==='mall'){
      await p.waitForFunction(()=>Array.from(document.querySelectorAll('.hist-card img')).slice(0,4).filter(i=>i.complete&&i.naturalWidth>0).length===4)
    }else if(site==='news'){
      await items.first().click()
      await p.getByTestId('review-reject').waitFor()
      assert.match(await p.locator('body').innerText(),/沿河跑道|电车经过|营地收帐/)
    }else{
      await items.first().click()
      assert.match(await items.first().innerText(),/创作练习/)
      await p.waitForFunction(()=>document.querySelector('.detail-pane video')?.videoWidth>0)
      await p.getByText('通过并公开',{exact:true}).waitFor()
    }
    await p.evaluate(async()=>{await document.fonts.ready;await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))})
    assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),site+' desktop overflow')
    await p.screenshot({path:path.join(evidence,'demo-'+site+'.jpg'),quality:88,animations:'disabled'})
    assert.deepEqual(errors,[])
    console.log('PASS',site,user,'#'+view,'visible and usable from the deployed seed')
   }catch(e){
     await p.screenshot({path:path.join(evidence,'issue-'+site+'.jpg'),quality:80}).catch(()=>{})
     console.error('Failed',site,selector,await p.locator(selector).count(),errors)
     throw e
   }finally{await ctx.close()}
 }
}finally{await browser.close()}