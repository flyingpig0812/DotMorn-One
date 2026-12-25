"""Stage compatibility assets for clients released under the DotTask name."""
import json
import shutil
import sys
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED

folder = Path(sys.argv[1])
version = sys.argv[2]
prefix = f"DotMorn-One-{version}-win-x64"
legacy = f"DotTask-{version}-win-x64"
for suffix in ("-Setup.exe", ".exe"):
    (folder / (legacy + suffix)).hardlink_to(folder / (prefix + suffix))

# The old ZIP updater validates package.json and starts DotTask.exe directly.
metadata = "resources/app/package.json"
with ZipFile(folder / (prefix + ".zip")) as src, ZipFile(
    folder / (legacy + ".zip"), "x", compression=ZIP_DEFLATED
) as dst:
    info = json.loads(src.read(metadata))
    if info["productName"] != "DotMorn One" or info["version"] != version:
        raise ValueError("Unexpected application metadata")
    src.getinfo("DotMorn One.exe")
    for name in src.namelist():
        if name == metadata:
            info["productName"] = "DotTask"
            dst.writestr(metadata, json.dumps(info))
            continue
        target = "DotTask.exe" if name == "DotMorn One.exe" else name
        with src.open(name) as reader, dst.open(target, "w") as writer:
            shutil.copyfileobj(reader, writer)
