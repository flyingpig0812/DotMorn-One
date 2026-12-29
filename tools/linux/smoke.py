"""Drive the actual GTK webview in an isolated profile, without touching installed apps."""
from pathlib import Path
from tempfile import TemporaryDirectory
import json
import os
import socket
import subprocess
import sys
import time
import wave
import urllib.error
import urllib.request



def verify_mobile_peer(peer_port, root, invoke, until):
    """Consume the Android app's real upload on the same loopback-only fixture."""
    import base64
    import secrets
    assert 1024 <= peer_port <= 65535

    def go(kind, **data):
        reply = invoke("sync", "run", str(root), {"kind": kind, **data})
        if reply.get("error"):
            raise RuntimeError(kind + " " + reply["message"])
        return reply

    config = dict(go("status")["config"], provider="webdav", auto=False, startup=False,
                  endpoint="http://127.0.0.1:" + str(peer_port) + "/dav", username="loopback")
    go("configure", config=config, keys={"password": secrets.token_hex(20)})
    try:
        plan = go("preview")["plan"]
        assert plan["first"] and len(plan["changes"]) >= 7
        assert go("apply", id=plan["id"])["changed"]
        data = Path(__file__).resolve().parents[2] / "tests/fixtures/portable.json"
        corpus = json.loads(data.read_text(encoding="utf-8"))
        for file, value in corpus.items():
            expected = value.encode() if isinstance(value, str) else base64.b64decode(value["base64"])
            if file == "Daily/2026-12-01.md":
                expected = "手机复验 🍁".encode() + expected
            assert (root / file).read_bytes() == expected, file
        until(lambda: any(t["completed"] and "移动回归" in t["text"]
                          for t in invoke("knowledge", "tasks", str(root))))
        assert not go("preview")["plan"]["changes"]
        doc = invoke("vault", "create", "远端", "# 来自桌面\n")
        assert doc["path"] == "远端.md"
        plan = go("preview")["plan"]
        assert len(plan["changes"]) == 1 and plan["changes"][0]["kind"] == "upload"
        # "changed" signals local edits to refresh. A pure upload leaves the local vault alone.
        assert not go("apply", id=plan["id"])["changed"]
        assert not go("preview")["plan"]["changes"]
        print("PASS Android -> GTK desktop, 6 files byte-exact, completed task -> desktop reply", flush=True)
    finally:
        go("forget")


