// Build a local acceptance index from existing run artifacts, without modifying the runs.
import fs from 'node:fs'
import assert from 'node:assert/strict'
const [full,lab]=process.argv.slice(2)
assert(/^\d{17}$/.test(full)&&/^v3-\d{13}$/.test(lab))
const root='test-results/',read=name=>JSON.parse(fs.readFileSync(root+name))
const summary=read(full+'/summary.json'),special=read(lab+'/report.json')
assert.equal(summary.mode,'full')
const addresses=process.argv.includes('--addresses')
const rc3=addresses||process.argv.includes('--rc3')
const ux=rc3||process.argv.includes('--ux')
const rc=ux||process.argv.includes('--rc')
const insights=rc||process.argv.includes('--insights')
const experience=insights||process.argv.includes('--experience')
const revision=experience||process.argv.includes('--commerce')
const drill=insights&&fs.existsSync((ux?'.runtime/r8-drill.json':rc?'.runtime/r7-drill.json':'.runtime/r5-drill.json'))?JSON.parse(fs.readFileSync((ux?'.runtime/r8-drill.json':rc?'.runtime/r7-drill.json':'.runtime/r5-drill.json'))):revision&&!experience?JSON.parse(fs.readFileSync('.runtime/r3-drill.json')):[]
const unit=fs.readFileSync(insights?(ux?'.runtime/r8-unit.log':rc?'.runtime/r7-unit.log':'.runtime/r5-unit.log'):experience?'.runtime/r4-unit.log':revision?'.runtime/r3-unit.log':'.runtime/p2-unit.log','utf8')
const n=label=>Number(unit.match(new RegExp(label+' +(\\d+)'))?.[1]??NaN)
const adapter=insights&&fs.existsSync((ux?'.runtime/r8-provider.log':rc?'.runtime/r7-provider.log':'.runtime/r5-provider.log'))?fs.readFileSync((ux?'.runtime/r8-provider.log':rc?'.runtime/r7-provider.log':'.runtime/r5-provider.log'),'utf8'):''
const adapterCount=adapter?Number(adapter.match(/Ran (\d+) tests/)?.[1]):0
if(adapter){
 assert.ok(adapterCount>0 && adapter.trimEnd().endsWith('OK'),'请核对外部报表适配器测试结果')
 fs.writeFileSync(root+(addresses?'v3-addresses-adapter.txt':rc3?'v3-rc3-adapter.txt':ux?'v3-ux-adapter.txt':rc?'v3-rc-adapter.txt':'v3-insights-adapter.txt'),adapter)
}
const passed=special.filter(x=>x.ok).length
const all=summary.pass+summary.fail+summary.skip+special.length+n('tests')+adapterCount
const ok=summary.pass+passed+n('pass')+adapterCount
assert(Number.isFinite(ok+all))
const runs=[
 ['四站功能与交互',summary.pass,summary.pass+summary.fail+summary.skip,full+'/report.html'],
 [rc3?'独立站与 HTTPS':'多机与合作方',passed,special.length,lab+'/report.html'],
 ['会话、费用与中文路径',n('pass'),n('tests'),insights?(addresses?'v3-addresses-unit.txt':rc3?'v3-rc3-unit.txt':ux?'v3-ux-unit.txt':rc?'v3-rc-unit.txt':'v3-insights-unit.txt'):experience?'v3-experience-unit.txt':revision?'v3-commerce-unit.txt':'v3-p2-unit.txt']
]
if(adapter)runs.push(['外部报表适配器',adapterCount,adapterCount,(addresses?'v3-addresses-adapter.txt':rc3?'v3-rc3-adapter.txt':ux?'v3-ux-adapter.txt':rc?'v3-rc-adapter.txt':'v3-insights-adapter.txt')])
const additions=[
 [lab+'/comparison.png','聚量智投 · 计划对比','同周期合计、比率和导出'],
 [full+'/budget-390.jpg','商城 · 预算与基准','规格、库存与差价联动'],
 [full+'/saved-390.jpg','资讯 · 收藏续读','按频道和进度整理收藏'],
 [full+'/notes-390.jpg','视频 · 时间书签','编辑、检索与排序']
]
if(addresses){
 additions.unshift([lab+'/addresses.png','站点地址 · 四站管理','分开编辑对外 IP 和端口，保存前核对链接'],
  [lab+'/addresses-mobile.png','站点地址 · 手机端','已保存地址和四站配置下载'])
 assert.equal(special.filter(t=>t.name.startsWith('站点地址 ·')).length,2)
}
if(rc3){
 assert.ok(additions.every(([file])=>fs.existsSync(root+file)),'缺少四站新增体验截图')
 assert.ok(special.some(t=>t.name.startsWith('计划对比 ·')))
 assert.ok(read(full+'/report.json').tests.every(t=>t.status==='pass') && special.every(t=>t.ok) && all===ok && adapterCount && summary.performance.errors===0,'发现验收失败或跳过项')
}
const gallery=[
 ...(rc3?additions:[]),
 ...(ux?[
 [lab+'/incident.png','发布商 · 异常处置','复核追踪号、共享处理进度和结论'],
 [lab+'/portrait.png','商家 · 竖版创意','复用主图，选择位置和缩放比例'],
 [full+'/repurchase-390.jpg','商城 · 再次选购','核对上次规格、价格和本次库存'],
 [full+'/draft-390.jpg','资讯 · 恢复编辑','本标签页暂存、恢复、提交与清除副本'],
 [full+'/video-ux-390.jpg','视频 · 即将连播','查看下一集、取消或重播']
 ]:[]),
 ...(rc?[
 [lab+'/recheck.png','聚量智投 · 投放复核','商城回传、目的地续期和审核版本'],
 [lab+'/traffic.png','聚量智投 · 流量复核','事件暂缓、申诉与人工处理'],
 [lab+'/stores.png','聚量智投 · 多店经营','按店管理、备注、累计消耗与计划'],
 [full+'/editorial-contribute-390.jpg','潮汐资讯 · 投稿','保存稿件、提交审核与退回重提'],
 [full+'/editorial-review-390.jpg','潮汐资讯 · 编辑审核','手机预览与审稿意见'],
 [full+'/editorial-review-1440.jpg','潮汐资讯 · 桌面工作区','稿件队列与审批']
 ]:[]),
 ...(insights?[
 [full+'/moments-390.jpg','光年视界 · 时间点书签','恢复笔记、点击跳转与本机存储失败提醒'],
 [full+'/order-390.jpg','星选商城 · 回执明细','结算时的规格、价格与效果统计许可'],
 [full+'/shelf-390.jpg','潮汐资讯 · 阅读进度','按阅读状态选择下一篇报道'],
 [lab+'/daily.png','聚量智投 · 按日归因','核对点击、到站和模拟结算'],
 [lab+'/scopes.png','跨设备授权中心','两个合作站点、剩余时长与撤回'],
 [lab+'/source.png','外部日汇总','缺报留空、日期切换与导出']
 ]:[]),
 [full+'/queue-390.jpg','光年视界 · 播放队列','调整下一条、移除、清空与切换账号'],
 [full+'/quick-buy-390.jpg','星选商城 · 原地选规格','核对差价、数量和购物袋实际规格'],
 [full+'/briefing-390.jpg','潮汐资讯 · 要闻速览','前后翻页与跳入全文'],
 [lab+'/outcomes.png','聚量智投 · 匹配依据','按站点、广告位与周期核对命中情况'],
 [full+'/find-390.jpg','潮汐资讯 · 文内查找','查找、跳转和退出不改动正文'],
 [lab+'/commerce.png','第三方电商接入','正式联调、独立审批与服务端示例'],
 [lab+'/commerce-mobile.png','电商接入 · 手机端','390 像素视口检查'],
 [lab+'/choose-store.png','新闻站 · 选择商城','显示来源名称和登记地址'],
 [lab+'/store-grant.png','外部商城 · 授权确认','核对本站账号和接收网站'],
 [lab+(fs.existsSync(root+lab+'/measure-wide.png')?'/measure-wide.png':'/measure.png'),'转化追踪','按点击日核对商城归因及外部报表'],
 [lab+(fs.existsSync(root+lab+'/measure-narrow.png')?'/measure-narrow.png':'/measure-mobile.png'),'转化追踪 · 手机端','独立展示到站、结算和模拟金额'],
 [lab+'/identity.png','跨设备推荐','由商城账号主动确认授权范围'],
 [full+'/sleep-1440.jpg','光年视界','本集播完自动停止'],
 [full+'/reading-resume-390.jpg','潮汐资讯','继续上次阅读或从头阅读'],
 [full+'/receipts-390.jpg','星选商城','模拟结算回执及授权状态'],
 [lab+'/developer.png','发布商开发者中心','按广告位核对联调状态、异常与模拟收益'],
 [lab+'/compact.png','开发者中心 · 手机端','站点、版位和周期筛选'],
 [lab+'/store.png','个人商家送审','预算估算、推广声明与草稿恢复'],
 [full+'/filters-390.jpg','商城组合筛选','价格纠错与保留已选条件'],
 [full+'/news-reading-1440.jpg','新闻阅读','段落目录与独立阅读偏好'],
 [full+'/watch-1440.jpg','视频播放','播放控制与隐私设置']
].filter(([file])=>fs.existsSync(root+file))
if(ux){
 assert.ok(special.some(t=>t.name.includes('异常回执 · 分站授权')))
 assert.ok(read(full+'/report.json').tests.some(t=>t.title.includes('可取消连播')))
}
if(rc){
  assert.equal(drill.length,4,'请先完成独立恢复演练')
  assert.ok(summary.pass+summary.fail+summary.skip>=253)
  assert.ok(special.some(t=>t.name.includes('电商 SKU'))&&special.some(t=>t.name.includes('异常计费')))
  assert.ok(read(full+'/report.json').tests.filter(t=>t.title.includes('资讯投稿')).length>=3)
}
const perf=summary.performance
if(revision){
  if(!experience||drill.length)assert.equal(drill.length,4)
  assert.ok(drill.every(x=>x.tables>0))
  assert.equal(special.filter(x=>x.name.includes('外部商城')||x.name.includes('第三方电商')).length>=3,true)
}
function caseIndex(){
 const escape=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
 const tests=[
   ...read(full+'/report.json').tests.map(t=>[t.group,t.title]),
   ...special.map(t=>['HTTPS 联调',t.name])
 ]
 return `<section class="finder">
 <div class="toolbar"><strong>查找测试</strong><input type="search" id="find" aria-label="搜索测试项目" placeholder="例如  书签、授权、预算">
 <select id="scope" aria-label="测试范围"><option value="">全部分组</option>${[...new Set(tests.map(t=>t[0]))].map(g=>'<option>'+escape(g)+'</option>').join('')}</select>
 <button id="reset">重置</button></div>
 <details id="matches"><summary><span id="total" role="status">${tests.length}</span> 项四站及 HTTPS 测试 · 展开明细</summary>
 <div id="cases">${tests.map(([g,t])=>'<div><small>'+escape(g)+'</small><span>'+escape(t)+'</span><b>通过</b></div>').join('')}</div></details>
 </section>
 <style>
 .finder{margin:16px 0}.toolbar{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
 .toolbar :is(input,select,button){border-radius:9px;border:1px solid #cad7e2;background:#fff;padding:10px;font:inherit;font-size:14px;color:#152942;max-width:100%}
 .toolbar input{flex:1 1 190px;min-width:0}.toolbar select{flex:1 0 auto}.toolbar button{cursor:pointer;background:#edf4fb}
 .finder summary{cursor:pointer;margin-top:10px;color:#165e94}.finder summary span{font-weight:700}
 #cases{max-height:345px;overflow:auto;overscroll-behavior:contain}
 #cases div:not([hidden]){padding:9px 0;border-top:1px solid #e5ebf0;display:grid;grid-template-columns:23% 1fr auto;gap:10px;overflow-wrap:anywhere}
 #cases b{color:#037258;font-size:13px}#cases small{font-size:13px}
 @media(max-width:650px){#cases div:not([hidden]){grid-template-columns:minmax(0,1fr) auto;gap:2px}#cases small{grid-column:1/-1}.finder{padding:14px}}
 @media(min-width:940px){.gallery{grid-template-columns:repeat(4,minmax(0,1fr))}}
 </style>
 <script>
 const byId=id=>document.getElementById(id)
 function search(){
   const q=byId('find').value.trim().toLowerCase(),g=byId('scope').value
   let found=0
   for(const row of byId('cases').children){
     row.hidden=!!(g&&row.firstElementChild.textContent!==g)||!row.textContent.toLowerCase().includes(q)
     if(!row.hidden)found++
   }
   byId('total').textContent=found
   byId('cases').scrollTop=0
   byId('matches').open=true
 }
 byId('find').addEventListener('input',search)
 byId('scope').addEventListener('change',search)
 byId('reset').onclick=()=>{byId('find').value='';byId('scope').value='';search();byId('matches').open=false}
 </script>`
}
const html=`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>聚量智投 V3.0 · ${addresses?'站点地址管理':rc3?'P2 RC3 体验验收':ux?'P1 体验验收':rc?'经营与内容审核':insights?'P2 逐日归因与授权管理':experience?'P1 交互与诊断':revision?'电商接入与跨站授权':'P2'} 本机验收</title><meta name="viewport" content="width=device-width,initial-scale=1">
<style>*{box-sizing:border-box}body{margin:0 auto;max-width:1140px;padding:32px 5vw 60px;font:15px/1.7 system-ui,"Microsoft YaHei",sans-serif;color:#152942;background:#f4f6fb}header{padding:clamp(20px,4vw,38px);background:#112c41;color:white;border-radius:24px;display:flex;align-items:center;justify-content:space-between;gap:18px;flex-wrap:wrap}header span{letter-spacing:.12em;color:#92e7ca}h1,h2,p{margin:0}h1{font-size:clamp(25px,3.5vw,38px)}h2{font-size:21px;margin:28px 0 12px}header b{font-size:38px;line-height:1.25}nav,.screens{display:grid;gap:14px;grid-template-columns:repeat(3,minmax(0,1fr));margin:18px 0}nav a,section,.screens a{background:white;border-radius:16px;padding:20px;border:1px solid #dde4ef}a{color:#165e94;text-decoration:none}a:hover{outline:2px solid #157e9f}nav b{display:block;font-size:26px;color:#132e4a}small{display:block;color:#52637b;font-size:14px}header small{color:#e2ecf6}.screens{grid-template-columns:repeat(4,minmax(0,1fr))}.screens a{padding:10px;font-weight:700;text-align:center}.screens img{width:100%;border-radius:10px;display:block;margin-top:8px}section p+p{margin-top:10px}@media(max-width:760px){nav{grid-template-columns:1fr}.screens{grid-template-columns:repeat(2,minmax(0,1fr))}nav a{padding:13px 16px}nav b{float:right;font-size:17px}}.gallery{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px;margin-top:14px}.gallery a{background:white;border:1px solid #dae4ee;border-radius:16px;overflow:hidden;display:block}.gallery img{background:#e7edf6;display:block;width:100%;height:235px;object-fit:contain;object-position:center top}.gallery b,.gallery small{margin:12px 14px;display:block}@media(max-width:740px){.gallery{grid-template-columns:1fr}.gallery img{height:300px}}</style>
${adapter?'<style>@media(min-width:850px){nav{grid-template-columns:repeat(4,minmax(0,1fr))}}</style>':''}
<header><div><span>聚量智投　/　V3.0 ${addresses?'· 站点地址管理与四站联调':rc3?'· P2 四站体验与联调 RC3':ux?'· P1 四站体验与联调':rc?'· 电商与稿件审核':insights?'· P2 逐日归因与授权管理':experience?'· P1 交互与诊断':revision?'· 电商接入与跨站授权':'P2'}</span><h1>本机验收记录</h1><small>${new Date(summary.start).toLocaleString('zh-CN')} · 模拟账本</small></div><div><b>${ok} / ${all}</b><small>已执行并通过的测试</small></div></header>
<nav>${runs.map(([label,a,b,href])=>'<a href="'+href+'"><b>'+a+' / '+b+'</b>'+label+' ↗</a>').join('')}</nav>
${rc3?caseIndex():''}
<section><p><strong>广告请求压测</strong>　并发 ${perf.concurrency}，共 ${perf.total} 次请求，失败 ${perf.errors} 次。95% 的请求在 ${perf.p95} 毫秒内完成。</p>
<p><strong>验证范围</strong>　本机四个 Tomcat 进程、不同 HTTPS 测试域、模拟${revision?'外部商城、':''}外部博客和报表源，跨设备测试使用两个隔离的浏览器会话。证书仅用于实验，金额为模拟值。未覆盖腾讯云双机、同学独立部署、真实电商页面和生产风控。</p>
${addresses?'<p><strong>本轮重点</strong>　验证管理权限、校验与并发、跨站跳转、四份配置下载和恢复默认。示例 IP 仅验证链接生成，真实点击使用本机 HTTPS 测试站。</p><p><a href="../docs/v3.0/站点地址管理.md">地址设置与分机操作说明 ↗</a></p>':rc3?'<p><strong>本轮重点</strong>　直连计划对比、商城预算、收藏续读和时间书签。四份分站包独立安装，复用已有运行环境和浏览器，窄屏为模拟视口。</p><p><a href="../docs/v3.0/P2-功能与验收.md">RC3 交互验收说明 ↗</a></p>':rc?'<p><strong>本轮重点</strong>　四份分站压缩包重新解压，全新数据库及角色配置，复用本机已安装的运行环境。验证第三方 SKU、到站与订单许可、店铺隔离、外链复核、异常计费申诉和稿件发布。移动端使用桌面浏览器模拟视口。</p><p><a href="../docs/v3.0/第三方电商与跨站授权.md">电商回传与商家投放说明 ↗</a></p>':insights?'<p><strong>本轮重点</strong>　跨设备授权撤回、外部缺报与已报零单的区分、逐日 CSV、结算快照、阅读进度、时间点书签和本机存储异常。移动端使用桌面浏览器模拟视口。</p>':experience?'<p><strong>本轮重点</strong>　播放队列与账号隔离、规格价格和库存联动、资讯速览与高亮查找、按追踪号跨页检索、送审中断后刷新重试、独立运行包端口冲突。</p><p><a href="../docs/v3.0/P1-联调手册.md">查看分站联调说明 ↗</a></p>':revision?'<p><strong>隔离恢复演练</strong>　'+drill.map(x=>x.site+' '+x.tables+' 张表').join(' · ')+'。逐表核对行数，核对账本合计与授权数量，验证事务回滚及重复迁移。演练不计入上述测试总数。</p><p><a href="../docs/v3.0/第三方电商与跨站授权.md">电商接入说明 ↗</a></p>':''}
${insights&&drill.length?'<p><strong>隔离恢复演练</strong>　'+drill.map(r=>r.site+' '+r.tables+' 张表').join(' · ')+'。已核对各表行数、投放账本合计、授权数量、事务回滚与重复迁移，单独验收。</p>':''}
<p><a href="../docs/v3.0/P2-功能与验收.md">查看部署与联调说明 ↗</a>　<a href="../docs/v3.0/跨站广告与发布商接入-迭代计划及功能设计.html">对照 WBS ↗</a></p></section>
${rc?`<h2>如何复查本次改动</h2>
<section class="manual">
<details open><summary>个人商家 · 用两个店铺核对计划</summary>
<p>进入聚量智投，个人商家登录后选择「我的店铺」。添加两个店名，为不同店铺分别送审计划。停用一家店后，确认该店计划暂停，另一家状态不变。两家共用余额，各自统计消耗。</p>
<p>在「审核记录」核对原计划和重提版本。管理员在「投放复核」查看外链期限、续期或暂停。示例链接用来检查地址格式，未核验真实店铺归属。</p></details>
<details><summary>第三方电商 · 从商品到订单</summary><p>在「会员管理」登记电商，完成正式联调。在「投放复核」单独开通回传。用同一条商品编号送审、展示、点击和确认到站。经用户同意后回传订单，在「转化追踪」核对金额。相同回执重试只计一次，撤权后旧凭证失效。</p>
<p>异常计费事件进入「流量复核」。发布商可提交说明。管理员放行后检查账本中只新增一笔结算，判为无效时不新增结算。</p></details>
<details><summary>潮汐资讯 · 使用作者和编辑两个会话</summary><p>作者在投稿工作台保存草稿并预览。标题至少 4 字、导语至少 10 字、正文至少 30 字。送审后，用另一浏览器会话中的编辑账号在「来稿审核」填写退回理由。作者修改重提后审批发布，按标题在首页搜索。</p>
<p>撤稿后检查旧链接无法公开读取，恢复发布后原链接重新可用。同一作者不能自行审稿，多个编辑同时操作时只有一个结果生效。</p></details>
<details><summary>本机隔离复测</summary><p>项目根目录运行 <code>node tools/check.mjs full</code> 进行四站回归。已构建四份 WAR 且本机测试 MySQL 运行时，可用 PowerShell 执行 <code>.\\tools\\v3-clean.ps1</code>。脚本生成全新目录、数据库前缀和测试凭证，执行独立安装、HTTPS 专项及恢复演练。依赖本机已有 Node、JDK、Tomcat、MySQL 和浏览器。重复执行会保留各次隔离文件。</p></details>
</section><style>.manual summary{cursor:pointer;font-weight:650;padding:13px 0}.manual details+details{border-top:1px solid #dce6ee}.manual code{overflow-wrap:anywhere}</style>`:''}
${ux?`<h2>四站体验复查</h2>
${addresses?'<section class="manual"><b>站点地址操作路径</b><p>管理员登录聚量智投，打开站点地址。检查四张卡片的预览链接，修改并保存后，从左栏打开关联站点。分机前下载并核对各站的地址模板。</p></section>':rc3?'<section class="manual"><b>RC3 操作路径</b><p>转化追踪中展开直连计划对比，选择至少两项后导出。商城对比栏中输入预算，切换规格后查看差价。新闻收藏夹筛选接着读，视频播放页打开书签，搜索、修改备注后刷新。</p></section>':''}
<section class="manual"><details open><summary>投放与发布商联调</summary><p>用主图制作 9∶16 素材，确认横图保留后再送审。驳回时选择具体项目，商家重提可跳转到原字段。开发者中心按处理进度筛选，记录异常原因，标记解决后仍可重新打开。</p></details>
<details><summary>商城、资讯与视频</summary><p>从收藏夹进入规格选择，模拟结算后再从记录中选择同款，检查当前价格。新闻作者刷新后恢复本标签页暂存稿，按 Ctrl + S 保存到服务器。在视频播放页更改倍速，刷新后检查设置，再试用连播倒计时和取消。</p></details>
<p>在开发目录双击 V3-Full-Test.cmd 可重新运行整套测试。需要项目已构建、运行环境齐备，脚本在 D 盘项目内保留隔离测试文件。</p></section>`:''}
<h2>交互实测</h2><small>点击卡片可查看完整截图。告警、收入与账户信息均来自隔离的演示数据。</small>
<div class="gallery">${gallery.map(([file,title,desc])=>'<a href="'+file+'"><img src="'+file+'" alt="'+title+'"><b>'+title+'</b><small>'+desc+'</small></a>').join('')}</div>
<h2>四站窄屏实测</h2><small>点击任意页面查看 390 像素宽度的原始截图。</small>
<div class="screens">${Object.entries({ads:'聚量智投',mall:'星选商城',news:'潮汐资讯',reels:'光年视界'}).map(([s,name])=>'<a href="'+full+'/'+s+'-390.jpg">'+name+'<img alt="'+name+'" src="'+full+'/'+s+'-390.jpg"></a>').join('')}</div>
</html>`
fs.writeFileSync(root+(insights?(addresses?'v3-addresses-unit.txt':rc3?'v3-rc3-unit.txt':ux?'v3-ux-unit.txt':rc?'v3-rc-unit.txt':'v3-insights-unit.txt'):experience?'v3-experience-unit.txt':revision?'v3-commerce-unit.txt':'v3-p2-unit.txt'),'\uFEFF'+unit)
fs.writeFileSync(root+(addresses?'V3-Addresses.html':rc3?'V3-P2-RC3.html':ux?'V3-P1-RC2.html':rc?'V3-RC.html':insights?'V3-P2-UX.html':experience?'V3-P1-UX.html':revision?'V3-Commerce.html':'V3-P2.html'),html)
console.log('Passed',ok,'total',all)
