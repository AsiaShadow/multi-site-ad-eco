"""Assemble an operator-only distribution; do not include server state or test credentials."""
from pathlib import Path
from zipfile import ZipFile, ZipInfo, ZIP_STORED, ZIP_DEFLATED
from hashlib import sha256
from io import BytesIO
from html import escape
import json
import re
import sys

source = Path(__file__).resolve().parent.parent
out = source / "releases"
windows = out / "AdEco-Windows-Server-V4.0-Connect"
books = source / "output/pdf/V4.0-接入简化版"
results = source / "test-results"
portal = (source / "docs/v4.0/handbook/welcome.html").read_text(encoding="utf-8")
book = "聚量智投V4.0-功能技术与通信手册"
public = "AdEco-Partners-V4.0-Connect.zip"
digest = lambda data: sha256(data).hexdigest()

def read_json(file):
    return json.loads(file.read_text(encoding="utf-8-sig"))

full, spec, https = sys.argv[1:]
for pattern, run in zip((r"\d{17}",r"v4-\d{13}",r"v3-\d{13}"),(full, spec, https)):
    assert re.fullmatch(pattern, run)
main, specific, independent = [read_json(results / run / "report.json") for run in [full, spec, https]]
assert main["tests"] and all(row["status"] == "pass" for row in main["tests"])
assert len(specific) == 9 and independent and all(row["ok"] for row in specific + independent)
perf = main["performance"]
assert perf["errors"] == 0
proof = (results / "V4.0-验收总览.html").read_text(encoding="utf-8")
manual = (books / (book + ".html")).read_text(encoding="utf-8")
assert "各项通过" in proof and all(i in proof and i in manual for i in [full,spec,https])
winlog = (source / ".runtime/connect-work/windows-final.log").read_text(encoding="utf-8-sig")
assert "PASS Windows four-package installation" in winlog
for evidence in ["PASS Connect landing", "PASS Connect site status", "PASS Connect 3 role", "PASS browser trusts only Ads"]:
    assert winlog.count(evidence) >= 2, evidence

assert "PASS created isolated partner" in winlog and "PASS retained partner after restart" in winlog
assert "PASS mall 00 missing join rejected" in winlog
assert winlog.count("PASS exact plan search") == 2
partner_log = (source / ".runtime/connect-work/partner-final.log").read_text(encoding="utf-8-sig")
for msg in ["PASS all 17 public examples","PASS offline partner UI","PASS partner archive",digest((out/public).read_bytes())]:
    assert msg in partner_log, msg
assert "zero external requests" in partner_log
evidence = read_json(results/full/"v4-evidence/index.json")
assert evidence["ok"] and (full,spec,https)==tuple(evidence[k] for k in ("full","spec","lab"))
assert all(c["state"]=="通过" for c in evidence["checks"]) and len(evidence["checks"])==11
tests = "".join(f'<div><span><em>{escape(c["code"])}</em>{escape(c["title"])}</span><b>通过</b></div>' for c in evidence["checks"])
stations=""
for site,title in zip(["ads","mall","news","reels"],["聚量智投","星选商城","潮汐资讯","光年视界"]):
    for action,needed in (("00",2),("02",1),("03",2),("01",1)):
        assert len(re.findall(fr"^PASS {site} {action}[ \t]*$",winlog,re.M))==needed,site+" "+action
    assert winlog.count("PASS "+site+" HTTPS, DB, credentials, session and site data")==2
    logins=len(re.findall(fr"^PASS {site} [^\n]+ demo login[ \t]*$",winlog,re.M))
    assert logins>=2 and logins%2==0
    stations+=f'<div><span><em>{site}</em>{title}　部署和重复执行、检查状态、停止与重启、两轮各 {logins//2} 个账号登录</span><b>通过</b></div>'

contents = {}
def put(key, file):
    assert key not in contents and file.is_file() and not file.is_symlink()
    contents[key] = file.read_bytes()
    assert contents[key]

for file in ["部署前先读.txt","部署助手.html","SHA256SUMS.txt"]:
    put("Windows部署/" + file, windows / file)
