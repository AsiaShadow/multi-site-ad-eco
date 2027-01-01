"""Build the small, offline repair for pre-fix Connect A/B packages."""
from pathlib import Path
from hashlib import sha256
from zipfile import ZipFile, ZIP_DEFLATED

root = Path(__file__).resolve().parents[1]
windows = root / 'tools/windows'
out = root / 'releases/AdEco-LogFix'
out.mkdir(exist_ok=True)
entries = {name: (windows / name).read_bytes() for name in ('bootstrap.ps1', 'server.mjs')}
repair = (windows / 'connect/log-repair.ps1').read_text(encoding='utf-8-sig')
for key, name in [('BOOTSTRAP_SHA256', 'bootstrap.ps1'), ('SERVER_SHA256', 'server.mjs')]:
    assert repair.count(key) == 1
    repair = repair.replace(key, sha256(entries[name]).hexdigest())
entries['repair.ps1'] = repair.encode('utf-8-sig')
entries['00_修复部署日志.cmd'] = b'''@echo off
setlocal DisableDelayedExpansion
chcp 65001 >nul
cd /d "%~dp0" || exit /b 1
set "PSModulePath=%SystemRoot%\\System32\\WindowsPowerShell\\v1.0\\Modules"
"%SystemRoot%\\System32\\WindowsPowerShell\\v1.0\\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File ".\\repair.ps1"
set "RESULT=%ERRORLEVEL%"
if not "%ADECO_NO_PAUSE%"=="1" pause
exit /b %RESULT%
'''.replace(b'\n', b'\r\n')
entries['使用说明.txt'] = '''聚量智投 V4.0 Connect · 部署日志修复
适用于本次双机包，A、B 使用同一个补丁。请先退出已报错的窗口，等待其他部署或检查操作结束。
1. 把整个 AdEco-LogFix 文件夹放到每台服务器已解压的根目录，例如 C:\\AdEco\\AdEco-LogFix。
2. 双击里面的 00_修复部署日志.cmd，等到 AdEco log fix OK.。无需停站，也不要删除 private。
3. 返回上级 C:\\AdEco。部署未成功时，先 A 后 B 运行原来的 00_一键部署.cmd。A 成功后再装 B。
   已成功的服务器只需运行 02_检查状态.cmd。不要重新生成 A、B 包。
脚本只更新两个部署控制文件及对应的校验项。若 setup.log 持续占用，本次日志将写入该站 private\\setup-*.log。
若出现其他错误，请保留窗口输出，勿分享 private、paired-install.json、账号口令、密钥或原始专用包。
'''.replace('\n', '\r\n').encode('utf-8-sig')
archive = out.with_suffix('.zip')
with ZipFile(archive, 'w', ZIP_DEFLATED) as z:
    for name, data in entries.items():
        (out / name).write_bytes(data)
        z.writestr(out.name + '/' + name, data)
with ZipFile(archive) as z:
    assert z.testzip() is None and len(z.namelist()) == len(entries)
    assert all(z.read(out.name + '/' + name) == data for name, data in entries.items())
print('PASS', archive.name, archive.stat().st_size, sha256(archive.read_bytes()).hexdigest())
