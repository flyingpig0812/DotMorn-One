"""Run the Linux update dialog against an ephemeral signed feed on loopback."""
import json
import os
import subprocess
import sys
import threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from tempfile import TemporaryDirectory

from smoke import run

VERSION = "99.0.0"
MANIFEST = "dotmorn-one.json"

# The private key stays inside Node. The server can only read the test feed.
SIGN = """
import {generateKeyPairSync} from 'node:crypto';
import {manifest} from './apps/desktop/scripts/generate-update-manifest.mjs';
const {privateKey, publicKey}=generateKeyPairSync('ed25519');
const pub=publicKey.export({type:'spki',format:'pem'}).toString();
await manifest(process.argv[1],process.argv[2],'隔离更新测试',
  privateKey.export({type:'pkcs8',format:'pem'}).toString(),pub);
process.stdout.write(pub);
"""


class Feed(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def click(until, execute, name):
    until(lambda: execute("""
        const b=Array.from(document.querySelectorAll('button')).find(x=>x.getClientRects().length
          && !x.disabled && (x.getAttribute('aria-label')===arguments[0] || x.innerText.trim()===arguments[0]));
        if(!b)return false;
        b.click();return true""", name))


def check_packages(root, invoke, until, execute, expected):
    state = invoke("updates", "command", "status")
    assert state["kind"] == expected, state["kind"]
    linked = os.environ.get("GITHUB_REF_TYPE") == "tag"
    assert state["canUpdate"] == linked
    click(until, execute, "设置")
    click(until, execute, "关于与更新")
    until(lambda: execute("return !!document.querySelector('.dt-updates')"))
    text = execute("return document.querySelector('.dt-updates').innerText")
    assert ("DEB" if expected == "deb" else "AppImage") in text
    if linked:
        assert "检查更新" in text
        click(until, execute, "取消")
        return
    assert "自动检查和下载已关闭" in text and "查看官方发布页" in text
    assert "立即安装" not in text and "检查更新" not in text
    click(until, execute, "取消")
    print("PASS detected", expected, "and disabled update checks without a trust key")


def check_feed(root, invoke, until, execute, release, shown):
    def command(op):
        return invoke("updates", "command", op)
    status = command("status")
    assert status["canUpdate"] and status["kind"] == "appimage"
    assert status["prefs"]["mode"] == "automatic"
    assert command("check")["stage"] == "ready"
    until(lambda: execute("return !!document.querySelector('.du-dialog[open]')"))
    text = execute("return document.querySelector('.du-dialog').innerText")
    filename = "DotMorn-One-" + VERSION + "-linux-x64.AppImage"
    assert filename in text and "校验并打开所在文件夹" in text and "立即安装" not in text
    path = root.parent / "profile/updates-tauri" / VERSION / filename
    assert path.read_bytes() == (release / filename).read_bytes()
    assert not os.access(path, os.X_OK)
    click(until, execute, "稍后提醒")
    until(lambda: command("status")["stage"] == "deferred")
    assert command("show")["stage"] == "ready"
    path.write_bytes(b"X" * path.stat().st_size)
    click(until, execute, "校验并打开所在文件夹")
    until(lambda: command("status")["stage"] == "failed")
    assert "校验" in command("status")["message"]
    assert not shown, "A damaged package was handed to the file manager"
    assert command("download")["stage"] == "ready"
    assert path.read_bytes() == (release / filename).read_bytes()
    click(until, execute, "校验并打开所在文件夹")
    until(lambda: bool(shown))
    assert shown == [path.resolve().as_uri()]
    until(lambda: command("status")["stage"] == "deferred")
    print("PASS signed Linux manifest, automatic download, tamper rejection, retry and FileManager1 URI")


def exercise_handoff(binary, folder, release):
    # main() runs this probe on a fresh session bus. Refuse an existing file
    # manager and record exactly which URI the opener sends to the desktop.
    import dbus
    import dbus.service
    from dbus.mainloop.glib import DBusGMainLoop
    from gi.repository import GLib

    DBusGMainLoop(set_as_default=True)
    service = "org.freedesktop.FileManager1"
    shown = []

    class FileManager(dbus.service.Object):
        @dbus.service.method(service, in_signature="ass", out_signature="")
        def ShowItems(self, uris, startup_id):
            shown.extend(map(str, uris))

    bus = dbus.SessionBus()
    assert not bus.name_has_owner(service)
    owner = dbus.service.BusName(service, bus=bus, do_not_queue=True)
    manager = FileManager(owner, "/org/freedesktop/FileManager1")
    loop = GLib.MainLoop()
    thread = threading.Thread(target=loop.run, daemon=True)
    thread.start()
    try:
        run(binary, folder, scenario=partial(check_feed, release=release, shown=shown))
    finally:
        loop.quit()
        thread.join(timeout=3)
        manager.remove_from_connection()
        bus.close()


def main(binary, expected):
    with TemporaryDirectory(prefix="dotmorn-upgrade-") as temp:
        folder = Path(temp)
        if expected in ("deb", "appimage"):
            run(binary, folder, scenario=partial(check_packages, expected=expected))
            return
        assert expected == "debug"
        feed = folder / "feed"
        release = feed / ("v" + VERSION)
        release.mkdir(parents=True)
        for ext in ("deb", "AppImage"):
            (release / f"DotMorn-One-{VERSION}-linux-x64.{ext}").write_bytes((ext * 8192).encode())
        for suffix in ("-Setup.exe", ".exe", ".zip"):
            (release / f"DotMorn-One-{VERSION}-win-x64{suffix}").write_bytes(b"fixture")
        pub = subprocess.check_output(["node", "--input-type=module", "-e", SIGN, str(release), VERSION], text=True)
        (feed / "releases").write_text(json.dumps([{
            "tag_name": "v" + VERSION, "draft": False, "prerelease": False,
            "assets": [{"name": MANIFEST}]
        }]))
        with ThreadingHTTPServer(("127.0.0.1", 0), partial(Feed, directory=str(feed))) as server:
            worker = threading.Thread(target=server.serve_forever, daemon=True)
            worker.start()
            os.environ["DOTMORN_TEST_UPDATES"] = f"http://127.0.0.1:{server.server_port}/"
            os.environ["DOTMORN_TEST_PUBLIC_KEY"] = pub
            try:
                exercise_handoff(binary, folder, release)
            finally:
                server.shutdown()
                worker.join()


if __name__ == "__main__":
    if sys.argv[2:] == ["debug"]:
        subprocess.run(["dbus-run-session", "--", sys.executable, "-u", __file__,
                        sys.argv[1], "debug", "--on-test-bus"], check=True, timeout=120)
    else:
        main(Path(sys.argv[1]), sys.argv[2])
