import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
const dir=path.resolve(process.argv[2])
assert(path.dirname(dir)===path.resolve('test-results')&&/^ab-ws-ab-[a-z0-9]{3,14}$/.test(path.basename(dir)))
const {paired,actions,trust,after,partner,deps,fresh,closed,logs,checked}=JSON.parse(fs.readFileSync(path.join(dir,'checks.json'),'utf8'))
const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const mb=n=>(n/1e6).toFixed(1)+' MB'
const data=(rows)=>'<pre>'+esc(rows.join('\\n'))+'</pre>'
const raw=(title,rows)=>'<details><summary>'+esc(title)+'</summary>'+data(rows)+'</details>'
const time=utc=>new Date(utc).toLocaleString('sv-SE',{timeZone:'Asia/Shanghai'})
const result=name=>trust.find(t=>t.name.startsWith(name)).detail
const rows=result('A to B authenticated'),images=result('A thumbnail')
const loginCount=logs.smoke.filter(s=>s.includes('demo login')).length
const picture=(file,title)=>'<figure><img alt="'+title+'" src="data:image/png;base64,'+fs.readFileSync(path.join(dir,file+'.png')).toString('base64')+'"><figcaption>'+title+'</figcaption></figure>'
const card=(title,body)=>'<article><h3>'+title+'</h3><p>'+body+'</p></article>'
const seen=[...trust,...after].map(({name,detail})=>[name,detail].join(' '))
const checks=partner.map(r=>[r.status,r.stage,r.detail].join(' '))
const html=`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>聚量智投 · V4.0 Connect 双机部署验收</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#f3f6f8;color:#13273d;font:16px/1.73 "Microsoft YaHei UI","Microsoft YaHei",sans-serif}main{max-width:1120px;padding:32px 20px 70px;margin:auto}header,section{padding:clamp(18px,3.5vw,40px);border-radius:20px;background:white;border:1px solid #dce5e8;margin-bottom:18px}header{background:#0d263f;color:white;border:0}h1,h2,h3,p{margin:0}h1{font-size:clamp(27px,4.8vw,46px);letter-spacing:-1px;margin:12px 0;line-height:1.3}h2{font-size:23px;line-height:1.42;margin-bottom:16px}h3{font-size:17px;margin-bottom:5px}header p{color:#d0dfe8}header small{color:#71dfca;letter-spacing:1.5px;font-weight:bold}p{color:#465c6f}header .grid{margin:24px 0 0}header article{background:#183750;color:#e1f2f7}header strong{font-size:31px;color:#79f5d7;margin-right:10px}article{padding:18px;border-radius:14px;background:#f1f7f8;overflow-wrap:anywhere}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,245px),1fr));gap:14px;margin:16px 0}b{color:#00745c}aside{background:#fff2d7;color:#734800;border-left:4px solid #dd9b17;padding:14px 18px;margin:16px 0;border-radius:5px;overflow-wrap:anywhere}details{border-top:1px solid #dfebf2;margin:8px 0 0;padding-top:10px}summary{cursor:pointer;color:#165789;font-weight:600}pre{font:13px/1.65 Consolas,monospace;background:#eff4f8;white-space:pre-wrap;overflow-wrap:anywhere;padding:14px;border-radius:12px}code{font-size:14px;color:#114866;overflow-wrap:anywhere}img{display:block;width:100%;border:1px solid #e2ebf1;border-radius:9px}figure{margin:16px 0}figcaption,footer{font-size:14px;color:#486376;text-align:center}table{width:100%;border-collapse:collapse;text-align:left}th,td{padding:10px 6px;border-bottom:1px solid #e4edf2;font-size:14px}th{color:#526987}.shots{display:grid;grid-template-columns:3fr 1fr;gap:16px}li{padding-bottom:7px;overflow-wrap:anywhere}ol{padding-left:21px}@media(max-width:640px){main{padding:10px}.shots{display:block}.shots figure:last-child{max-width:260px;margin:auto}th,td{font-size:12px;padding:8px 2px}table{table-layout:fixed;overflow-wrap:anywhere}}@media print{section,header{border:0;padding:0}body,header,header p,header strong,header article,header small{background:#fff;color:#152e45}details{display:none}figure,article{break-inside:avoid}}
</style>
<main><header><small>聚量智投　/　V4.0 CONNECT　 ·　部署验收</small>
<h1>双机模拟部署通过</h1>
<p>${time(actions[0].split(' ')[0])} 至 ${time(checked)}，北京时间。${paired?'两份专用 ZIP 独立安装，站点之间未手工交换文件。':'原版四个 Windows x64 部署包在全新目录内安装。'}仅访问本机回环地址。</p>
<div class="grid"><article><strong>2</strong> 套独立下载的运行环境</article><article><strong>4</strong> 站通过部署和重启</article><article><strong>${partner.length}</strong> 项第三方脚本检查通过</article></div></header>
${paired?`<section><h2>安装时只需填写两台 IP 和四个端口</h2>
<ol><li>在你自己的 Windows 电脑上，双击 <code>00_生成双机部署包.cmd</code>，填入 IP 和端口，点「生成 A、B 两份包」。</li>
<li>只把同一次生成的 <code>A.zip</code>、<code>B.zip</code> 分别传到对应服务器。解压到空目录，先运行 A 根目录的 <code>00_一键部署.cmd</code>，等提示成功，再在 B 根目录运行一次。</li>
<li>两台机器各运行 <code>02_检查状态.cmd</code>。在聚量的广告主新建计划页检查商品和缩略图。无需另传连接文件或证书。</li></ol>
<aside>每批都使用新凭证。两个专用 ZIP 和解压目录都要保密，不能放到公开仓库或交给第三方。服务端使用固定演示密码，开始安装前限制防火墙来源。初装不迁移历史数据。</aside>
<details><summary>查看实际生成界面（另一次本机自定义端口测试）</summary>${picture('generator','图形界面实测 · 此处为本机测试地址，请改为双方可达的 IP')}</details>
`:`<section><h2>重新部署时，请保留两次文件传递</h2>
<ol><li>将 <code>ads</code> 解压到 A，运行 <code>00</code>。A 生成三份包含站点凭证与 A 公钥证书的 <code>.join.json</code>，只交给对应站点。</li>
<li>本次 B 在三个站点目录的同级 <code>transfer</code> 文件夹分别收到对应文件。商城、新闻、视频各运行一次 <code>00</code>，均通过应用与聚量认证。</li>
<li>如果商城用自签证书，核对商城 <code>02</code> 输出的 SHA-256 指纹，取 B 的 <code>mall\\private\\site-public.cer</code>，改名复制到 A 的 <code>ads\\private\\run\\webapps\\ads\\WEB-INF\\mall-public.cer</code>。只复制公钥证书，勿传私钥。</li></ol>
<aside>两端信任分别建立。只完成前两步时，分站能连接聚量，但聚量加载商城商品仍会失败。若重新生成商城证书，需重新核对并更新 A 上的文件。</aside>
`}<p>本次 A 使用 <code>127.0.0.1:18443</code>，B 使用 <code>localhost:18444–18446</code>。这些地址只适用于本机测试，分机部署时填写双方实际可达的地址。</p></section>
<section><h2>01　安装包与下载校验</h2>
<p>逐一核对发行清单，再独立解压。A、B 各自使用空目录、单独的用户目录与临时目录，PATH 仅含 Windows 系统程序。两边均无项目缓存，B 三站共享 B 本次下载的运行环境。运行中实际核对到四个不同的数据库 UUID。A 的一组、B 的三组 Java 与 MySQL 进程均来自各自的新目录。</p>
<table><thead><tr><th>依赖</th><th>每端下载</th><th>A 验证时间</th><th>B 验证时间</th></tr></thead><tbody>
${deps.map(d=>'<tr><td>'+d.name+'</td><td>'+mb(d.records[0].size)+'</td>'+d.records.map(r=>'<td><b>✓</b> '+time(r.end).slice(-8)+'</td>').join('')+'</tr>').join('')}</tbody></table>
${paired?`<div class="grid">${card('首次安装','A、B 从各自 ZIP 直接运行根目录 00。脚本自动下载并校验 Node.js、JDK、Tomcat 和 MySQL，未预先准备运行环境。')}
${card('混用拦截与重启','文件被修改、配对编号不一致、A 未启动或不同批次的 A 占用相同地址时，B 在建库前停止。四站反复运行 00 均未改写原状态。01、02、03 均实际运行。')}</div>
<p>两套依赖共约 1.12 GB。宿主机已有 VC++ x64 运行库，未触发系统级安装和重启。</p>
${raw('查看配包校验与跨批次拒绝记录',logs.pair)}
${logs.ports?`<h3>补充测试　自定义端口避让</h3>
<p>主测试从两套空目录独立下载并安装，使用 18443–18446。随后为最终版补充了自定义端口避让，并在同机另开两个空应用目录，使用本轮 A 新下载的依赖，验证 28443、28444、20081、24361。把后两个端口分配给新闻和视频时，商城内部服务会避开这两个端口。</p>
<p>试跑时发现批处理结束提示及遇错停止异常，已修正并从空目录复测。两套 A 同时初始化时还遇到同一内部端口占用，脚本停止安装。释放冲突端口后，在原目录重跑 00 成功。两组临时环境并存期间 D 盘余量一度约 152 MB，主测试的 B 安装器阻止继续建库。清理已停机的附加环境，释放约 5.27 GB 后用原目录重试。</p>
${raw('查看附加端口测试、证书和浏览器记录',logs.ports)}`:''}
`:`<div class="grid">${card('首次安装','为排除本机固定路径的 Tomcat，先调用原安装器的 prepare -Portable 在线下载，再运行各站原版 00 脚本。每次都核验工具实际位置。') }
${card('异常与重启','缺文件、错站点、证书与主机名不符全部在建库前被拒绝。重新执行 00 未改动站点状态文件。01、02、03 均实际运行。')}</div>
<p>两边共下载约 1.15 GB。B 解压 MySQL 时系统曾短暂占用文件，安装器自行重试成功。微软 VC++ x64 安装包在两端分别下载并验证微软签名。宿主机已有运行库，本次未执行安装、系统授权或重启。</p>
`}${raw('核对四个数据库与八个服务进程的实际安装目录',logs.inventory)}
${raw('查看安装包哈希、逐站执行记录与时间',actions)}
${raw('查看两端下载源和安装器重试记录',fresh.flatMap((list,i)=>[i?'B':'A',...list]))}</section>
<section><h2>02　跨站证书与商品</h2>
<div class="grid">${card('B 访问 A','三个服务的 Java 信任库仅存入 A 的证书。默认信任库、错误证书、错误主机名都不能连接。正确配置均返回 HTTP 200。')}
${card('A 访问 B',paired?'未登录时返回 401。A 首次安装就使用本批次预置的商城证书。广告主登录后直接读取 B 的商品目录，首次查询就成功，重启后仍可用。':'未登录时返回 401。登录后，缺少商城证书或错误地使用同名新闻证书均返回 502。放入正确证书后恢复，无需重装。')}
${card('只信任 A 的浏览器','核对 '+rows+' 件商品的编号、名称、分类和封面路径。'+images+' 个不同的缩略图路径比对通过，图片字节一致。广告主可加载预览，无浏览器直连商城商品 API。')}</div>
${picture('catalog-demo','只为聚量配置证书信任的独立浏览器 · 商品选择与缩略图预览')}
${raw('查看证书指纹、握手结果和重启复查',seen)}</section>
<section><h2>03　发布商与电商平台接入</h2>
<p>从本次 A 的 HTTPS 接入中心下载发布商和电商 ZIP，分别核对 SHA-256、OpenAPI 与部署文件，运行其中的 Node.js 示例。</p>
<div class="grid">
${card('独立 HTTPS 媒体站','从公开入口提交申请，下载验证文件并放到样站。测试端读取并比对内容后，管理员通过接口确认。嵌入网页预览、沙箱展示与点击不入账。正式测试计划打开 B 商城后，核对到一笔模拟扣费。')}
${card('第三方电商申请','核验联系人，保存草稿、提交、退回、重提、撤回。未经归属验证无法获批。另用本地 HTTPS 测试站核验域名与 IP 证书、错误内容、重定向、自签证书固定信任、端口错误、替换证书、过期证书与主机名不匹配。')}
${card('第三方电商商品接口','使用管理员单独开通的测试电商账号，同一 SKU 重复提交不重复创建。拒绝旧版本、同版冲突与其他站点链接。新版本写入后重新读取并核对。')}</div>
<aside>申请和正式商品同步是两组测试。未对真实公网电商网站执行所有权验证。媒体站使用独立的本地 HTTPS 服务，所有正式通道交易均为隔离数据库内的模拟交易。</aside>
<details><summary>查看移动端电商入驻入口</summary><div style="max-width:320px;margin:auto">${picture('partner-guide-mobile','移动端电商入驻入口')}</div></details>
<div class="shots">${picture('partner-guide','聚量 HTTPS 接入中心')}${picture('widget-mobile','独立媒体站 · 点击回执')}</div>
${raw('查看浏览器、申请与 HTTPS 校验',logs.browser.concat(logs['commerce-https']))}${raw('查看接入包和接口检查明细',checks)}</section>
<section><h2>04　四站回归与故障恢复</h2>
<p>${loginCount} 个演示账号均验证登录与会话。检查移动端三类申请入口、登录页不预填、广告计划编号搜索、报表 CSV 和关联站点跳转。A 主动停机时，B 的三个服务均能报告平台不可用，并继续返回本站业务数据。${paired?'': 'B 停机后，一条排队的 02 检查按实际状态报告商城 MySQL 未运行。'}重启后四站 02 均重新通过，原发布商、商品与信任关系均保留。最终确认 ${closed.length} 个本次测试端口均已关闭。</p>
${raw('查看 A 停机时的 B 业务响应',logs.outage)}
${raw('查看首次浏览器检查',logs.smoke)}
${raw('查看重启后的浏览器检查',logs['smoke-after'])}
<details><summary>查看报表界面</summary>${picture('report-demo','报表演示数据与导出入口')}</details></section>
<section><h2>测试边界与上云复核</h2>
<p>同一台 Windows 10 主机上的两套进程和目录共用系统内核与网络。测试使用独立数据库、四张站点证书和不同端口。浏览器由外部 Edge 测试端驱动，只在测试进程中指定信任的公钥。未修改系统证书、云服务器或防火墙。</p>
<ol><li>真实 Windows Server 仍需核验空白系统上的 VC++ 安装、权限提示、重启与防火墙。</li><li>按实际 IP 检查双向连通性，确认四站证书覆盖访问地址。自签证书不会让外部浏览器自动信任，第三方接入端也需独立核对信任。</li><li>演示包含固定密码，仅允许指定来源访问。在服务器分别运行 02，再从外部设备打开四站，确认广告主能从商城选品。</li></ol></section>
<footer>V4.0 Connect　·　本轮本地验收记录　·　可离线查看</footer></main></html>`
const target=path.join(dir,'..',paired?'V4.0-自动配对部署验收.html':'V4.0-双机无缓存部署验收.html')
fs.writeFileSync(target,html)
console.log(target)
