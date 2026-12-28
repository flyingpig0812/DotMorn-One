#!/usr/bin/env python3
"""Exercise the app's actual freedesktop notification and activation callback."""
from pathlib import Path
from tempfile import TemporaryDirectory
import json
import os
import re
import subprocess
import sys
import time

from smoke import run


def desktop(root, invoke, until, execute, traffic):
    def dunst(*args):
        return subprocess.check_output(["dunstctl", *args], text=True, timeout=5).strip()

    # Ubuntu 22.04 ships Dunst 1.5 without count/history. Inspect the actual
    # freedesktop messages on our private bus and still click via dunstctl.
    modern = "count" in subprocess.run(
        ["dunstctl", "help"], text=True, stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT, timeout=5, check=False,
    ).stdout

    def events(method):
        return traffic.read_text(encoding="utf-8").count(" member=" + method + "\n")

    def shown():
        if modern:
            return int(dunst("count", "displayed"))
        return events("Notify") - events("NotificationClosed")

    overdue = "逾期回调 🍁"
    (root / "提醒.md").write_text("- [ ] " + overdue + " 📅 2004-08-01\n", encoding="utf-8")
    until(lambda: len(invoke("knowledge", "tasks", str(root))) == 1, 35)
    assert invoke("task_notification", "status", str(root)) == "ready"
    assert shown() == 0
    assert not execute("return !!document.querySelector('.task-header')")
    state = invoke("task_reminder", "set", str(root),
                   {"enabled": True, "time": "00:00", "systemNotification": True})
    assert state["summary"]["overdue"] == 1 and state["summary"]["dueToday"] == 0
    until(lambda: shown() == 1)
    for _ in range(3):
        invoke("task_reminder", "get", str(root))
    # Activate the server's default action rather than manually calling an app callback.
    dunst("action")
    until(lambda: execute("""return document.querySelector('.task-title h1')?.innerText === '已逾期'
                          && document.body.innerText.includes(arguments[0])""", overdue))
    if shown():
        dunst("close")
    until(lambda: shown() == 0)
    until(lambda: events("NotificationClosed") == 1)
    assert events("Notify") == 1 and events("ActionInvoked") == 1
    wire = traffic.read_text(encoding="utf-8")
    assert overdue not in wire, "The note content should not appear on the lock screen"
    if modern:
        history = json.loads(dunst("history"))["data"][0]
        assert len(history) == 1
        entry = history[0]
        icon, title, body = (entry[k]["data"] for k in ("icon_path", "summary", "body"))
    else:
        # Notify(app_name, replaces_id, app_icon, summary, body, actions, ...).
        message = wire.split(" member=Notify\n", 1)[1]
        icon, title, body = re.findall(r'^\s*string "([^"]*)"', message, re.MULTILINE)[1:4]
    assert Path(icon).name == "dotmorn-one.png" and Path(icon).is_file(), icon
    assert title == "DotMorn One · 任务到期提醒"
    assert "已逾期 1 项" in body
    print("PASS D-Bus notification, bundled icon, deduplication, default action, correct overdue list", flush=True)


def main(binary):
    # The public entry point creates both sessions. Never consume a user's notifications.
    if os.environ.get("DOTMORN_PRIVATE_NOTIFY") != "1":
        subprocess.run(["xvfb-run", "-a", "-s", "-screen 0 1512x982x24", "dbus-run-session",
                        "--", sys.executable, "-u", __file__, binary],
                       check=True, env=dict(os.environ, DOTMORN_PRIVATE_NOTIFY="1"))
        return
    assert os.environ["DISPLAY"].startswith(":") and os.environ["XAUTHORITY"]
    assert os.environ["DBUS_SESSION_BUS_ADDRESS"].startswith("unix:")
    with TemporaryDirectory(prefix="dotmorn-notify-") as td:
        folder = Path(td)
        config = folder / "dunstrc"
        config.write_text("[global]\n  enable_posix_regex = true\n[urgency_normal]\n  timeout = 0\n")
        with subprocess.Popen(["dunst", "-config", config]) as daemon:
            try:
                for _ in range(70):
                    assert daemon.poll() is None, "Dunst failed to start"
                    ready = subprocess.run(
                        ["dbus-send", "--session", "--print-reply", "--dest=org.freedesktop.DBus",
                         "/org/freedesktop/DBus", "org.freedesktop.DBus.NameHasOwner",
                         "string:org.freedesktop.Notifications"], capture_output=True, timeout=5, check=True)
                    if b"boolean true" in ready.stdout:
                        break
                    time.sleep(.1)
                else:
                    raise TimeoutError("Dunst never appeared on the private bus")
                traffic = folder / "notifications.log"
                match = "interface='org.freedesktop.Notifications'"
                with traffic.open("wb") as log, subprocess.Popen(
                    ["dbus-monitor", "--session", match], stdout=log,
                ) as monitor:
                    try:
                        for _ in range(50):
                            if b"member=NameAcquired" in traffic.read_bytes():
                                break
                            time.sleep(.05)
                        else:
                            raise TimeoutError("Private notification monitor did not attach")
                        run(binary, folder, scenario=lambda *args: desktop(*args, traffic))
                    finally:
                        monitor.terminate()
            finally:
                daemon.terminate()
                try:
                    daemon.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    daemon.kill()


if __name__ == "__main__":
    main(Path(sys.argv[1]).resolve(strict=True))