sums = contents["Windows部署/SHA256SUMS.txt"].decode().splitlines()
assert len(sums) == 8
for file in ["00_生成双机部署包.cmd","pair-tls.ps1","pair-build.ps1","pair-ui.ps1"]:
    put("Windows部署/" + file, windows / file)
    assert digest(contents["Windows部署/" + file]) + "  " + file in sums
put("双机安装验收.html",results/"V4.0-自动配对部署验收.html")
for site in ["ads","mall","news","reels"]:
    file = site + "-v4.0-connect-windows-x64.zip"
    put("Windows部署/" + file, windows / file)
    data = contents["Windows部署/" + file]
    assert digest(data) + "  " + file in sums
    with ZipFile(BytesIO(data)) as package:
        assert package.testzip() is None
        names = {name.replace("\\","/"):name for name in package.namelist()}
        assert len(names) == len(package.namelist()) and all(n.startswith(site + "/") for n in names)
        assert all(not re.search(r"(/private/|/paired-install|/config\.json$|\.join\.json$|\.pem$|\.pfx$|\.p12$|/login\.txt$)",n,re.I) for n in names)
        for entry in ["00_一键部署.cmd","01_启动网站.cmd","02_检查状态.cmd","03_停止网站.cmd"]:
            assert site + "/" + entry in names
        def read(rel):
            return package.read(names[site + "/" + rel])
        assert json.loads(read("role.json"))["release"] == "4.0-Connect"
        for relative, value in json.loads(read("checksums.json")).items():
            assert digest(read(relative)) == value, relative
        if site == "ads":
            with ZipFile(BytesIO(read("ads.war"))) as war, ZipFile(out / public) as partners:
                assert partners.testzip() is None and len(partners.namelist()) == 6
                for name in ["publisher.zip","commerce.zip","products.csv","SHA256SUMS.txt"]:
                    assert partners.read(name) == war.read("connect/" + name), name
                assert war.read("adpulse.js") == (source / "common/adpulse.js").read_bytes()
                for name in ["WebCatalog","ConnectStatus","CommerceCertificate","TrafficReviews","Reconciliation","BillingRules"]:
                    assert "WEB-INF/classes/eco/" + name + ".class" in war.namelist()

for name in [book,"四站与第三方接入架构图","商城到媒体投放时序图"]:
    for extension in ((".html",".pdf") if name == book else (".svg",".png")):
        put("功能与技术/" + name + extension, books / (name + extension))
put(public, out / public)

winroot = Path(winlog.splitlines()[0]).resolve()
assert winroot.parent == (source / ".runtime").resolve() and re.fullmatch(r"ws-服务器 验收-\d{14}",winroot.name)
captures = [
   ("三类接入入口", results / spec / "partner-guide.png"),
   ("发布商网页预览", results / spec / "widget-mobile.png"),
   ("商城商品缩略图", winroot / "catalog-demo.png"),
   ("离线接口速查", source / ".runtime/connect-work/partner-api.png")
]
localshots = results/full/"v4-evidence"
for label, shot in captures:
    saved = localshots / (label + ".png")
    if shot.exists() and not shot.is_symlink():
        data = shot.read_bytes()
        assert data.startswith(b"\x89PNG\r\n\x1a\n")
        saved.write_bytes(data)
    put("实测截图/" + label + ".png",saved)
(localshots/"windows-checks.txt").write_text("\n".join(line for line in winlog.splitlines() if line.startswith("PASS ") and len(line)<150 and "demo login" not in line)+"\n",encoding="utf-8")
(localshots/"partner-checks.txt").write_text(partner_log,encoding="utf-8")


