// Offline guide audit. Does not connect to the addresses entered in the form.
import fs from 'node:fs'
import path from 'node:path'
import {pathToFileURL,fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'
import {chromium} from 'playwright-core'
import {edgePath} from './infra.mjs'
const source=process.argv[2]||'releases/AdEco-Windows-Server-V4.0-Connect'
const destination='.runtime/connect-work'
const browser=await chromium.launch({executablePath:edgePath(),headless:true})
try{
 const page=await browser.newPage({viewport:{width:1380,height:920},acceptDownloads:true})
 const errors=[],network=[]
 page.on('request',r=>{if(/^https?:/i.test(r.url()))network.push(r.url())})
 page.on('pageerror',e=>errors.push(String(e)))
 page.setDefaultTimeout(7500)
 await page.goto(pathToFileURL(path.resolve(source,'部署助手.html')).href)
 const paired=page.locator('#paired')
 await paired.waitFor()
 const steps=await paired.innerText()
 assert(steps.includes('00_生成双机部署包.cmd')&&steps.includes('A.zip')&&steps.includes('B.zip'))
 assert(steps.includes('00_一键部署.cmd')&&steps.includes('02_检查状态.cmd')&&steps.includes('缩略图'))
 assert(!/\.join\.json|mall-public\.cer|ads-config\.json|DEMO/.test(await page.locator('body').innerText()))
 assert(!await page.locator('#hostA').isVisible())
 for(const w of [1380,390,320]){
   await page.setViewportSize({width:w,height:900})
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'双机说明宽度 '+w)
   await page.screenshot({path:destination+'/guide-paired-'+w+'.png',fullPage:true})
 }
 await page.locator('#advanced > summary').click()
 assert(!await page.locator('#export').isVisible())
 assert.equal(await page.locator('#export').isDisabled(),true)
 assert.equal(await page.locator('#files a').count(),4)
 if(!path.resolve(source).endsWith(path.join('windows','connect'))){
  assert(fs.existsSync(path.resolve(source,'00_生成双机部署包.cmd')),'双机入口未随包发布')
  for(const url of await page.locator('a[href]').evaluateAll(links=>links.map(a=>a.href))){
   if(!url.startsWith('file:'))continue
   assert(fs.existsSync(fileURLToPath(url)),'Missing file '+url)
  }
 }
 await page.fill('#hostA','192.0.2.20');await page.fill('#hostB','192.0.2.21')
 assert(await page.locator('#export').isEnabled())
 assert.deepEqual(await page.locator('#starter a').evaluateAll(list=>list.map(x=>x.href)),
   ['publisher','commerce','merchant'].map(k=>'https://192.0.2.20:18443/ads/connect/#'+k))
 await page.locator('#manual > summary').click()
 const [download]=await Promise.all([page.waitForEvent('download'),page.click('#export')])
 const json=JSON.parse(fs.readFileSync(await download.path(),'utf8'))
 assert.deepEqual(json,{publicOrigin:'https://192.0.2.20:18443',browserOrigin:'https://192.0.2.20:18443',apiBase:'https://192.0.2.20:18443/ads/api',
   origins:{mall:'https://192.0.2.21:18444',news:'https://192.0.2.21:18445',reels:'https://192.0.2.21:18446'}})
 for(const w of [1380,390,320]){
  await page.setViewportSize({width:w,height:900})
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Overflow '+w)
  await page.screenshot({path:destination+'/guide-'+w+'.png',fullPage:true})
 }
 await page.fill('#port2','18444')
 assert(await page.locator('#export').isDisabled())
 assert.equal(await page.locator('#starter a').count(),0)
 await page.check('#split');await page.fill('#news','news.example.org')
 assert(await page.locator('#export').isEnabled())
 await page.fill('#hostA','http://192.0.2.20:8000')
 assert(await page.locator('#export').isDisabled())
 assert.deepEqual(errors,[])
 assert.deepEqual(network,[])
 console.log('PASS paired workflow, legacy deployment links, offline address export, independent third-party URLs, conflicts and mobile layout')
}finally{await browser.close()}
