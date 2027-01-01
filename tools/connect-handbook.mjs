// Rebuild the offline browser manual and the equivalent A4 PDF from the checked-in chapters.
import fs from 'node:fs'
import path from 'node:path'
import {pathToFileURL} from 'node:url'
import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
import {edgePath} from './infra.mjs'
const base='docs/v4.0/handbook/', folder='tmp/pdfs/connect',draft=process.argv.includes('--draft')
const root=draft?folder:'output/pdf/V4.0-接入简化版'
for(const file of [folder,root])fs.mkdirSync(file,{recursive:true})
const name='聚量智投V4.0-功能技术与通信手册'
const read=p=>fs.readFileSync(p,'utf8')
const json=p=>JSON.parse(read(p))
const pad=n=>String(n).padStart(2,'0')
const text={full:'待验证',special:'待验证',lab:'待验证',unit:'待验证',windows:'待验证',perf:'本机压测结果将在最终验收后填写。',ids:'四站、专项和独立站点报告编号待填。'}
if(!draft){
  const [a,b,c]=process.argv.slice(2)
  assert(/^\d{17}$/.test(a)&&/^v4-\d{13}$/.test(b)&&/^v3-\d{13}$/.test(c),'请给出本轮四站、专项、HTTPS 三份报告编号')
  const base='test-results/'
  const main=json(base+a+'/report.json'),special=json(base+b+'/report.json'),lab=json(base+c+'/report.json')
  const windows=read('.runtime/connect-work/windows-final.log')
  const overview=read(base+'V4.0-验收总览.html')
  assert([a,b,c].every(id=>overview.includes(id))&&overview.includes('各项通过'))
  assert(main.tests.length>0&&main.tests.every(x=>x.status==='pass')&&special.length===9&&[...special,...lab].every(t=>t.ok))
  assert(windows.includes('PASS Windows four-package installation')&&windows.includes('PASS Connect landing'))
  const ev=base+a+'/v4-evidence/'
  const units=read(ev+'node.txt').match(/tests +(\d+)/)[1],python=read(ev+'python.txt').match(/Ran +(\d+) tests?/)[1]
  const perf=main.performance
  Object.assign(text,{full:main.tests.length+' 项通过',special:'9 组通过',lab:lab.length+' 项通过',unit:units+' + '+python+' 项及四库通过',windows:'4 包通过',
    perf:'本地广告请求 '+perf.total+' 次，并发 '+perf.concurrency+'，错误 '+perf.errors+' 次，95% 的请求在 '+perf.p95+' 毫秒内完成。该结果只反映本轮测试环境，不代表云端容量。',
    ids:a+'　/　'+b+'　/　'+c})
}
const pages=JSON.parse(read(base+'book.json').replace(/@@(\w+)@@/g,(_,k)=>text[k]))
assert.equal(pages.length,30)
const logo=`<svg class="mark" viewBox="0 0 40 40" aria-hidden="true"><rect width="40" height="40" rx="11" fill="#2858ed"/><path d="M5 21H11L15 10L21 31L26 16L29 21H35" fill="none" stroke="white" stroke-width="3.3" stroke-linecap="round" stroke-linejoin="round"/></svg>`
const sheets={architecture:'四站与第三方接入架构图',sequence:'商城到媒体投放时序图'}
for(const [k,v] of Object.entries(sheets))fs.copyFileSync(base+k+'.svg',root+'/'+v+'.svg')
const cover=`<div class="brand">${logo}<b>聚量智投</b><span>ADPULSE</span><em>V4.0　接入简化版</em></div>
<div class="kicker">系统使用与开发手册　 /　 WINDOWS SERVER</div>
<h1>四站广告生态<span>功能、技术实现与模块通信</span></h1>
<p class="desc">从一件商品开始，了解独立网站如何加入、如何传递数据，<br>以及一次广告点击如何被审核、结算和追溯。</p>
<svg class="map" role="img" aria-label="聚量与三站、外部网站之间的双向通信" viewBox="0 0 670 350">
<defs><pattern id="grid" width="18" height="18" patternUnits="userSpaceOnUse"><circle r="1.1" cx="2" cy="2" fill="#355673"/></pattern></defs>
<rect width="670" height="346" rx="28" fill="url(#grid)"/>
<circle cx="335" cy="175" r="138" fill="#123454" stroke="#275174"/><circle cx="335" cy="175" r="108" fill="none" stroke="#376792" stroke-dasharray="5 10" stroke-width="2"/>
${['星选商城','潮汐资讯','光年视界','第三方网站'].map((t,i)=>{
 const x=i%2?493:9,y=i<2?47:235,x1=i%2?493:177,y1=y+33,x2=i%2?395:275,y2=i<2?153:197
 const c=i===3?'#79e4c9':'#80b5ff'
 return `<path d="M${x1} ${y1} C335 ${y1} 335 ${y2} ${x2} ${y2}" stroke="${c}" stroke-width="2" fill="none"/>
 <rect x="${x}" y="${y}" width="168" height="66" rx="18" fill="#183957" stroke="${c}" stroke-width="1.5"/>
 <text x="${x+84}" y="${y+41}" text-anchor="middle" fill="white" font-size="21" font-weight="600">${t}</text>
 <circle cx="${x1}" cy="${y1}" r="5" fill="${c}"/>`
}).join('')}
<circle cx="335" cy="175" r="75" fill="#2959dd" stroke="#8faefe" stroke-width="1.5"/>
<text x="335" y="173" text-anchor="middle" font-size="24" fill="white" font-weight="700">聚量智投</text>
<text x="335" y="201" text-anchor="middle" font-size="14" fill="#d9e4ff">授权 · 匹配 · 分账</text></svg>
<div class="bottom"><div><strong>受控演示与全新部署</strong>四个独立站点　/　17 个公开接口　/　双机部署示例</div><a href="#p2">查看目录　→</a></div>`
const links=[['我想邀请第三方','从三种接入方式开始',5],['我想理解投放链路','从时序图开始追踪',17],['我准备重新部署','查看 A、B 机操作顺序',27],['我想核对验收结果','查看自动化与人工验证范围',30]]
const toc=`<div class="quick">${links.map(([a,b,i])=>`<a href="#p${i}"><b>${a}</b><small>${b}　→　${pad(i)}</small></a>`).join('')}</div>
<div class="contents">${[2,16].map(start=>'<div>'+pages.slice(start,start+14).map((r,i)=>`<a class="${pages[start+i-1].g!==r.g?'new':''}" href="#p${start+i+1}"><span>${pad(start+i+1)}</span>${r.title}</a>`).join('')+'</div>').join('')}</div>
<div class="tip"><strong>阅读提示</strong>目录和页脚均可点击。网页版支持检索模块名、接口名或源码文件。两张图可单独打开缩放。地址、凭证和演示数据请按实际部署环境替换。</div>`
const title=i=>`<a href="#p${i+1}"><span>${pad(i+1)}</span>${pages[i].title}</a>`
function body(r,i){
  if(r.kind==='cover')return `<article id="p1" class="cover">${cover}</article>`
  let content=r.body
  if(r.kind==='toc')content=toc
  if(sheets[r.kind])content=`<figure class="diagram"><a href="./${sheets[r.kind]}.svg" target="_blank" rel="noopener">${read(base+r.kind+'.svg')}</a></figure>`
  return `<article id="p${i+1}" data-g="${r.g}"><header>${logo}<b>聚量智投</b><span class="v">ADPULSE　 /　 V4.0</span><span class="badge">${r.g}　 /　${pad(i+1)}</span></header>
  <section class="copy"><h2>${r.title}</h2>${r.intro?'<p class="lead">'+r.intro+'</p>':''}${content}</section>
  <footer><a href="#p2">返回目录 ↑</a><span>功能、技术实现与模块通信</span><span class="folio">${pad(i+1)}　 /　 ${pages.length}</span></footer></article>`
}
const ui=`<aside><h4>手册导航</h4><input aria-label="搜索手册" type="search" placeholder="搜索功能或方法名"><button type="button" onclick="window.print()">打印手册</button>
<div id="hits" aria-live="polite">可输入 SKU、到站、DAO 等关键词</div>
<nav>${pages.map((r,i)=>(!i||r.g!==pages[i-1].g?'<h5>'+r.g+'</h5>':'')+title(i)).join('')}</nav></aside>`
const script=`<script>
const items=[...document.querySelectorAll('nav a')],sheets=[...document.querySelectorAll('article')],q=document.querySelector('aside input')
const norm=s=>s.toLowerCase().replace(/\\s+/g,'')
const index=sheets.map(p=>norm(p.textContent))
function find(){
 const term=norm(q.value)
 let count=0
 items.forEach((a,i)=>{a.hidden=!!term&&(i===1||!index[i].includes(term));if(!a.hidden)count++})
 document.querySelectorAll('nav h5').forEach(h=>h.hidden=!!term)
 document.querySelector('#hits').textContent=term?(count?'匹配 '+count+' 页，点击标题查看':'没有匹配，可试试更短的词'):'可输入 SKU、到站、DAO 等关键词'
}
q.addEventListener('input',find)
q.addEventListener('keydown',e=>{if(e.key==='Enter')items.find(a=>!a.hidden)?.click()})
const obs=new IntersectionObserver(entries=>entries.forEach(e=>{if(e.isIntersecting)items.forEach(a=>a.setAttribute('aria-current',String(a.hash==='#'+e.target.id)))}),{rootMargin:'-20% 0px -60% 0px'})
sheets.forEach(s=>obs.observe(s))
</script>`
let html='<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>聚量智投 V4.0 · 四站技术与通信手册</title><style>'+read(base+'layout.css')+'</style></head><body>'+ui+'<main>'+pages.map(body).join('')+'</main>'+script+'</body></html>'

