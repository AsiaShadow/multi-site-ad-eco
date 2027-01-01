"""Repack only the Windows launchers and operator guides, preserving the accepted WAR bytes."""
from pathlib import Path
from hashlib import sha256
import json
from zipfile import ZipFile, ZIP_DEFLATED
import sys
import shutil

project = Path(__file__).resolve().parents[1]
src = project / 'releases/AdEco-Windows-Server-V4.0-Connect'
dst = Path(sys.argv[1]).resolve()
assert dst != src and dst.is_relative_to(project / '.runtime')
dst.mkdir(exist_ok=True, parents=True)
guide = project / 'tools/windows/connect'
def digest(b):
    return sha256(b).hexdigest()
sums = (src/'SHA256SUMS.txt').read_text(encoding='utf-8-sig').splitlines()
next_sums = []
for name, target in [('使用说明.txt', '部署前先读.txt'),('部署助手.html','部署助手.html')]:
    shutil.copyfile(guide / name, dst / target)
for app in ['ads','mall','news','reels']:
    name = app+'-v4.0-connect-windows-x64.zip'
    assert digest((src/name).read_bytes())+'  '+name in sums
    with ZipFile(src/name) as z:
        fs = {i.filename.replace('\\','/').split('/',1)[1]:z.read(i) for i in z.infolist() if not i.is_dir() and i.filename.replace('\\','/').startswith(app+'/')}
        meta = json.loads(fs.pop('checksums.json').decode('utf-8-sig'))
        assert len(fs)==len(meta) and all(digest(fs[k])==h for k,h in meta.items())
        assert json.loads(fs['role.json'].decode('utf-8-sig'))['release']=='4.0-Connect'
        for f in ['windows/server.mjs','windows/bootstrap.ps1']:
            fs[f]=(project/'tools'/f).read_bytes()
        fs['部署前先读.txt']=(guide/'使用说明.txt').read_text(encoding='utf-8-sig').encode('utf-8-sig')
        fs['checksums.json']=json.dumps({k:digest(v) for k,v in fs.items()},ensure_ascii=False,indent=2).encode()
        with ZipFile(dst/name,'w',compression=ZIP_DEFLATED,compresslevel=1) as target:
            for rel,data in fs.items():
                target.writestr(app+'/'+rel,data)
    with ZipFile(dst/name) as z:
        assert z.testzip() is None and digest(z.read(app+'/'+app+'.war'))==meta[app+'.war']
    next_sums.append(digest((dst/name).read_bytes())+'  '+name)
for name in ['00_生成双机部署包.cmd','pair-build.ps1','pair-tls.ps1','pair-ui.ps1']:
    shutil.copyfile(guide / name, dst / name)
    next_sums.append(digest((dst/name).read_bytes())+'  '+name)
(dst/'SHA256SUMS.txt').write_text('\n'.join(next_sums)+'\n',encoding='utf-8')
print('PASS launchers refreshed, WAR hashes unchanged, no deployment data')
