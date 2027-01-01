// Deployment checks in isolated loopback-only packages. Creates a single synthetic publisher there.
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import https from 'node:https'
import {X509Certificate,createHash} from 'node:crypto'
import {chromium} from 'playwright-core'
import {edgePath} from './infra.mjs'
import {demoPassword,checkAccounts,loginText,roles} from './windows/demo-users.mjs'
const base=path.resolve(process.argv[2]),lab=path.resolve('.runtime')
assert(base.startsWith(lab+path.sep)&&path.basename(base).startsWith('ws-'))
const two=process.argv.includes('--dual')
const acmeLab=two&&/^ws-ab-tls\d+$/.test(path.basename(base))
const custom=two&&path.basename(base)==='ws-ab-pair03'
if(two)assert(/^ws-ab-[a-z0-9]{3,14}$/.test(path.basename(base)))
const rootFor=id=>two?path.join(base,id==='ads'?'A':'B'):base
const read=file=>JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''))
const all=['ads','mall','news','reels']
const creds={ads:'admin',mall:'merchant',news:'editor',reels:'reviewer'}
const configs={},fingerprints=[],results=[]
for(const id of all){
  const own=path.join(rootFor(id),id)
  const cfg=configs[id]=read(path.join(own,'config.json'))
  assert.equal(new URL(cfg.publicOrigin).hostname,two&&!custom&&!acmeLab&&id!=='ads'?'localhost':'127.0.0.1')
  if(custom)assert.equal(cfg.publicOrigin,'https://127.0.0.1:'+([28443,28444,20081,24361][all.indexOf(id)]))
  else if(two)assert.equal(cfg.publicOrigin,'https://'+(id==='ads'||acmeLab?'127.0.0.1':'localhost')+':'+(18443+all.indexOf(id)))
  if(acmeLab)assert.equal(read(path.join(own,'paired-install.json')).tlsMode,'loopback-acme')
  const cert=fs.readFileSync(acmeLab?path.join(rootFor(id),'AdEco-lab/root.crt'):path.join(own,'private/site-public.cer'))
  const spki=new X509Certificate(cert).publicKey.export({type:'spki',format:'der'})
  fingerprints.push(createHash('sha256').update(spki).digest('base64'))
  let cookie=''
  function request(url,data){
    return new Promise((yes,no)=>{
      const req=https.request(cfg.publicOrigin+'/'+id+'/'+url,{ca:cert,family:4,method:data?'POST':'GET',headers:{
        Cookie:cookie,Origin:cfg.publicOrigin,'Content-Type':'application/json'
      }},res=>{
        for(const value of res.headers['set-cookie']||[])if(value.startsWith('SESSION_'))cookie=value.split(';')[0]
        const chunks=[]
        res.on('data',buf=>chunks.push(buf))
        res.on('end',()=>{
          if(res.statusCode!==200)return no(Error(id+' /'+url+' HTTP '+res.statusCode))
          const body=Buffer.concat(chunks)
          try{yes(url.endsWith('.zip')?body:url==='health'||url.startsWith('api/')?JSON.parse(body):body.toString())}catch(e){no(e)}
        })
      })
      req.setTimeout(12000,()=>req.destroy(Error('timeout')))
      req.on('error',no)
      req.end(data?JSON.stringify(data):undefined)
    })
  }
  const accounts=read(path.join(own,'private/state.json')).accounts
  checkAccounts(id,accounts)
  assert.equal(new Set(accounts.map(a=>a.salt)).size,accounts.length)
  assert(accounts.every(a=>a.password===demoPassword))
  assert(fs.readFileSync(path.join(own,'private/login.txt'),'utf8')===loginText(id,accounts))
  const cred=accounts.find(a=>a.user===creds[id])
  const release=read(path.join(own,'role.json')).release
  const v4=['4.0-P0','4.0-Connect'].includes(release)
  const status=await request('health')
  if(v4){
    assert.equal(status.version,'4.0')
    assert.equal(cfg.prefix,'eco_v4_')
    if(id==='ads'){
      const api=await request('api/v3/adpulse-api.json')
      assert.equal(api.info.version,'4.0.0');assert.equal(Object.keys(api.paths).length,17)
      console.log('PASS V4.0 OpenAPI on Windows HTTPS')
      if(release==='4.0-Connect'){
        assert.match(await request('connect/'),/选择适合你的接入方式/)
        assert.match(await request('connect/products.csv'),/商品编号,商品名称,类目,商品链接,状态/)
        const checksum=await request('connect/SHA256SUMS.txt')
        for(const name of ['publisher.zip','commerce.zip']){
          const binary=await request('connect/'+name)
          assert.equal(binary.subarray(0,2).toString(),'PK')
          assert(checksum.includes(createHash('sha256').update(binary).digest('hex')+'  '+name))
        }
        assert.match(await request('adpulse.js'),/adpulse/i)
        assert.deepEqual(await request('api/v3/openapi.json'),api)
        assert.match(await request('sdk.js'),/adpulse-ad/)
        assert.match(await request('web-card.js'),/VIEWABLE/)
        assert.match(await request('web-card.css'),/vertical/)
        console.log('PASS multi-slot SDK, isolated renderer and compatible API links')
        console.log('PASS Connect landing, template, SDK and both verified kits over HTTPS')
      }
    }
  }
  assert.equal(status.site,id)
  assert.equal(status.database,'ok')
  if(id!=='ads')assert.equal(status.platform,'ok')
  assert.match(await request(''),/<html/i)
  for(const {user} of [...accounts.filter(a=>a!==cred),cred]){
    cookie=''
    const data=await request('api/login',{username:user,password:demoPassword,remember:false,auto:false})
    assert.equal(data.username,user)
    assert.equal((await request('api/me')).username,user)
    console.log('PASS',id,user,roles[id][user],'demo login')
    if(id==='ads'&&user==='advertiser'){
      const catalog=JSON.parse(await request('mall-products.jsp'))
      assert.ok(catalog.items.length>=20&&catalog.items.length<=100)
      assert.deepEqual(Object.keys(catalog.items[0]).sort(),['category','coverImage','id','title'])
      console.log('PASS authenticated split-server catalogue',catalog.items.length)
    }
  }
  if(id==='ads'){
    const dashboard=await request('api/console/dashboard')
    assert.deepEqual(dashboard.siteOrigins,{ads:cfg.publicOrigin,...cfg.origins})
    if(release==='4.0-Connect'){
      assert(dashboard.sitePolicies.some(row=>row.site==='news'&&row.registration==='CONFIG'&&!row.origin))
      for(const builtin of ['news','reels']){
        const {info}=await request('api/console/connect-status?site='+builtin)
        assert.equal(info.origin,cfg.origins[builtin])
        assert.ok(info.webReady&&!info.externalSite)
      }
      const site='winpartner',origin='https://winpartner.example.org'
      const entry=dashboard.sitePolicies.find(row=>row.site===site)
      if(!entry){
        const partner=await request('api/console/partner',{site,name:'Windows 独立媒体样站',kind:'PUBLISHER',origin})
        assert.equal(partner.site,site)
      }else{
        assert.equal(entry.origin,origin)
        assert.equal(entry.registration,'PARTNER')
      }
      const connection=await request('api/console/connect-status?site='+site)
      assert.equal(connection.info.site,site)
      assert.equal(connection.info.origin,origin)
      assert(connection.slots.some(s=>s.code==='WINPARTNER_FEED'))
      assert(!JSON.stringify(connection).match(/"key"|"sandboxKey"|key_hash/))
      console.log(entry?'PASS retained partner after restart':'PASS created isolated partner')
      const rules=await request('api/console/billing-rules?site=news&slot=NEWS_FEED')
      assert.deepEqual(rules.active,{revision:0,clicks:6,views:60})
      const events=await request('api/console/reconcile?days=7&mode=events')
      assert(events.mode==='events'&&Array.isArray(events.rows))
      console.log('PASS Connect site status, billing rules and reconciliation schema')
    }
    const image=fs.readdirSync(path.join(own,'images')).find(f=>f.endsWith('.jpg'))
    assert((await request('mall/images/'+image)).length>50)
  }else{
    const routes={news:'articles',mall:'products',reels:'videos'}
    const result=await request('api/local/'+routes[id])
    assert((id==='mall'?result.data:result).items.length>0)
    assert.equal(cfg.browserOrigin,configs.ads.publicOrigin)
    assert.equal(cfg.publicOrigin,configs.ads.origins[id])
    const paired=path.join(own,'paired-install.json')
    const file=fs.existsSync(paired)?read(paired).join:read(path.join(rootFor('ads'),'ads/private/transfer',id+'.join.json'))
    assert.deepEqual(Object.keys(file).sort(),['ads',...(acmeLab?[]:['adsCertificate']),'key','publicOrigin',...(v4?['release']:[]),'site','version'])
  }
  console.log('PASS',id,'HTTPS, DB, credentials, session and site data')
  results.push(id+' API')
}
// The ACME test uses an isolated Firefox installation for the real first-visit test.
if(acmeLab){assert.equal(results.length,4);console.log('PASS 4 Windows sites with strict IP and CA validation');process.exitCode=0}
else {
const browser=await chromium.launch({executablePath:edgePath(),headless:true,args:['--ignore-certificate-errors-spki-list='+fingerprints.join(','),'--no-proxy-server']})
try{
  const p=await browser.newPage({viewport:{width:1366,height:860}})
  p.setDefaultTimeout(18000)
  const login=read(path.join(rootFor('ads'),'ads/private/state.json')).accounts.find(a=>a.user==='admin')
  if(read(path.join(rootFor('ads'),'ads/role.json')).release==='4.0-Connect'){
    const j=await browser.newPage({viewport:{width:390,height:844}})
    j.setDefaultTimeout(18000)
    try{
      for(const [role,label] of Object.entries({publisher:'网站入驻',commerce:'电商平台入驻',merchant:'商家开户投放'})){
        await j.goto(configs.ads.publicOrigin+'/ads/connect/#'+role)
        const panel=j.locator('[data-panel='+role+']')
        await panel.locator('.primary').click()
        const f=j.getByRole('dialog',{name:label,exact:true})
        await f.locator('input').first().waitFor({state:'attached'})
        assert(await f.evaluate(e=>e.scrollWidth<=e.clientWidth+2))
      }
      console.log('PASS Connect 3 role applications from HTTPS guide on mobile')
    }finally{await j.close()}
  }
  await p.goto(configs.ads.publicOrigin+'/ads/')
  await p.locator('.sign input[autocomplete=username]').waitFor()
  assert.equal(await p.locator('.sign .demo').count(),0)
  assert.doesNotMatch(await p.locator('.sign').innerText(),/演示身份|演示发布商|本地演示环境/)
  for(const account of ['news','reels']){
    await p.locator('input[autocomplete=username]').fill(account)
    assert.equal(await p.locator('.sign select').count(),0)
    assert.equal(await p.locator('input[autocomplete=current-password]').inputValue(),'')
  }
  console.log('PASS server login has no demo identity controls or autofill')
  await p.locator('input[autocomplete=username]').fill(login.user)
  await p.locator('input[autocomplete=current-password]').fill(login.password)
  await p.locator('.sign button.primary').click()
  await p.locator('nav button').filter({hasText:'广告审核'}).click()
  const search=p.getByPlaceholder('搜索标题或编号')
  for(const query of ['#1','1',' ＃００１ ']){
    await search.fill(query)
    const ids=p.locator('button.creative small')
    await ids.first().waitFor()
    assert.equal(await ids.count(),1)
    assert.match(await ids.first().innerText(),/^#1\s/)
  }
  await p.getByRole('button',{name:'清空搜索',exact:true}).click()
  assert.equal(await search.inputValue(),'')
  await p.locator('nav button').filter({hasText:'数据报表'}).click()
  await p.getByText('查看示例数据',{exact:true}).click()
  await p.getByText('返回投放记录',{exact:true}).waitFor()
  await p.screenshot({path:path.join(base,'report-demo.png')})
  const [file]=await Promise.all([p.waitForEvent('download'),p.getByText('导出 CSV',{exact:true}).click()])
  assert.match(file.suggestedFilename(),/^示例数据-/)
  const csv=fs.readFileSync(await file.path(),'utf8').trim().split(/\r?\n/)
  assert.equal(csv.length,31)
  assert(csv.slice(1).every(row=>row.includes('教学示例（未计入账本）')))
  await p.getByText('返回投放记录',{exact:true}).click()
  await p.getByText('查看示例数据',{exact:true}).waitFor()
  console.log('PASS exact plan search, clearing, 30 example days and marked CSV')
  await p.locator('nav button').filter({hasText:'站点地址'}).click()
  await p.locator('.addresses .mall input').first().waitFor()
  for(const id of all.slice(1)){
    const baseUrl=configs[id].publicOrigin+'/'+id+'/'
    const [tab]=await Promise.all([p.waitForEvent('popup'),p.locator('aside a[href="'+baseUrl+'"]').click()])
    await tab.waitForLoadState('domcontentloaded')
    await tab.waitForFunction(()=>document.body.innerText.trim().length>20)
    assert(tab.url().startsWith(baseUrl))
    assert.equal(await tab.evaluate(()=>window.opener),null)
    await tab.getByRole('button',{name:id==='reels'?'登录 / 注册':'登录',exact:true}).first().click()
    const username=tab.locator('input[autocomplete=username]:visible').first()
    const password=tab.locator('input[autocomplete=current-password]:visible').first()
    await username.waitFor()
    assert.equal(await username.inputValue(),'')
    assert.equal(await password.inputValue(),'')
    assert.doesNotMatch(await tab.locator('body').innerText(),/演示账号|演示身份|演示登录|演示密码/)
    await username.fill(creds[id])
    assert.equal(await password.inputValue(),'')
    console.log('PASS',id,'manual login dialog, no default password')
    console.log('PASS',id,'new tab at configured HTTPS origin')
    await tab.close()
    results.push(id+' browser')
  }
  // A separate browser knows only the Ads host. A direct browser request to the
  // self-signed Mall would fail here even if another workstation trusts it.
  const solo=await chromium.launch({executablePath:edgePath(),headless:true,args:['--ignore-certificate-errors-spki-list='+fingerprints[0],'--no-proxy-server']})
  try{
    const q=await solo.newPage({viewport:{width:1366,height:860}})
    q.setDefaultTimeout(20000)
    let direct=0
    q.on('request',req=>{if(req.url().startsWith(configs.mall.publicOrigin+'/mall/api/'))direct++})
    await q.goto(configs.ads.publicOrigin+'/ads/')
    await q.locator('input[autocomplete=username]').fill('advertiser')
    await q.locator('input[autocomplete=current-password]').fill(demoPassword)
    await q.locator('.sign button.primary').click()
    await q.locator('nav button').filter({hasText:'投放计划'}).click()
    const [resp]=await Promise.all([q.waitForResponse(r=>r.url()===configs.ads.publicOrigin+'/ads/mall-products.jsp'),
      q.getByRole('button',{name:'新建计划',exact:true}).click()])
    assert.equal(resp.status(),200)
    const products=q.locator('select').filter({has:q.locator('option',{hasText:'AirBuds'})}).first()
    await products.waitFor()
    assert((await products.locator('option').count())>=20)
    await products.selectOption('6')
    await q.waitForFunction(()=>Array.from(document.images).some(i=>i.src.includes('prod-6-')&&i.complete&&i.naturalWidth>0))
    assert.equal(direct,0)
    await q.screenshot({path:path.join(base,'catalog-demo.png')})
    console.log('PASS browser trusts only Ads, product list and preview, no direct Mall requests')
  }finally{await solo.close()}
}finally{await browser.close()}
fs.writeFileSync(path.join(base,'smoke-result.json'),JSON.stringify({passed:results},null,2))

}
