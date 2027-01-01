"""Build the offline in-place updater using only the approved V4.0 P0 deployment ZIPs."""
import hashlib
import io
import json
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED

HERE = Path(__file__).resolve().parent
WIN = HERE.parent
RELEASES = WIN.parents[1]/"releases"
SOURCE = RELEASES/"AdEco-Windows-Server-V4.0-P0"
DEST = RELEASES/"AdEco-Windows-Upgrade-V4.0-P0"
TARGET = DEST/"upgrade-v4"
SITES = ("ads", "mall", "news", "reels")


def digest(data):
    return hashlib.sha256(data).hexdigest()


def cut(text, start, end):
    a = text.index(start)
    return text[a:text.index(end, a)]


def bootstrap():
    # Reuse the ACL rules, exclusive control lock & discovery code, never the installers.
    script = (WIN/"bootstrap.ps1").read_text(encoding="utf-8-sig")
    functions = (cut(script, "function Write-Stage", "function Receive-File") +
                 cut(script, "function Test-Tool", "function Install-PinnedTool"))
    env = cut(script, "    New-PrivateDirectory $tools", "    $size=@").replace("    Install-VisualRuntime\n", "")
    return (HERE/"entry.ps1").read_text(encoding="utf-8").replace(
        "# BOOTSTRAP_FUNCTIONS", functions).replace("    # BOOTSTRAP_ENVIRONMENT", env)


def controller():
    # Include only the existing-instance controls. Never run initializeState, setupTLS or install.
    source = (WIN/"server.mjs").read_text(encoding="utf-8-sig")
    prefix = source[:source.index("function assertHost(")]
    prefix = "\n".join(line for line in prefix.splitlines() if not line.startswith(("import {roles,", "import {createInterface}")))
    prefix = prefix.replace("const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)))",
                            "const patch=path.dirname(fileURLToPath(import.meta.url))\n"
                            "assert(['ads','mall','news','reels'].includes(process.argv[3]),'请指定有效站点')\n"
                            "const root=path.join(path.dirname(patch),process.argv[3])")
    parts = (prefix, cut(source, "const externalPort=", "function checkMap("),
             cut(source, "function checkCert(", "function readJoin("),
             cut(source, "const data=path.join(local,", "  const init=path.join(local,"),
             "  assert(exists(path.join(data,'auto.cnf')),'缺少原有 MySQL 实例，已停止')",
             cut(source, "  const child=launch(dbExe('mysqld')", "function setupTLS(").replace(
                 "      if(exists(init))fs.unlinkSync(init)\n", ""),
             cut(source, "function health(){", "async function main(){"))
    result = "\n".join(parts)
    assert "const patch=" in result and not any(
        x in result for x in ("initialize-insecure", "unlinkSync", "ALTER USER", "install()", "demo-users"))
    return result


def payload(site, sources, write):
    filename = site+"-v4.0-p0-windows-x64.zip"
    archive = SOURCE/filename
    if digest(archive.read_bytes()) != sources[filename]:
        raise RuntimeError(f"Source digest mismatch: {filename}")
    with ZipFile(archive) as z:
        def read(path):
            return z.read(site+"/"+path)
        checks = json.loads(read("checksums.json"))
        if json.loads(read("role.json")) != {"site": site, "release": "4.0-P0"}:
            raise RuntimeError("Unexpected site or release")
        paths = [site+".war", "tools/schema.mjs", "common/activity.sql", "adpulse-api.json" if "adpulse-api.json" in checks else "openapi.json", "V4.md"]
        if "tools/v4-demo.mjs" in checks:
            paths.append("tools/v4-demo.mjs")
        paths += [name for name in checks if name.endswith(".md") and name not in paths]
        if site == "ads":
            paths += ["ads/v4-"+k+".sql" for k in ("policy", "commerce", "privacy", "integrity")]
            paths += ["examples/v3-commerce.mjs", "examples/v4-validate.mjs"]
        manifest = {}
        for path in paths:
            blob = read(path)
            if digest(blob) != checks[path]:
                raise RuntimeError("Inner digest mismatch: "+path)
            manifest[path] = checks[path]
            write("payload/"+site+"/"+path, blob)
        with ZipFile(io.BytesIO(read(site+".war"))) as war:
            files = {f.filename: digest(war.read(f)) for f in war.infolist() if not f.is_dir()}
            assert all(not f.startswith(("/", "\\")) and ".." not in f and ":" not in f for f in files)
            assert "index.html" in files and "WEB-INF/runtime.properties" not in files
        # role.mjs installs the ads image catalogue outside its WAR. V3 and V4 ship
        # byte-identical images, so keep the original signed-off root files in place.
        public = {}
        if site == "ads":
            public = {k: h for k, h in checks.items() if k.startswith("images/")}
            assert "images/news-audio.jpg" in public and "images/prod-1-shoe.jpg" in public
            for name, h in public.items():
                assert digest(read(name)) == h and "mall/"+name not in files
        return {"root": manifest, "web": files, "public": public}


