import { chromium } from 'playwright-core'
import { edgePath } from './infra.mjs'
import { pathToFileURL } from 'node:url'
import path from 'node:path'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const dir='releases/AdEco-Partners-V4.0-Web'
const dest='.runtime/connect-work'
fs.mkdirSync(dest,{recursive:true})
const browser=await chromium.launch({executablePath:edgePath(),headless:true})
try{
  const page=await browser.newPage({acceptDownloads:true,viewport:{width:1440,height:1080}})
  page.setDefaultTimeout(5000)
  const failed=[],network=[]
  page.on('pageerror',err=>failed.push(err.message))
  page.on('request',r=>{if(/^https?:/i.test(r.url()))network.push(r.url())})
  page.on('console',m=>{if(m.type()==='error')failed.push(m.text())})
  const url=pathToFileURL(path.resolve(dir,'开始接入.html')).href
  await page.goto(url)
  await page.locator('summary').click()
  const host=page.locator('#host'),start=page.locator('#start')
  for (const text of ['','http://ads.example.org:8443','javascript:alert(true)','https://a:b@ads.example.org','example.com?q=abc','example.org/ads/auth','https://127.0.0.1:77888/ads/','//host:123/x','ads.example.org:80\\a']){
    await host.fill(text);assert.equal(await start.getAttribute('href'),null,text)
  }
  for(const role of ['publisher','commerce','merchant']){
    await page.locator('[data-k='+role+']').click()
    await host.fill('192.0.2.1:18443')
    assert.equal(await start.getAttribute('href'),'https://192.0.2.1:18443/ads/#join-'+role)
    await host.fill('https://ads.example.org:8443/ads/connect/#commerce')
    assert.equal(await start.getAttribute('href'),'https://ads.example.org:8443/ads/#join-'+role)
    assert.equal(await page.locator('ol li').count(),3)
    assert.equal(await page.locator('[aria-pressed=true]').count(),1)
    const links=page.locator('#files a')
    const files={publisher:['publisher.zip'],commerce:['products.csv','commerce.zip'],merchant:[]}[role]
    assert.equal(await links.count(),files.length)
    for(let i=0;i<files.length;i++){
      const [grab]=await Promise.all([page.waitForEvent('download'),links.nth(i).click()])
      assert.equal(grab.suggestedFilename(),files[i])
      assert.deepEqual(fs.readFileSync(await grab.path()),fs.readFileSync(path.join(dir,files[i])))
    }
    await page.locator('select').first().selectOption('需人协助')
    const [json]=await Promise.all([page.waitForEvent('download'),page.locator('#save').click()])
    const body=fs.readFileSync(await json.path(),'utf8')
    assert(!body.includes('example.org'))
    const report=JSON.parse(body)
    assert.deepEqual(Object.keys(report),['version','role','steps'])
    assert.equal(report.role,role)
    assert.equal(Object.values(report.steps)[0],'需人协助')
    for(const w of [1280,780,711,640,390,320]){
      await page.setViewportSize({width:w,height:884})
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'overflow at '+w+' '+role)
      if(role==='commerce'&&[1280,390].includes(w))await page.screenshot({path:dest+'/partner-'+w+'.png',fullPage:true})
    }
  }
  await page.locator('[data-k=publisher]').click()
  assert.equal(await page.locator('select').first().inputValue(),'需人协助')
  await page.goto(url+'?new#commerce')
  assert.equal(await page.locator('[aria-pressed=true]').getAttribute('data-k'),'commerce')
  await page.locator('[data-k=merchant]').click()
  assert(!(await page.locator('#ref').isVisible()))
  await page.locator('[data-k=commerce]').click()
  assert((await page.locator('#ref').getAttribute('href')).endsWith('html#commerce'))
  await page.goto(pathToFileURL(path.resolve(dir,'接口速查.html')).href+'#publisher')
  const all=JSON.parse(fs.readFileSync('docs/v4.0/adpulse-api.json','utf8'))
  assert.equal(await page.locator('#filter').inputValue(),'publisher')
  assert.equal(await page.locator('[data-id=products]').count(),0)
  const data=page.locator('#data'),output=page.locator('#result')
  const run=async(msg)=>{await page.locator('#verify').click();assert((await output.innerText()).includes(msg),await output.innerText())}
  assert.equal(JSON.parse(await data.inputValue()).slot,'EXAMPLE_FEED')
  await data.fill('{"environment":"sandbox"}');await run('slot')
  await page.locator('#filter').selectOption('commerce')
  assert.equal(await page.locator('[data-id=ad-events]').count(),0)
  await data.fill('{"environment":"sandbox","slot":"DEMO_SLOT"}');await run('移除')
  await page.locator('#filter').selectOption('all')
  assert.equal(await page.locator('nav button').count(),17)
  for(const [route,entry] of Object.entries(all.paths)){
    await page.locator('[data-id="'+entry.post.operationId+'"]').click()
    const values=entry.post.requestBody.content['application/json']
    assert.deepEqual(JSON.parse(await data.inputValue()),values.example)
    assert.equal(await page.locator('#path').textContent(),'POST /ads/api/v3'+route)
    assert.equal(await page.locator('tbody tr').count(),Object.keys(values.schema.properties).length)
    await run('结构通过')
    for(const w of [320,390,960]){
      await page.setViewportSize({width:w,height:870})
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'overflow '+route+' '+w)
    }
    if(values.schema.oneOf){
      await data.fill(JSON.stringify({...values.example,productId:100}))
      await run('选择一个商品标识')
      const copy={...values.example}
      delete copy.sku
      await data.fill(JSON.stringify(copy))
      await run('选择一个商品标识')
    }
    await data.fill(JSON.stringify({...values.example,unexpected:'not_allowed'}))
    await run('未声明')
    await data.fill('{}');await run('缺少')
    await page.locator('#reset').click()
    await run('结构通过')
  }
  await page.locator('#q').fill('eventToken')
  assert.equal(await page.locator('nav button').count(),1)
  await page.locator('#q').fill('unknown-zzz')
  await page.locator('#missing').waitFor()
  await page.locator('#q').fill('');await page.locator('[data-id=ad-requests]').click()
  const value=JSON.parse(await data.inputValue())
  await data.fill(JSON.stringify({...value,context:{category:'audio',extra:'no'}}));await run('未声明')
  await data.fill(JSON.stringify({...value,slot:1}));await run('需要字符串')
  await data.fill('{');await run('解析')
  await page.locator('#reset').click()
  await page.setViewportSize({width:1280,height:920})
  await page.evaluate(()=>scrollTo(0,0))
  await page.screenshot({path:dest+'/partner-api.png',fullPage:true})
  console.log('PASS all 17 public examples, role filters, missing/extra/nested fields, type errors and private local validation')
  assert.deepEqual(network,[])
  assert.deepEqual(failed,[])
  console.log('PASS offline partner UI, 3 roles, private local feedback, 3 downloads, address guard, six viewport sizes and zero external requests')
}finally{await browser.close()}