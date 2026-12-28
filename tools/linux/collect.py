"""Stage verified, versioned Linux x64 files in a new directory for each run."""
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile


def digest(path):
    sha = hashlib.sha256()
    with path.open("rb") as source:
        for chunk in iter(lambda: source.read(1024 * 1024), b""):
            sha.update(chunk)
    return sha.hexdigest()


def collect(bundle, destination):
    app = Path(__file__).resolve().parents[2] / "apps/desktop"
    version = json.loads((app / "package.json").read_text())["version"]
    tauri = json.loads((app / "src-tauri/tauri.conf.json").read_text())
    if tauri["version"] != version or not re.fullmatch(r"\d+\.\d+\.\d+(?:-(?:alpha|beta|rc)\.\d+)?", version):
        raise ValueError("Desktop and Tauri versions must agree")
    deb, = (bundle / "deb").glob("*.deb")
    image, = (bundle / "appimage").glob("*.AppImage")
    for file in (deb, image):
        if file.is_symlink() or not file.is_file() or file.stat().st_size < 1024 * 1024:
            raise ValueError(f"Incomplete Linux package: {file.name}")
        if file.name != f'{tauri["productName"]}_{version}_amd64{file.suffix}':
            raise ValueError(f"Unexpected package: {file.name}")
    for key, value in (("Architecture", "amd64"), ("Version", version)):
        if subprocess.check_output(["dpkg-deb", "-f", deb, key], text=True).strip() != value:
            raise ValueError(f"DEB {key} mismatch")
    with image.open("rb") as f:
        header = f.read(20)
        if header[:6] != b"\x7fELF\x02\x01" or header[8:11] != b"AI\x02" or header[18:] != b"\x3e\0":
            raise ValueError("Expected a type-2 x86_64 AppImage")
    with tempfile.TemporaryDirectory(prefix="linux-stage-", dir=destination.parent) as temp:
        stage = Path(temp)
        lines = []
        for file in (deb, image):
            copy = stage / f"DotMorn-One-Tauri-{version}-linux-x64{file.suffix}"
            shutil.copy(file, copy)
            expected = digest(file)
            if digest(copy) != expected:
                raise ValueError(f"Copy failed: {file.name}")
            lines.append(f"{expected}  {copy.name}\n")
        (stage / "SHA256SUMS.txt").write_text("".join(lines), encoding="ascii")
        subprocess.run(["sha256sum", "-c", "SHA256SUMS.txt"], cwd=stage, check=True)
        stage.rename(destination)


if __name__ == "__main__":
    root = Path(os.environ["BUNDLE_DIR"]).resolve(strict=True)
    out = root / "preview"
    if out.exists():
        raise FileExistsError("Use a fresh bundle directory")
    collect(root, out)