def machine_entry(entry, sites):
    """Preflight every installed role on this machine before applying any update."""
    line = next(s for s in entry.splitlines() if " -Action ACTION" in s)
    lines = [entry.split(line)[0].rstrip()]
    tasks = [(method, site) for method in ("check", "apply") for site in sites]
    for pos, (method, site) in enumerate(tasks, 1):
        lines.append(f"echo [{pos}/{len(tasks)}] {method} {site}")
        lines.append(line.replace("ACTION", method)+f" -Site {site} || goto failed")
    lines.extend(["echo All selected sites are running V4.0 P0.", 'set "RESULT=0"', "goto finish",
                  ":failed", "echo Operation failed. No further sites will be changed. See above.",
                  'set "RESULT=1"', ":finish", 'if not "%ADECO_NO_PAUSE%"=="1" pause', "exit /b %RESULT%"])
    return "\n".join(lines)+"\n"


def build():
    files = {}
    def write(name, blob):
        if isinstance(blob, str):
            blob = blob.replace("\n", "\r\n").encode("utf-8")
        files[name] = blob

    sources = {n: h for h, n in (line.split(None, 1) for line in
               (SOURCE/"SHA256SUMS.txt").read_text(encoding="utf-8-sig").splitlines() if line)}
    allsites = {site: payload(site, sources, write) for site in SITES}
    manifest = json.dumps(allsites, ensure_ascii=False, indent=2)
    write("payload.json", manifest)
    upgrade = (HERE/"upgrade.mjs").read_text(encoding="utf-8")
    write("upgrade.mjs", upgrade.replace("// EXISTING_INSTANCE_CONTROL", controller()).replace(
          "MANIFEST_DIGEST", digest(files["payload.json"])))
    write("upgrade.ps1", "\ufeff"+bootstrap().replace("NODE_DIGEST", digest(files["upgrade.mjs"])))
    entry = (WIN/"entry.cmd").read_text(encoding="utf-8-sig").replace(r"windows\bootstrap.ps1", "upgrade.ps1")
    for i, action in enumerate(("check", "apply", "rollback")):
        write(f"0{i}_{action}.cmd", entry.replace("ACTION", action))
    write("A_upgrade_ads.cmd", machine_entry(entry, SITES[:1]))
    write("B_upgrade_sites.cmd", machine_entry(entry, SITES[1:]))
    write("升级说明.txt", "\ufeff"+(HERE/"README.md").read_text(encoding="utf-8"))
    TARGET.mkdir(parents=True, exist_ok=True)
    name = "upgrade-v4.zip"
    with ZipFile(DEST/name, "w", compression=ZIP_DEFLATED, compresslevel=6) as archive:
        for key, value in files.items():
            output = TARGET/key
            output.parent.mkdir(parents=True, exist_ok=True)
            output.write_bytes(value)
            archive.writestr("upgrade-v4/"+key, value)
    (DEST/"升级说明.txt").write_bytes(files["升级说明.txt"])
    result = digest((DEST/name).read_bytes())+"  "+name+"\n"
    (DEST/"SHA256SUMS.txt").write_text(result, encoding="ascii")
    print(len(files), "files", result.strip())


if __name__ == "__main__":
    build()
