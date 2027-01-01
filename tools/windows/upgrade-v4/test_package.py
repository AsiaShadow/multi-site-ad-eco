"""Offline checks for the distributable. Never open a deployed site's private files."""
import hashlib
import io
import json
from pathlib import Path
import re
from zipfile import ZipFile
from build import DEST, SITES, SOURCE, TARGET, RELEASES


def digest(data):
    return hashlib.sha256(data).hexdigest()


def main():
    archive = DEST/"upgrade-v4.zip"
    assert (DEST/"SHA256SUMS.txt").read_text(encoding="ascii").strip() == digest(
        archive.read_bytes())+"  "+archive.name
    with ZipFile(archive) as z:
        assert len(z.namelist()) == len(set(z.namelist()))
        assert set(z.namelist()) == {f.relative_to(DEST).as_posix() for f in TARGET.rglob("*") if f.is_file()}
        for entry in z.namelist():
            assert entry.startswith("upgrade-v4/") and not any(k in entry.lower() for k in
                ("..", ":", "\\", "private/", "config.json", ".join.json", "runtime.properties",
                 ".p12", ".jks", ".cer", "login.txt"))
            assert z.read(entry) == (DEST/entry).read_bytes()

        def read(name):
            return z.read("upgrade-v4/"+name)

        def text(name):
            return read(name).decode("utf-8-sig")

        assert digest(read("upgrade.mjs")) in text("upgrade.ps1")
        assert digest(read("payload.json")) in text("upgrade.mjs")
        assert not any(k in text("upgrade.mjs") for k in (
            "--initialize", "ALTER USER", "DROP DATABASE", "CREATE USER", "seed.sql",
            "unlinkSync(", "rmSync(", "process.kill(pid,9)"))
        assert not any(k in text("upgrade.ps1") for k in (
            "Install-VisualRuntime", "Install-PinnedTool", "Receive-File"))
        for entry, sites in [("A_upgrade_ads.cmd", SITES[:1]), ("B_upgrade_sites.cmd", SITES[1:])]:
            expected = [(op, site) for op in ("check", "apply") for site in sites]
            assert re.findall(r"-Action (\w+) -Site (\w+) \|\| goto failed", text(entry)) == expected
        payload = json.loads(read("payload.json"))
        assert set(payload) == set(SITES)
        for site in SITES:
            source_zip = SOURCE/(site+"-v4.0-p0-windows-x64.zip")
            with ZipFile(source_zip) as src:
                for name, expected in payload[site]["root"].items():
                    blob = read("payload/"+site+"/"+name)
                    assert digest(blob) == expected and src.read(site+"/"+name) == blob
                public = {k: v for k, v in json.loads(src.read(site+"/checksums.json")).items()
                          if k.startswith("images/")}
                assert public == payload[site]["public"]
                assert len(public) == (92 if site == "ads" else 0)
                if site == "ads":
                    assert "images/news-audio.jpg" in public and "images/prod-1-shoe.jpg" in public
                    assert "catalogueImages(stage,true)" in text("upgrade.mjs")
                    assert "catalogueImages(app,true)" in text("upgrade.mjs")
            war = read("payload/"+site+"/"+site+".war")
            with ZipFile(io.BytesIO(war)) as inner:
                assert payload[site]["web"] == {k: digest(inner.read(k))
                    for k in inner.namelist() if not k.endswith("/")}
                assert "WEB-INF/runtime.properties" not in inner.namelist()
                assert "WEB-INF/mall-public.cer" not in inner.namelist()
                assert b"4.0" in inner.read("WEB-INF/classes/eco/Health.class")
            with ZipFile(RELEASES/"AdEco-Windows-Server"/(site+"-v3.0-windows-x64.zip")) as old:
                assert b"info.version" not in old.read(site+"/windows/server.mjs")
                assert json.loads(old.read(site+"/role.json")) == {"site": site}
                for name, expected in public.items():
                    assert digest(old.read(site+"/"+name)) == expected
            print("PASS", site, "original V3 controls, payload digests, V4 WAR and application manifest")
    print("PASS ZIP, entry points and package checksums")


if __name__ == "__main__":
    main()
