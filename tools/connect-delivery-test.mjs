// Offline validation of the actual operator archive. No operating system scripts are started.
import {chromium} from 'playwright-core'
import {edgePath} from './infra.mjs'
import {spawnSync} from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import {pathToFileURL,fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
const dir='.runtime/connect-work'
const tmp=fs.mkdtempSync(dir+'/交付 验证-')
const archive='releases/AdEco-V4.0-Connect-交付包.zip'
const pack=spawnSync(process.env.ECO_PYTHON||'python',['-B','-c',[
 'import sys, zipfile, pathlib',
 'for idx, name in enumerate(sys.argv[1:3]):',
 '    root = pathlib.Path(sys.argv[3]).resolve()',
 '    if idx: root = root / "公开"',
 '    with zipfile.ZipFile(name) as z:',
 '        for item in z.namelist():',
 '            assert (root / item).resolve().is_relative_to(root)',
 '        z.extractall(root)'
].join('\n'),archive,tmp+'/AdEco-Partners-V4.0-Connect.zip',tmp],{windowsHide:true,encoding:'utf8'})
assert.equal(pack.status,0,pack.stderr)
function sums(folder){
 const lines=fs.readFileSync(folder+'/SHA256SUMS.txt','utf8').trim().split(/\r?\n/)
 for(const line of lines){
  const [hash,file]=line.split('  ')
  const data=fs.readFileSync(path.join(folder,file))
  assert.equal(hash,createHash('sha256').update(data).digest('hex'))
 }
 return lines.length
}
assert.equal(sums(tmp),24)
assert.equal(sums(tmp+'/Windows部署'),8)
assert.equal(sums(tmp+'/公开'),2)
const browser=await chromium.launch({executablePath:edgePath(),headless:true})
try{
 const p=await browser.newPage({viewport:{width:1350,height:1050}})
 p.setDefaultTimeout(9000)
 const errors=[],network=[]
 p.on('pageerror',e=>errors.push(e.message))
 p.on('request',r=>{if(/^https?:/i.test(r.url()))network.push(r.url())})
 async function links(){
  const urls=await p.locator('a[href]').evaluateAll(a=>a.map(e=>e.href))
  for(const u of urls){
   const info=new URL(u)
   assert.equal(info.protocol,'file:')
   const file=fileURLToPath(u)
   assert(fs.statSync(file).isFile(),file)
   if(info.hash&&!file.endsWith('接口速查.html'))assert(fs.readFileSync(file,'utf8').includes('id="'+info.hash.slice(1)+'"'),u)
  }
 }
 for(const page of ['releases/V4.0-打开交付.html',tmp+'/00-打开交付.html']){
  const url=pathToFileURL(path.resolve(page)).href
  await p.goto(url)
  await links()
  assert.equal(await p.locator('.row a').count(),24)
  assert.equal(await p.locator('.shots img').count(),4)
  await p.evaluate(async()=>{for(const pic of document.images) await pic.decode()})
  assert.equal(await p.locator('.audit div').count(),15)
  await p.locator('#audit summary').click()
  assert(!/@@/.test(await p.locator('body').innerText()))
  for(const w of [1350,860,820,390,320]){
    await p.setViewportSize({width:w,height:984})
    assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'portal '+w)
    if(w===1350&&page.startsWith('releases/'))await p.screenshot({path:dir+'/start.png',fullPage:true})
  }
  await p.locator('a[href$="部署助手.html"]').click()
  await p.locator('#paired').waitFor()
  await p.goto(url)
  await p.getByRole('link',{name:'看三种接入流程'}).click()
  await p.locator('#p5').waitFor()
  assert(p.url().endsWith('#p5'))
  assert.equal(await p.locator('article').count(),30)
  await links()
 }
 await p.goto(pathToFileURL(path.resolve(tmp,'公开/开始接入.html')).href)
 await p.locator('[data-k=commerce]').click()
 await links()
 await p.locator('[data-k=publisher]').click()
 await links()
 assert.deepEqual(network,[])
 assert.deepEqual(errors,[])
 console.log('PASS operator links + extracted delivery with all guides, 24 references, offline navigation and mobile layouts')
}finally{await browser.close()}