groups = [
    ("统一接入协议", [("对外接口",25),("旧接口兼容",12),("按能力授权",12),("开发工具",8)]),
    ("商城自主入驻", [("身份选择",5),("站点核验",6),("审核与认领",6),("第一条广告",7)]),
    ("授权与数据", [("字段准入",19),("分项授权",18),("撤回与删除",18),("日志与留存",24)]),
    ("真实性校验", [("来源与时效",19),("商品与行为",19),("曝光与点击",21),("到站与订单",22)]),
    ("异常处置", [("待核隔离",21),("申诉与复核",23),("账单对账",23),("规则校准",24)]),
    ("迁移与验收", [("历史兼容",12),("对照回归",30),("独立站接入",30),("灰度与回退",12)])
]
# The distributable kit contains generators and public templates only.
# Do not recursively include locally personalised deployment archives.
kit=out/"AdEco-V4.0-双机部署工具.zip"
assets={p.split("/",1)[1]:body for p,body in contents.items() if p.startswith("Windows部署/")}
assert len(assets)==11 and "00_生成双机部署包.cmd" in assets
with ZipFile(kit,"w") as z:
    for name,body in assets.items():
        assert "/" not in name and name not in ["A.zip","B.zip","paired-install.json"]
        z.writestr(name,body,compress_type=ZIP_STORED if name.endswith(".zip") else ZIP_DEFLATED)
with ZipFile(kit) as z:
    assert not z.testzip() and all(z.read(name)==body for name,body in assets.items())
(out/(kit.name+".sha256")).write_text(digest(kit.read_bytes())+"  "+kit.name+"\n",encoding="utf-8")
print("PASS public pairing kit",kit.name,len(assets))

def index(portable):
    win = "Windows部署/" if portable else windows.name + "/"
    ref = "功能与技术/" if portable else "../output/pdf/" + books.name + "/"
    guide = ref + book
    grid = []
    for i, (group, items) in enumerate(groups,1):
        links = "".join(f'<a href="{guide}.html#p{p}"><span>{i}.{j}　/　第 {p} 页</span>{label}</a>' for j, (label, p) in enumerate(items,1))
        grid.append(f'<div class="row"><strong>{i:02}　{group}</strong><div>{links}</div></div>')
    shots = "实测截图/" if portable else "../test-results/" + full + "/v4-evidence/"
    sample = "".join(f'<a href="{shots}{label}.png" target="_blank" rel="noopener"><img src="{shots}{label}.png" alt="{label}">{label} ↗</a>' for label, _ in captures)
    values = dict(shots=sample,win=win,paired="双机安装验收.html" if portable else "../test-results/V4.0-自动配对部署验收.html", book=ref, manual=guide, full=len(main["tests"]),lab=len(independent),total=perf["total"],
                  concurrent=perf["concurrency"],errors=perf["errors"],p95=perf["p95"],ids="　/　".join([full,spec,https]),
                  matrix="\n".join(grid),stations=stations,tests=tests,refdoc="" if portable else '<a href="AdEco-Partners-V4.0-Connect/接口速查.html">接口速查</a>',locallink="" if portable else '<a href="../test-results/V4.0-验收总览.html">完整测试与截图 →</a>')
    body = re.sub(r"@@([a-z0-9]+)@@",lambda x:str(values[x[1]]),portal)
    assert "@@" not in body
    return body.encode("utf-8")

contents["00-打开交付.html"] = index(True)
contents["SHA256SUMS.txt"] = "".join(digest(v) + "  " + k + "\n" for k,v in contents.items()).encode()
archive = out/"AdEco-V4.0-Connect-交付包.zip"
with ZipFile(archive,"w") as target:
    for rel,val in sorted(contents.items()):
        info = ZipInfo(rel, date_time=(2026,1,1,0,0,0))
        info.compress_type = ZIP_STORED if rel.endswith((".zip",".png",".pdf")) else ZIP_DEFLATED
        target.writestr(info,val)
with ZipFile(archive) as package:
    assert package.testzip() is None
    assert set(package.namelist())==set(contents)
    for key,val in contents.items():
        assert package.read(key)==val
(out / "V4.0-打开交付.html").write_bytes(index(False))
(out / (archive.name + ".sha256")).write_text(digest(archive.read_bytes())+"  "+archive.name+"\n",encoding="utf-8")
print("PASS",len(contents),"operator files, 4 server ZIPs, 6 manuals and diagrams, identical partner downloads, checksums and new classes")
print(archive.name,archive.stat().st_size,digest(archive.read_bytes()))
