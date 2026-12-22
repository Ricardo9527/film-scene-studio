"""Recover the optional example from a Studio 0.3.13 ZIP or an installed copy."""
import argparse
import base64
import hashlib
import json
import os
from pathlib import Path
import tempfile
import zipfile

root = Path(__file__).resolve().parent.parent / "统一工作区"
digest = "d888c585615bf6e7b3745566ee2ab10f54cfef6ac56541bc24c3e8b245296d45"
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("source", type=Path, help="Mac/Windows ZIP or TeaHouse.json")
args = parser.parse_args()

if zipfile.is_zipfile(args.source):
    with zipfile.ZipFile(args.source) as package:
        names = [name for name in package.namelist() if name.endswith("/Unified/TeaHouse.json")]
        if len(names) != 1 or package.getinfo(names[0]).file_size > 80000000:
            parser.error("Expected one Studio 0.3.13 example")
        data = package.read(names[0])
else:
    data = args.source.read_bytes()
if hashlib.sha256(data).hexdigest() != digest:
    parser.error("Example SHA-256 mismatch")

sample = json.loads(data)
target = root / ".example"
if target.is_symlink():
    parser.error("Refusing a symlinked example directory")
target.mkdir(exist_ok=True)
with tempfile.TemporaryDirectory(dir=root) as staging:
    stage = Path(staging)
    (stage / "inputs").mkdir()
    (stage / "B").mkdir()
    (stage / "TeaHouse.json").write_bytes(data)
    (stage / "cameras.json").write_text(json.dumps([row["c"] for row in sample["data"]]), encoding="utf-8")
    for row in sample["data"]:
        num = row["no"]
        for key, suffix in [("day", ".jpg"), ("exr", ".exr"), ("vis", "-depth.png")]:
            (stage / "inputs" / (num + suffix)).write_bytes(base64.b64decode(row[key]))
        dest = "inputs/05-night.png" if num == "05" else "B/" + num + ".png"
        (stage / dest).write_bytes(base64.b64decode(row["night"]))
    for splat in sample["splats"]:
        (stage / (splat["id"] + ".spz")).write_bytes(base64.b64decode(splat["bytes"]))
    for item in stage.rglob("*"):
        if not item.is_file():
            continue
        out = target / item.relative_to(stage)
        if out.parent.is_symlink():
            parser.error("Refusing a symlinked example subdirectory")
        out.parent.mkdir(exist_ok=True)
        os.replace(item, out)
print("Studio example ready", target / "TeaHouse.json")
