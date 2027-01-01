"""Package public files only, reproducibly, for a developer with no access to our repository."""
from hashlib import sha256
from io import BytesIO
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo
import ipaddress
import json
import re

base = Path(__file__).resolve().parent.parent
public = base / "ads/frontend/dist/connect"
dest = base / "releases/AdEco-Partners-V4.0-Web"
dest.mkdir(exist_ok=True, parents=True)
data = {"开始接入.html": (base / "docs/v4.0/connect/开始接入.html").read_bytes()}
for filename in ("publisher.zip", "commerce.zip", "products.csv", "SHA256SUMS.txt"):
    data[filename] = (public / filename).read_bytes()

for kind, samples in (
    ("publisher", {"adpulse-connect.mjs", "adpulse.js", "v3-publisher.mjs", "v3_publisher.py"}),
    ("commerce", {"adpulse-shop.mjs", "v3-commerce.mjs", "v4_shop.py", "product.json"}),
):
    name = kind + ".zip"
    expected = sha256(data[name]).hexdigest() + "  " + name
    assert expected in data["SHA256SUMS.txt"].decode().splitlines()
    with ZipFile(BytesIO(data[name])) as kit:
        assert kit.testzip() is None
        assert len(kit.infolist()) == 7
        assert set(kit.namelist()) == samples | {"README.md", "adpulse-api.json", "v4-validate.mjs"}
        assert kit.read("README.md") == (base / ("docs/v4.0/connect/" + kind + ".md")).read_bytes()
        spec = kit.read("adpulse-api.json")
        assert spec == (base / "docs/v4.0/adpulse-api.json").read_bytes()
        assert len(json.loads(spec)["paths"]) == 17
        if kind == "publisher":
            guide = kit.read("README.md").decode()
            assert "/ads/sdk.js" in guide and "极简投放" in guide and "深度接入" in guide
        for sample in samples | {"v4-validate.mjs"}:
            parent = "common" if sample == "adpulse.js" else "examples"
            assert kit.read(sample) == (base / parent / sample).read_bytes()
        for f in kit.namelist():
            data[name + "/" + f] = kit.read(f)

template = (base / "docs/v4.0/connect/reference-template.html").read_text(encoding="utf-8")
assert template.count("@@spec@@") == 1
compact = json.dumps(json.loads(spec), separators=(",", ":"), ensure_ascii=False).replace("<", "\\u003c")
data["接口速查.html"] = template.replace("@@spec@@", compact).encode("utf-8")
for item in data.values():
    for private in (b"PRIVATE KEY-----", b"Demo@2026", b":\\Users\\"):
        assert private not in item, "Unexpected private marker"
    for addr in re.findall(rb"(?<![\d.])(?:[0-9]{1,3}\.){3}[0-9]{1,3}(?![\d.])", item):
        try:
            ip = ipaddress.ip_address(addr.decode("ascii"))
        except ValueError:
            continue
        assert not ip.is_global, "Unexpected public IP in partner file"

archive = dest.parent / (dest.name + ".zip")
with ZipFile(archive, mode="w") as target:
    for name, value in data.items():
        if "/" not in name:
            (dest / name).write_bytes(value)
            entry = ZipInfo(name, date_time=(2026, 1, 1, 0, 0, 0))
            entry.compress_type = ZIP_DEFLATED
            target.writestr(entry, value)
with ZipFile(archive) as check:
    assert check.testzip() is None
    assert len(check.infolist()) == 6
    for name in check.namelist():
        assert check.read(name) == (dest / name).read_bytes()
print("PASS partner archive, 6 public files, both 7-file developer kits and 17 documented paths", sha256(archive.read_bytes()).hexdigest())