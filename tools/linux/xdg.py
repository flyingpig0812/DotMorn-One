#!/usr/bin/env python3
"""Launch the DEB desktop entry and test login registration in a disposable HOME."""
import json
import os
from pathlib import Path
import shlex
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory

from smoke import run


def verify(binary, desktop, root, invoke, until, execute):
    home = root.parent.resolve(strict=True)
    assert Path(invoke("about", "details")["profile"]).resolve().is_relative_to(home)
    state = invoke("work", "associations", "status")
    assert state["system"] == "linux" and state["edition"] == "deb", state
    assert all(row["state"] == "registered" for row in state["entries"]), state
    # A fresh disposable HOME only, never change the workstation's default handlers.
    assert home.name.startswith("dotmorn-xdg-") and Path(os.environ["XDG_CONFIG_HOME"]) == home / ".config"
    invoke("work", "associations", "default", "canvas")
    until(lambda: next(e for e in invoke("work", "associations", "status")["entries"]
                       if e["ext"] == "canvas")["isDefault"])
    print("PASS isolated effective default for Canvas", flush=True)
    original = invoke("tray", "get")
    assert not original["startup"] and not original["enabled"]
    entries = home / ".config/autostart"
    assert not list(entries.glob("*.desktop"))
    invoke("tray", "set", dict(original, startup=True))
    try:
        assert invoke("tray", "get")["startup"] is True
        entry, = entries.glob("*.desktop")
        command, = [line for line in entry.read_text().splitlines() if line.startswith("Exec=")]
        args = shlex.split(command.removeprefix("Exec="))
        assert Path(args[0]).resolve() == binary and args[1:] == ["--dotmorn-one-login"], command
    finally:
        invoke("tray", "set", original)
    assert not list(entries.glob("*.desktop")) and not invoke("tray", "get")["startup"]
    print("PASS XDG login enable, executable and argument, disable", flush=True)

    files = json.loads(Path("tests/fixtures/portable.json").read_text(encoding="utf-8"))
    checks = [
        ("索引.md", "text/markdown", ".primary-group .cm-content", "标题"),
        ("结构/设计.canvas", "application/x-json-canvas", ".diagram[aria-label='白板']", "索引"),
        ("结构/任务.base", "application/x-dotmorn-base", "tbody", "索引")
    ]
    for name, mime, selector, text in checks:
        target = root / name
        target.parent.mkdir(parents=True, exist_ok=True)
        with target.open("xb") as out:
            out.write(files[name].encode("utf-8"))
        discovered = subprocess.check_output(
            ["gio", "info", "-a", "standard::content-type", target], text=True, timeout=10)
        assert "standard::content-type: " + mime in discovered, discovered
        info = subprocess.check_output(["gio", "mime", mime], text=True, timeout=10)
        assert desktop.name in info, (desktop.name, info)
        # A nested desktop launch must also work while its parent folder is collapsed.
        subprocess.run(["gio", "launch", desktop, target], check=True, timeout=10)
        until(lambda: execute("return !!document.querySelector(arguments[0])?.innerText"
                              ".includes(arguments[1])", selector, text), 20)
        assert target.read_bytes() == files[name].encode("utf-8")
        print("PASS GIO desktop launch, single instance and view", mime, flush=True)


def main(prefix):
    binary = (prefix / "usr/bin/dotmorn-one").resolve(strict=True)
    share = prefix / "usr/share"
    entry, = (share / "applications").glob("*.desktop")
    xml = share / "mime/packages/app.dotmorn.one.xml"
    for name in ("canvas", "base", "markdown"):
        assert (share / f"icons/hicolor/scalable/mimetypes/app-dotmorn-one-{name}.svg").is_file()
    assert xml.is_file() and binary.is_relative_to(prefix)
    with TemporaryDirectory(prefix="dotmorn-xdg-") as td:
        home = Path(td)
        data = home / ".local/share"
        for k, value in {"HOME": home, "XDG_DATA_HOME": data, "XDG_CONFIG_HOME": home / ".config",
                         "XDG_CACHE_HOME": home / ".cache", "XDG_STATE_HOME": home / ".local/state"}.items():
            value.mkdir(parents=True, mode=0o700, exist_ok=True)
            os.environ[k] = str(value)
        os.environ["PATH"] = str(binary.parent) + os.pathsep + os.environ["PATH"]
        os.environ.pop("DOTMORN_PROFILE", None)
        os.environ.pop("APPIMAGE", None)
        applications = data / "applications"
        applications.mkdir()
        mime = data / "mime"
        (mime / "packages").mkdir(parents=True)
        desktop = applications / entry.name
        shutil.copyfile(entry, desktop)
        shutil.copyfile(xml, mime / "packages" / xml.name)
        subprocess.run(["desktop-file-validate", desktop], check=True)
        subprocess.run(["update-mime-database", mime], check=True)
        subprocess.run(["update-desktop-database", applications], check=True)
        run(binary, home, xdg_home=True,
            scenario=lambda *args: verify(binary, desktop, *args))


if __name__ == "__main__":
    main(Path(sys.argv[1]).resolve(strict=True))