def run(browser, folder, peer_port=None, provider=None, scenario=None, xdg_home=False, prepare=None, measure=False, reopen=False,
        expected_theme="lavender"):
    with socket.socket() as available:
        available.bind(("127.0.0.1", 0))
        port = available.getsockname()[1]
    profile = folder / "profile"
    if xdg_home:
        assert folder.name.startswith("dotmorn-xdg-") and Path.home() == folder
        assert os.environ["XDG_DATA_HOME"] == str(folder / ".local/share")
        profile = folder / ".local/share/app.dotmorn.one"
    root = folder / "中文资料 🚀"
    if reopen:
        # Reopen the exact files left by the previous binary. Never seed missing data.
        assert scenario and not prepare and not xdg_home
        assert root.is_dir() and (profile / "workspace.json").is_file()
        assert json.loads((profile / "workspace.json").read_text())["root"] == str(root)
    else:
        profile.mkdir()
        root.mkdir()
        for key, value in {"workspace": {"root": str(root)}, "tray": {"enabled": False}, "appearance": {"theme": "lavender"}}.items():
            (profile / (key + ".json")).write_text(json.dumps(value))
        if prepare:
            prepare(root, profile)
    startup_only = os.environ.get("DOTMORN_STARTUP_ONLY") == "1"
    if not startup_only and peer_port is None and provider is None and scenario is None:
        doc = root / "测试笔记.md"
        doc.write_text("# Linux\n\n中文原文 📝\n- [ ] 示例\n")
        with wave.open(str(root / '静音.wav'), 'wb') as w:
            w.setparams((1, 2, 8000, 0, 'NONE', 'not compressed'))
            w.writeframes(bytes(8000))
        subprocess.run([
            "gst-launch-1.0", "-q", "videotestsrc", "pattern=black", "num-buffers=5", "!",
            "video/x-raw,width=64,height=64,framerate=10/1", "!", "vp8enc", "!",
            "webmmux", "!", "filesink", "location=" + str(root / "黑屏.webm")
        ], timeout=15, check=True)
        (root / "媒体预览.md").write_text("# 音频\n\n![[静音.wav]]\n\n![[黑屏.webm]]\n")
    env = dict(os.environ, DOTMORN_PROFILE=str(profile),
               TAURI_WEBVIEW_AUTOMATION="true", XDG_DATA_HOME=str(folder / "data"),
               XDG_CACHE_HOME=str(folder / "cache"), XDG_CONFIG_HOME=str(folder / "config"))
    if xdg_home:
        env = dict(os.environ, TAURI_WEBVIEW_AUTOMATION="true")
    # Existing interaction scripts target the Simplified Chinese UI on every CI host.
    env.setdefault('DOTMORN_TEST_LOCALE', 'zh-CN')
    driver = subprocess.Popen(["WebKitWebDriver", "--port=" + str(port)], env=env)
    base = "http://127.0.0.1:" + str(port)

    def call(route, payload=None, method=None):
        body = None if payload is None else json.dumps(payload).encode()
        req = urllib.request.Request(base + route, data=body, method=method, headers={"Content-Type": "application/json"})
        try:
            with urllib.request.urlopen(req, timeout=30) as response:
                return json.load(response)["value"]
        except urllib.error.HTTPError as error:
            raise RuntimeError(error.read().decode()[:800]) from error

    def until(fn, timeout=20):
        end = time.monotonic() + timeout
        while time.monotonic() < end:
            v = fn()
            if v:
                return v
            time.sleep(.1)
        raise TimeoutError("Timed out at " + repr(fn))

    def started():
        if driver.poll() is not None:
            raise RuntimeError("WebKitWebDriver exited early")
        try:
            return call("/status")["ready"]
        except urllib.error.URLError:
            return False

    def execute(script, *args, async_js=False):
        return call("/execute/" + ("async" if async_js else "sync"), {"script": script, "args": list(args)})

    def invoke(domain, op, *args):
        result = execute("""
            const done = arguments[3];
            window.__TAURI_INTERNALS__.invoke(arguments[0]+'_command', {request:{op:arguments[1],args:arguments[2]}})
                .then(value=>done({value})).catch(error=>done({error}));
        """, domain, op, args, async_js=True)
        assert "error" not in result, result
        return result["value"]

    connected = False
    try:
        until(started)
        launched = time.monotonic()
        response = call("/session", {"capabilities": {"alwaysMatch": {
            "webkitgtk:browserOptions": {"binary": str(browser.resolve()), "args": []}}}})
        base += "/session/" + response["sessionId"]
        connected = True
        print("WebKitGTK attached", response["capabilities"].get("browserName"), flush=True)
        until(lambda: execute("return !!document.querySelector('.theme-trigger')"))
        until(lambda: execute("return document.documentElement.dataset.theme") == expected_theme)
        assert invoke("about", "details")["platform"] == "linux"
        if measure:
            ready = time.monotonic()
            print("GTK WebDriver session to theme control (ms)", round(1000*(ready-launched)), flush=True)
            # Read only descendants of the driver that we started. Record process
            # birth ticks as well as PIDs so PID reuse cannot indicate a leak.
            def identity(pid):
                try:
                    fields = Path(f"/proc/{pid}/stat").read_text().rsplit(")", 1)[1].split()
                    return None if fields[0] == "Z" else fields[19]
                except (FileNotFoundError, ProcessLookupError):
                    return None

            def processes(pid):
                found = {}
                for entry in Path(f"/proc/{pid}/task").glob("*/children"):
                    try:
                        children = entry.read_text().split()
                    except (FileNotFoundError, ProcessLookupError):
                        continue
                    for child in children:
                        birth = identity(child)
                        if birth:
                            found[child] = birth
                            found.update(processes(child))
                return found
        if startup_only:
            print("PASS GTK startup", flush=True)
        elif scenario:
            until(lambda: (profile / 'index-rust').is_dir())
            scenario(root, invoke, until, execute)
        elif provider:
            provider(root, invoke, until)
        elif peer_port is not None:
            verify_mobile_peer(peer_port, root, invoke, until)
            until(lambda: execute("""return !!document.querySelector('[data-item="索引.md"]')"""))
        else:
            until(lambda: execute("""const item=document.querySelector('[data-item="测试笔记.md"]');
                if(!item)return false;item.click();return true"""))
            until(lambda: execute("return !!document.querySelector('.primary-group .cm-content')"))
            execute("""const editor=document.querySelector('.primary-group .cm-content');
                 editor.focus();const s=getSelection();s.collapse(editor.firstChild.firstChild||editor.firstChild,0);""")
            call("/actions", {"actions": [{"type": "key", "id": "keyboard", "actions": [
                a for key in "linux-" for a in ({"type": "keyDown", "value": key}, {"type": "keyUp", "value": key})
            ] + [{"type": "keyDown", "value": "\ue009"}, {"type": "keyDown", "value": "s"},
                 {"type": "keyUp", "value": "s"}, {"type": "keyUp", "value": "\ue009"}]}]})
            until(lambda: "linux-" in doc.read_text())
            note = invoke("vault", "read", doc.name)
            assert note["text"] == doc.read_text() and "中文原文 📝" in note["text"]
            until(lambda: invoke("work","query","linux-","","全部","",10)["total"] == 1)
            assert len(invoke("knowledge", "tasks", str(root))) == 1
            # Only interact with the clipboard when running on a private Xvfb display.
            if os.environ.get("DOTMORN_TEST_PRIVATE_XVFB") == "1":
                if not os.environ.get("DISPLAY", "").startswith(":") or not os.environ.get("XAUTHORITY"):
                    raise RuntimeError("Start the clipboard test under xvfb-run")
                sample = "中文代码 🍁\nSELECT 1"
                invoke("work", "copyCode", sample)
                assert invoke("work", "editorClipboard", "read") == sample
                invoke("work", "editorClipboard", "write", "多行\n二次写入")
                assert invoke("work", "editorClipboard", "read") == "多行\n二次写入"
                print("PASS isolated X11 clipboard, Unicode code copy, read and write", flush=True)
            # Exercise the actual Markdown embed and the preview's private URL lifecycle.
            until(lambda: execute("""const item=document.querySelector('[data-item="媒体预览.md"]');
                if(!item)return false;item.click();return true"""))
            until(lambda: execute("return document.querySelector('.cm-content')?.innerText.includes('音频') || !!document.querySelector('audio')"))
            execute("""if(!document.querySelector('audio'))document.querySelector('[data-reading]').click();""")
            until(lambda: execute("""const a=document.querySelector('audio');
                return !!(a&&(a.error||a.readyState>0));"""))
            audio=execute("""const a=document.querySelector('audio');
                return [a.duration,a.readyState,a.error?.code||0,a.src.startsWith('blob:')];""")
            assert audio[2] == 0 and abs(audio[0] - .5) < .02 and audio[3], audio
            until(lambda: execute("""const v=document.querySelector('video');
                return !!(v&&(v.error||v.readyState>0));"""))
            video=execute("""const v=document.querySelector('video');
                return [v.videoWidth,v.videoHeight,v.error?.code||0,v.src.startsWith('blob:')];""")
            assert video == [64,64,0,True], video
            execute("""const sources=new Set(['audio','video'].map(k=>document.querySelector(k).src));
                const revoke=URL.revokeObjectURL.bind(URL);
                URL.revokeObjectURL=url=>{sources.delete(url);window.released=sources.size===0;revoke(url)};
                document.querySelector('[data-item="测试笔记.md"]').click()""")
            until(lambda: execute("return !!window.released"))
            print("PASS GTK media preview, 0.5s WAV, VP8 WebM, both blobs released",flush=True)
            doc.write_text("外部版本")
            result = invoke("vault", "save", doc.name, "覆盖", note["revision"], str(root))
            assert not result["ok"] and doc.read_text() == "外部版本"
            print("PASS GTK open, theme, CodeMirror keyboard/save, re-read, FTS, tasks, external conflict", flush=True)
        if measure:
            if callable(measure):
                measure(launched, ready, lambda: processes(driver.pid))
            else:
                time.sleep(3)
            owned = processes(driver.pid)
            assert owned, "No application subprocess to measure"
            resident = sum(int(Path(f"/proc/{pid}/statm").read_text().split()[1]) for pid in owned)
            print("GTK process count and summed RSS MiB (includes shared pages)", len(owned),
                  round(resident*os.sysconf("SC_PAGE_SIZE")/1048576, 2), flush=True)
        execute("""setTimeout(()=>document.querySelector('[data-window-close], [title="关闭窗口"]').click(),50)""")
        def closed():
            try:
                return not call("/window/handles")
            except (RuntimeError, urllib.error.URLError):
                return True
        until(closed, 10)
        if measure:
            until(lambda: all(identity(pid) != birth for pid, birth in owned.items()), 15)
            print("PASS GTK application process tree released", flush=True)
        print("PASS GTK close through the application", flush=True)
    except Exception:
        if connected:
            try:
                print("Page:", execute("return [location.href,document.title,document.body.innerText.slice(0,400)]"))
            except Exception:
                pass
        raise
    finally:
        if connected:
            try:
                call("", method="DELETE")
            except Exception:
                pass
        driver.terminate()
        driver.wait(timeout=10)


if __name__ == "__main__":
    with TemporaryDirectory(prefix="dotmorn-linux-") as temp:
        run(Path(sys.argv[1]), Path(temp), int(sys.argv[2]) if len(sys.argv) == 3 else None)
