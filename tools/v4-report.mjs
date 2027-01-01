// Recreate the overview from explicit run IDs. Do not mix results by taking the newest directory.
import fs from 'node:fs'
import assert from 'node:assert/strict'
import path from 'node:path'
const [full,spec,lab]=process.argv.slice(2)
assert(/^\d{17}$/.test(full)&&/^v4-\d{13}$/.test(spec)&&/^v3-\d{13}$/.test(lab),'需要四站、接入简化版、独立 HTTPS 三个报告编号')
const root='test-results/',read=file=>JSON.parse(fs.readFileSync(file,'utf8'))
for(const id of [full,spec,lab])assert(fs.existsSync(root+id+'/report.html'),id+' 未生成报告')
const report=read(root+full+'/report.json'),p0=read(root+spec+'/report.json'),independent=read(root+lab+'/report.json')
assert(report.id===full&&report.mode==='full'&&!report.running)
const base=root+full+'/v4-evidence/'
fs.mkdirSync(base,{recursive:true})
const evidence=(name,source)=>{
 const target=base+name
 if(!fs.existsSync(target))fs.copyFileSync('.runtime/'+source,target)
 return fs.readFileSync(target,'utf8')
}
const logs=evidence('node.txt','v4-unit.log')
const python=evidence('python.txt','v4-python.log')
const tls=evidence('tls.txt','v4-probe.log')
const seed=evidence('showcase.txt','v4-showcase.log')
const demo=JSON.parse(seed.split(/\r?\n/).find(l=>l.startsWith('{"ads":'))||'{}')
const completeSeed=seed.includes('PASS fresh demo, money, zero pre-authorizations and idempotent reinstall')
const drill=JSON.parse(evidence('restore.json','r8-drill.json'))
const n=k=>Number(logs.match(new RegExp(k+' +([0-9]+)'))?.[1])
const py=Number(python.match(/Ran (\d+) tests?/)?.[1])
assert(Number.isInteger(py)&&py>0&&n('tests')>0&&n('pass')>=0,'缺少单元测试统计')
const artifact=full+'/v4-evidence/'
const perf=report.performance
const sets=[
 ['四站功能与交互',report.tests.filter(t=>t.status==='pass').length,report.tests.length,full+'/report.html','浏览器、接口、权限、模拟结算和并发请求'],
 ['V4.0 专项',p0.filter(t=>t.ok).length,10,spec+'/report.html','按 WBS 分为十组，含手机与桌面截图'],
 ['分站 HTTPS',independent.filter(t=>t.ok).length,independent.length,lab+'/report.html','四个独立进程、第三方示例、跨站与断网恢复'],
 ['接口与工具',n('pass'),n('tests'),artifact+'node.txt','会话、授权、报表、费用和中文路径'],
 ['报表适配器',/\bOK\s*$/.test(python)?py:0,py,artifact+'python.txt','Python · 外部数据转换与校验'],
 ['商城 HTTPS 验权',/^PASS commerce HTTPS:/m.test(tls)?1:0,1,artifact+'tls.txt','本地模拟证书、主机名、IP、重定向与错误响应'],
 ['四站演示数据',completeSeed?1:0,1,artifact+'showcase.txt',completeSeed?demo.ads.demo_profiles.toLocaleString('zh-CN')+' 份模拟受众 · '+demo.ads.demo_profile_events.toLocaleString('zh-CN')+' 条兴趣行为 · '+demo.ads.requests.toLocaleString('zh-CN')+' 次广告请求 · '+demo.ads.ledger.toLocaleString('zh-CN')+' 笔模拟账单 · 重复初始化一致':'初始化测试未完成'],
 ['隔离恢复演练',new Set(drill.filter(r=>['ads','mall','news','reels'].includes(r.site)&&r.tables>0).map(r=>r.site)).size,4,artifact+'restore.json','迁移脚本重入、授权与账本一致性']
]
const scope=[
 ['T01 · 1.1–1.3','三种入口、操作样例和权限',[0,5],/沙箱零扣费/],
 ['T02 · 2.1–2.3','机构申请、源地址、证书、并发审批',[1],null,5],
 ['T03 · 2.3、2.4','认领、链接投放及首投送审',[1],/个人外链计划/],
 ['T04 · 3.1、3.4','字段准入、敏感标记与留存边界',[0,2],null,6],
 ['T05 · 3.2、3.3','授权范围、访客降级、离线撤回',[2,4],/撤回优先|三站 · (blocked|partitioned)/],
 ['T06 · 4.1、4.2','同名商品隔离、证据冲突、20 次并发',[3]],
 ['T07 · 4.3、5.1','有效可见、异常隔离和重复回传',[3,4],/异常计费/],
 ['T08 · 6.1、6.2、6.4','频次上限、迁移、旧账核对与回退',[0,5],/停机恢复/,6],
 ['T09 · 4.4、5.2','到站补判、并发放行与申诉历史',[7]],
 ['T10 · 1.4、5.3、6.3','独立样站接入、分角色对账和导出',[6,7]],
 ['T11 · 5.4','规则观察、非计费回放、启用与回退',[8]],
 ['T12 · 极简投放','单 SDK 多广告位、点击与曝光防刷、无填充和异常复核',[6,9]]
]
const checks=scope.map(([code,title,groups,re,index])=>{
 const related=re?independent.filter(t=>re.test(t.name)):[]
 const state=groups.some(i=>!p0[i])?'未执行':re&&!related.length?'缺少记录':
    groups.some(i=>!p0[i].ok)||related.some(t=>!t.ok)||index&&sets[index][1]!==sets[index][2]?'需复核':'通过'
 return {code,title,state}
})
const matrix=checks.map(x=>'<li><div><strong>'+x.code+'</strong><small>'+x.title+'</small></div><b class="'+(x.state==='通过'?'':'red')+'">'+x.state+'</b></li>').join('')
const ok=checks.every(c=>c.state==='通过')&&sets.every(([,a,b])=>a===b&&b>0)&&p0.length===10&&perf?.errors===0
const escape=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
const shots=[['v4-shop-launch','聚量智投 · 商城接入'],['v4-shop-preview','创意送审 · 首投预览'],['policy-1440','管理员 · 站点管理'],['integrity-wide','管理员 · 流量复核'],['v4-shop-mobile','移动端 · 商城认领'],['privacy-mall','星选商城 · 授权记录'],['news-reason-390','潮汐资讯 · 广告说明'],['reels-reason-390','光年视界 · 广告说明'],['partner-guide','第三方 · 接入选择'],['publisher-launch-mobile','发布商 · 接入向导'],['reconcile','广告主 · 按日对账'],['rules','管理员 · 规则回放'],['web-install','极简投放 · 多选广告位'],['web-publisher-mobile','外部网页 · 横竖双广告'],['web-receipts','网页展示 · 接入回执'],['web-visible','可见曝光 · 独立样站']]
const cases=sets.map(([name,a,b,url,sub])=>'<a class="row" href="'+url+'"><div><strong>'+name+'</strong><small>'+sub+'</small></div><b class="'+(a===b&&b>0?'':'red')+'">'+a+' / '+b+'</b><span>↗</span></a>').join('')
const images=shots.filter(([file])=>fs.existsSync(root+spec+'/'+file+'.png')).map(([file,title])=>'<a href="'+spec+'/'+file+'.png"><img loading="lazy" src="'+spec+'/'+file+'.png" alt="'+title+'"><small>'+title+' ↗</small></a>').join('')
const issues=[...report.tests.filter(t=>t.status!=='pass').map(t=>t.title),...[...p0,...independent].filter(t=>!t.ok).map(t=>t.name||t.title)]
const html=`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>V4.0 · 验收总览</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#f4f7fb;color:#182e4a;font:16px/1.6 "Microsoft YaHei",system-ui,sans-serif}main{margin:auto;width:min(1100px,94%);padding:38px 0}header{padding:34px;border-radius:20px;background:linear-gradient(112deg,#092046,#174c8f);color:white}header p{margin:0;color:#d0e2ff}h1{margin:14px 0 4px;font-size:clamp(26px,4vw,40px)}h2{margin:30px 0 12px;font-size:21px}em{float:right;font-size:14px;padding:4px 12px;background:#cff7e6;font-weight:700;color:#00694f;border-radius:40px;font-style:normal}
a{color:inherit;text-decoration:none}a:focus-visible,a:hover{outline:3px solid #2766fa;z-index:1}section{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}.row{display:flex;align-items:center;gap:16px;background:white;padding:18px;border-radius:14px;border:1px solid #dde5ef}.row div{flex:1}b{color:#007356;font-size:18px;white-space:nowrap}.red{color:#b32221;background:#ffedea}span{color:#3b65bb}small{display:block;color:#536783;font-size:13px;margin-top:3px}article{display:grid;gap:14px;grid-template-columns:repeat(4,minmax(0,1fr))}article a{display:block;background:white;border:1px solid #dae3ee;border-radius:12px;overflow:hidden}article small{padding:8px 12px;color:#244a78}img{display:block;width:100%;height:168px;object-fit:cover;object-position:top}article a:nth-child(n+5) img{height:326px;object-fit:contain;background:#e6edf6}ul{list-style:none;padding:0;display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,360px),1fr));gap:1px 18px}li{display:flex;justify-content:space-between;align-items:center;padding:12px 0;border-bottom:1px solid #d4e0ee}li b{font-size:14px}footer{margin-top:24px;border-top:1px solid #d4e0ee;padding:16px 0;color:#49617e;font-size:14px;overflow-wrap:anywhere}
@media(max-width:760px){main{padding:14px 0}section{grid-template-columns:1fr}article{grid-template-columns:repeat(2,minmax(0,1fr))}header{padding:20px}em{float:none;display:block;width:fit-content;margin:6px 0}.row{padding:14px;gap:9px}img{height:116px}article a:nth-child(n+5) img{height:256px}}
</style><main><header>聚量智投　/　V4.0 接入简化版<em class="${ok?'':'red'}">${ok?'各项通过':'存在异常或缺测'}</em>
<h1>四站验收总览</h1><p>${new Date(report.start).toLocaleString('zh-CN')} · Windows 本地隔离环境</p>
<p>${perf?'本机广告请求 '+perf.total+' 次，'+perf.concurrency+' 并发，错误 '+perf.errors+' 次，95% 请求在 '+perf.p95+' 毫秒内完成。':'本轮未完成压力测试。'}</p></header>
${issues.length?'<p class="red">'+issues.map(escape).join(' · ')+'</p>':''}
<h2>测试报告</h2><section>${cases}</section><h2>WBS 验收场景</h2><ul>${matrix}</ul><small>使用隔离数据库、独立接入样站与本地 TLS 服务。6.3 验证了可复现的技术链路，仍需由外部开发者独立试用。线上环境和真实交易未参与测试。</small><h2>界面实测 · 点击放大</h2><article>${images}</article>
<footer>各项按用例、专项组或数据库分别计数。审批测试在隔离库模拟公网验权回执，证书与挑战文件另用本地 TLS 服务实际核验。未连接公网商城、云端双机或支付服务。<br>恢复演练 · ${drill.map(x=>escape(x.site)+' '+Number(x.tables)+' 张表').join('　')}<br>报告编号 · ${full}　${spec}　${lab}</footer></main></html>`
const file=root+'V4.0-验收总览.html'
fs.writeFileSync(file,html)
fs.writeFileSync(base+'index.json',JSON.stringify({full,spec,lab,ok,sets,perf,drill,checks,demo},null,2))
console.log(path.resolve(file))
for(const [title,a,b] of sets)console.log(title,a+'/'+b)
if(!ok)process.exitCode=1
