#!/usr/bin/env python3
"""Validate the disk image and run the packaged app in a temporary profile."""
import base64
import json
import os
from pathlib import Path
import plistlib
import subprocess
import sys
import tempfile
import time


def check(path):
    dmg, = path.glob("dmg/*.dmg")
    subprocess.run(["hdiutil", "verify", str(dmg)], check=True)
    bundle, = path.glob("macos/*.app")
    with (bundle / "Contents/Info.plist").open("rb") as f:
        plist = plistlib.load(f)
    assert plist["CFBundleIdentifier"] == "app.dotmorn.one.preview"
    assert plist["CFBundleShortVersionString"] == json.loads(
        Path("apps/desktop/package.json").read_text())["version"]
    binary = bundle / "Contents/MacOS" / plist["CFBundleExecutable"]
    subprocess.run(["file", str(binary)], check=True)
    if os.environ.get("APPLE_SIGNING_IDENTITY"):
        subprocess.run(["codesign", "--verify", "--strict", "--deep", str(bundle)], check=True)
    with tempfile.TemporaryDirectory(prefix="dotmorn-mac-") as name:
        base = Path(name).resolve()
        profile, root = base / "profile", base / "中文笔记"
        profile.mkdir()
        root.mkdir()
        corpus = json.loads(Path("tests/fixtures/portable.json").read_text(encoding="utf-8"))
        assert len(corpus) == 6
        expected = {}
        for name, value in corpus.items():
            dest = (root / name).resolve()
            assert dest.is_relative_to(root)
            dest.parent.mkdir(exist_ok=True, parents=True)
            data = value.encode("utf-8") if isinstance(value, str) else base64.b64decode(value["base64"], validate=True)
            dest.write_bytes(data)
            expected[dest] = data
        (profile / "tray.json").write_text(json.dumps({"enabled": False}))
        (profile / "workspace.json").write_text(json.dumps({"root": str(root)}))
        with subprocess.Popen([str(binary)], env=dict(os.environ, DOTMORN_PROFILE=str(profile))) as proc:
            try:
                for _ in range(120):
                    assert proc.poll() is None, "Application exited during startup"
                    if any((profile / "index-rust").glob("*/content.sqlite")):
                        time.sleep(3)
                        assert proc.poll() is None
                        for dest, data in expected.items():
                            assert dest.read_bytes() == data, dest.name
                        print("PASS macOS DMG, app metadata, package launch and six files preserved")
                        return
                    time.sleep(.25)
                raise TimeoutError("No index in the isolated profile")
            finally:
                if proc.poll() is None:
                    proc.terminate()
                    try:
                        proc.wait(timeout=8)
                    except subprocess.TimeoutExpired:
                        proc.kill()
                        proc.wait()


if __name__ == "__main__":
    check(Path(sys.argv[1]))