const out=path.join(root,name),url=pathToFileURL(path.resolve(out+'.html')).href
fs.writeFileSync(out+'.html',html)
const browser=await chromium.launch({executablePath:edgePath(),headless:true})
try{
  const page=await browser.newPage({viewport:{width:1520,height:1130}})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.setDefaultTimeout(12000)
  await page.emulateMedia({media:'print'})
  await page.goto(url)
  await page.evaluate(()=>document.fonts.ready)
  const metrics=await page.evaluate(()=>{
    const scale=(article)=>{
      if(article.classList.contains('cover'))return {id:article.id,extra:article.scrollHeight-article.clientHeight}
      const rect=x=>x.getBoundingClientRect()
      const extra=()=>Math.ceil(rect(article.querySelector('footer')).bottom+parseFloat(getComputedStyle(article).paddingBottom)-rect(article).bottom)
      let size=article.querySelector('.diagram')?14.35:article.id==='p2'?14.35:15.8
      article.style.fontSize=size+'px'
      while(extra()>1&&size>12.6){size=+(size-.10).toFixed(2);article.style.fontSize=size+'px'}
      return {id:article.id,size,extra:extra(),overflow:article.scrollWidth-article.clientWidth,space:Math.round(rect(article.querySelector('footer')).top-rect(article.querySelector('.copy')).bottom)}
    }
    return [...document.querySelectorAll('article')].map(scale)
  })
  fs.writeFileSync(folder+'/layout.json',JSON.stringify(metrics,null,2))
  const failures=metrics.filter(x=>x.extra>1||x.overflow>1||x.size<12.6)
  console.log('Print sizes',metrics.map(x=>x.size||'cover').join(' '))
  if(failures.length)console.log('LAYOUT CHECK',JSON.stringify(failures))
  assert(draft||!failures.length)
  html=html.replace('</style>','\n'+metrics.filter(x=>x.size).map(x=>'#'+x.id+'{font-size:'+x.size+'px}').join('\n')+'\n</style>')
  fs.writeFileSync(out+'.html',html)
  await page.reload()
  await page.evaluate(()=>document.fonts.ready)
  const check=await page.evaluate(()=>{
    const bad=[]
    for(const a of document.querySelectorAll('main a[href^="#"]'))if(!document.querySelector(a.hash))bad.push(a.hash)
    for(const s of document.querySelectorAll('article'))if(s.scrollHeight>s.clientHeight+1||s.scrollWidth>s.clientWidth+1)bad.push(s.id)
    for(const svg of document.querySelectorAll('svg'))for(const t of svg.querySelectorAll('text')){
      const b=t.getBBox()
      if(b.x<0||b.x+b.width>svg.viewBox.baseVal.width||b.y<0||b.y+b.height>svg.viewBox.baseVal.height)bad.push(t.textContent)
    }
    return bad
  })
  if(check.length)console.log('PRINT VALIDATION',check)
  assert(draft||!check.length)
  await page.pdf({path:out+'.pdf',format:'A4',printBackground:true,preferCSSPageSize:true,tagged:true,outline:true})
  await page.emulateMedia({media:'screen'})
  await page.goto(url)
  await page.getByLabel('搜索手册').fill('DeliveryDao.candidate')
  assert.equal(await page.locator('nav a:visible').count(),1)
  await page.locator('nav a:visible').click()
  assert(page.url().endsWith('#p20'))
  await page.getByLabel('搜索手册').fill('')
  await page.locator('#p20 footer a').click()
  assert(page.url().endsWith('#p2'))
  await page.screenshot({path:folder+'/toc-browser.png'})
  for(const w of [1440,1120,900,390]){
    await page.setViewportSize({width:w,height:880})
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Web layout overflow '+w)
  }
  assert.deepEqual(errors,[])
  for(const [i,v] of Object.entries(sheets)){
    const view=await browser.newPage({viewport:{width:1200,height:i==='architecture'?1374:1390},deviceScaleFactor:1.5})
    await view.goto(pathToFileURL(path.resolve(root,v+'.svg')).href)
    assert.equal(await view.locator('parsererror').count(),0)
    await view.screenshot({path:root+'/'+v+'.png'})
    await view.close()
  }
  console.log('PASS manual · 30 chapters, search, navigation, responsive layout and SVG, PDF',out)
}finally{await browser.close()}
