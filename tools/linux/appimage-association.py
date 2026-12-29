"""Exercise AppImage registration under a disposable HOME, never the user's defaults."""
import os
import subprocess
import sys
from pathlib import Path
from tempfile import TemporaryDirectory
from smoke import run


def check(root, invoke, until, execute):
    assert Path.home() == root.parent and root.parent.name.startswith("dotmorn-xdg-")
    data = root.parent / ".local/share"
    assert Path(os.environ["XDG_DATA_HOME"]) == data
    assert Path(invoke("about", "details")["profile"]).resolve().is_relative_to(root.parent)
    desktop = data / "applications/app.dotmorn.one-appimage.desktop"
    def request(*args):
        return invoke("work", "associations", *args)
    state = request("status")
    assert state["edition"] == "appimage" and state["canRegister"], state
    assert not desktop.exists()
    request("register")
    subprocess.run(["desktop-file-validate", desktop], check=True)
    until(lambda: all(e["state"] == "registered" for e in request("status")["entries"]))
    (data / "mime/packages/app.dotmorn.one-appimage.xml").unlink()
    assert request("status")["entries"][1]["state"] == "broken"
    request("repair")
    assert (data / "mime/packages/app.dotmorn.one-appimage.xml").is_file()
    assert request("status")["canRemove"]
    assert Path(os.environ["XDG_CONFIG_HOME"]) == root.parent / ".config"
    request("default", "canvas")
    until(lambda: next(e for e in request("status")["entries"] if e["ext"]=="canvas")["isDefault"])
    target = root / "关联 画布.canvas"
    contents = '{"nodes":[{"id":"a","type":"text","text":"测试画布","x":0,"y":0,"width":220,"height":160}],"edges":[]}'
    target.write_text(contents, encoding="utf-8")
    subprocess.run(["gio", "launch", desktop, target], check=True, timeout=15)
    until(lambda: execute("return !!document.querySelector('.diagram[aria-label=白板]')"))
    assert target.read_text(encoding="utf-8") == contents
    print("PASS AppImage default and external activation", flush=True)
    request("unregister")
    assert not desktop.exists()
    assert not request("status")["canRemove"]
    print("PASS AppImage user registration, MIME repair and withdrawal", flush=True)


if __name__ == "__main__":
    binary = Path(sys.argv[1]).resolve(strict=True)
    assert binary.suffix == ".AppImage"
    with TemporaryDirectory(prefix="dotmorn-xdg-") as td:
        home = Path(td)
        for k, dest in {"HOME": home, "XDG_DATA_HOME": home / ".local/share",
                        "XDG_CONFIG_HOME": home / ".config", "XDG_CACHE_HOME": home / ".cache",
                        "XDG_STATE_HOME": home / ".local/state"}.items():
            dest.mkdir(mode=0o700, parents=True, exist_ok=True)
            os.environ[k] = str(dest)
        os.environ.pop("DOTMORN_PROFILE", None)
        os.environ.pop("APPIMAGE", None)
        run(binary, home, xdg_home=True, scenario=check)
