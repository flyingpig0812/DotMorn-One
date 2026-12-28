"""Use two Linux binaries, a new home, D-Bus session and throwaway keyring.
Run under a disposable Xvfb. No installed AI client or real profile is required.
"""
import json
import os
from pathlib import Path
import secrets
import stat
import subprocess
import sys
from tempfile import TemporaryDirectory

from smoke import run

PATHS = {
    "Codex": "test-home/.codex/config.toml",
    "Claude Code": "test-home/.claude.json",
    "Cursor": "test-home/.cursor/mcp.json",
    "VS Code": "test-appdata/Code/User/mcp.json",
    "Claude Desktop": "test-appdata/Claude/claude_desktop_config.json",
    "Gemini CLI": "test-home/.gemini/settings.json",
}
NOTE = "迁移保留.md"


def prepare(root, profile):
    old = profile / "test-appdata/MyNode"
    old.mkdir(parents=True)
    (old / "appearance.json").write_text('{"theme":"light"}')
    (old / "tray.json").write_text('{"enabled":false}')
    (old / "workspace.json").write_text(json.dumps({"root": str(root)}))
    (root / NOTE).write_bytes("# 保留原文\r\n".encode())
    vscode = profile / PATHS["VS Code"]
    vscode.parent.mkdir(parents=True)
    vscode.write_text('{// 保留注释\n"servers":{"other":{"type":"stdio","command":"preserved-other","args":[]},},}')


def migration(root, invoke, until, execute):
    assert not invoke("work", "profile-id")
    assert invoke("about", "details")["profile"] == str(root.parent / "profile")
    source = {"source": "MyNode"}
    proposal = invoke("work", "profiles", "preview", source)
    copy = dict(source, token=proposal["token"])
    try:
        invoke("work", "profiles", "copy", copy)
    except AssertionError as err:
        assert "确认" in str(err), err
    else:
        raise AssertionError("A migration must require confirmation")
    invoke("work", "profiles", "copy", dict(copy, confirmed=True))
    assert not invoke("work", "profile-id")
    print("PASS migration preview, confirmation and deferred switch")


def switch_back(root, invoke, until, execute):
    assert invoke("work", "profile-id")
    assert invoke("work", "profiles", "status")["source"] == "MyNode"
    assert invoke("appearance", "get") == "light"
    until(lambda: invoke("vault", "read", NOTE)["text"].startswith("# 保留原文"))
    invoke("vault", "create", "切换时新建", "保留新增 📝\n")
    invoke("work", "profiles", "rollback", {"confirmed": True})
    assert invoke("work", "profile-id")
    print("PASS migrated preferences and staged rollback")


def verify_clients(root, invoke, until, execute):
    profile = root.parent / "profile"
    assert not invoke("work", "profile-id")
    assert invoke("work", "profiles", "status")["rollback"]
    assert invoke("appearance", "get") == "lavender"
    assert invoke("about", "details")["profile"] == str(profile)
    assert (profile / "test-appdata/MyNode/appearance.json").read_text() == '{"theme":"light"}'
    assert (root / NOTE).read_bytes() == "# 保留原文\r\n".encode()
    assert (root / "切换时新建.md").read_text() == "保留新增 📝\n"
    print("PASS original profile, old preferences and both notes survived rollback")

    def manage(op, **kw):
        return invoke("mcp", "manage", dict(kw, op=op))

    assert not manage("status")["policy"]["enabled"]
    policy = dict(enabled=True, root=str(root), rights=["notes"], allow=[], deny=["私人"])
    assert manage("save", policy=policy)["ready"]
    service = profile / "MCP/DotMornOne.Mcp"
    assert stat.S_IMODE(service.stat().st_mode) == 0o700 and not service.is_symlink()
    assert "服务可用" in manage("test")["message"]
    reports = manage("detect")["reports"]
    assert len(reports) == len(PATHS)
    assert {r["name"]: r["file"] for r in reports} == {k: str(profile / v) for k, v in PATHS.items()}

    def apply(action, names):
        request = dict(action=action, names=names)
        rows = manage("preview", **request)["reports"]
        assert len(rows) == len(names)
        assert all(r["token"] and "preserved-other" not in str(r) for r in rows)
        results = manage("apply", tokens=[r["token"] for r in rows], **request)["reports"]
        assert len(results) == len(names) and all(r["status"] == "等待重载" for r in results), [
            (r["name"], r["status"]) for r in results]

    apply("install", list(PATHS))
    for path in PATHS.values():
        encoded = (profile / path).read_text()
        assert "dotmorn-one" in encoded and str(service) in encoded, path
    vscode = profile / PATHS["VS Code"]
    saved = vscode.read_bytes()
    assert "保留注释" in saved.decode()
    apply("remove", ["VS Code"])
    assert "preserved-other" in vscode.read_text() and "dotmorn-one" not in vscode.read_text()
    apply("restore", ["VS Code"])
    assert vscode.read_bytes() == saved
    service.chmod(0o600)
    assert manage("save", policy=policy)["ready"]
    assert stat.S_IMODE(service.stat().st_mode) == 0o700
    assert "服务可用" in manage("test")["message"]
    print("PASS six isolated client paths, config apply/restore, Secret Service and executable mode")


def isolated(deb, image):
    with TemporaryDirectory(prefix="dotmorn-linux-clients-") as folder:
        home = Path(folder)
        for name in ("data", "runtime", "config", "cache", "runtime/keyring"):
            (home / name).mkdir(mode=0o700)
        env = dict(os.environ, HOME=folder, XDG_DATA_HOME=str(home / "data"),
                   XDG_CONFIG_HOME=str(home / "config"), XDG_CACHE_HOME=str(home / "cache"),
                   XDG_RUNTIME_DIR=str(home / "runtime"), GNOME_KEYRING_CONTROL=str(home / "runtime/keyring"))
        env.pop("DBUS_SESSION_BUS_ADDRESS", None)
        subprocess.run(["dbus-run-session", "--", "bash", "-ec",
                        'gnome-keyring-daemon --unlock --components=secrets >/dev/null\nexec "$@"',
                        "test-keyring", sys.executable, "-u", __file__, str(deb), str(image), "--inside"],
                       input=secrets.token_hex(24).encode(), env=env, timeout=175, check=True)


if __name__ == "__main__":
    deb, image = [Path(p).resolve(strict=True) for p in sys.argv[1:3]]
    if sys.argv[3:] == ["--inside"]:
        assert Path.home().name.startswith("dotmorn-linux-clients-")
        with TemporaryDirectory(dir=Path.home()) as folder:
            work = Path(folder)
            run(deb, work, scenario=migration, prepare=prepare)
            run(image, work, scenario=switch_back, reopen=True, expected_theme="light")
            run(deb, work, scenario=verify_clients, reopen=True)
    else:
        isolated(deb, image)
