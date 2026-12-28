"""Tray and global keyboard integration on our own X server and session bus only."""
from pathlib import Path
from tempfile import TemporaryDirectory
import os
import subprocess
import sys
import threading

import dbus
import dbus.service
from dbus.mainloop.glib import DBusGMainLoop
from gi.repository import GLib

from smoke import run

WATCHER = "org.kde.StatusNotifierWatcher"
ITEM = "org.kde.StatusNotifierItem"
MENU = "com.canonical.dbusmenu"


class Watcher(dbus.service.Object):
    """Minimal host recording the AppIndicator registration and its actual D-Bus menu."""
    def __init__(self, bus):
        self.owner = dbus.service.BusName(WATCHER, bus=bus, do_not_queue=True)
        self.registration = None
        super().__init__(self.owner, "/StatusNotifierWatcher")

    @dbus.service.method(WATCHER, in_signature="s", out_signature="", sender_keyword="sender")
    def RegisterStatusNotifierItem(self, service, sender=None):
        self.registration = (sender, service) if service.startswith("/") else (service, "/StatusNotifierItem")

    @dbus.service.method(dbus.PROPERTIES_IFACE, in_signature="ss", out_signature="v")
    def Get(self, name, prop):
        assert name == WATCHER
        return {"IsStatusNotifierHostRegistered": dbus.Boolean(True),
                "ProtocolVersion": dbus.Int32(0),
                "RegisteredStatusNotifierItems": dbus.Array([], signature="s")}[prop]


def scenario(root, invoke, until, execute):
    assert execute("return devicePixelRatio") == 2
    assert execute("return document.documentElement.scrollWidth<=innerWidth")
    bus = dbus.SessionBus()
    assert not bus.name_has_owner(WATCHER)
    original = invoke("tray", "get")
    enabled = dict(original, enabled=True, minimize=True, sync=False, close=True)
    try:
        invoke("tray", "set", enabled)
    except AssertionError as e:
        assert "系统托盘" in str(e), e
    else:
        raise AssertionError("Missing tray host was accepted")
    assert not invoke("tray", "get")["enabled"] and invoke("tray", "auto")
    print("PASS GTK no tray host leaves the main window usable")
    watcher = Watcher(bus)
    loop = GLib.MainLoop()
    worker = threading.Thread(target=loop.run, daemon=True)
    worker.start()
    key = "CommandOrControl+Alt+Shift+K"
    register = lambda enabled: invoke("task_quick_add", "set", {"enabled":enabled,"accelerator":key})
    try:
        invoke("tray", "set", enabled)
        assert invoke("tray", "get")["enabled"]
        until(lambda: watcher.registration is not None)
        dest, item_path = watcher.registration
        item = bus.get_object(dest, item_path, introspect=False)
        menu_path = item.Get(ITEM, "Menu", dbus_interface=dbus.PROPERTIES_IFACE, timeout=5)
        menu = dbus.Interface(bus.get_object(dest, menu_path), MENU)
        layout = menu.GetLayout(0, 1, ["label"], timeout=5)[1]
        labels = {str(row[1].get("label","")).replace("_",""):row[0] for row in layout[2]}
        assert {"打开 DotMorn One","设置","完全退出"} <= labels.keys(), sorted(labels)
        invoke("tray", "minimize")
        until(lambda: not invoke("tray","auto"))
        menu.Event(labels["打开 DotMorn One"], "clicked", dbus.Int32(0, variant_level=1), dbus.UInt32(0), timeout=5)
        until(lambda: invoke("tray","auto"))
        print("PASS AppIndicator registration, DBusMenu, hide and restore")
        active = register(True)
        assert active["active"] and not active.get("error"), active
        invoke("tray", "minimize")
        until(lambda: not invoke("tray","auto"))
        subprocess.run(["xdotool", "key", "ctrl+alt+shift+k"], check=True, timeout=5)
        until(lambda: invoke("tray","auto"))
        until(lambda: execute("return document.querySelector('#task-dialog-title')?.textContent === '新建任务'"))
        assert execute("""const h=document.getElementById('task-dialog-title').getBoundingClientRect();
            return h.top>=0 && h.right<=innerWidth && h.bottom<=innerHeight""")
        assert not register(False)["active"]
        subprocess.run(["xdotool", "key", "Escape"], timeout=5, check=True)
        until(lambda: execute("return !document.querySelector('#task-dialog-title')"))
        print("PASS real X11 global shortcut woke hidden app, focus, 200% scaling and unregister")
    finally:
        register(False)
        invoke("tray", "set", original)
        loop.quit()
        worker.join(timeout=5)
        watcher.remove_from_connection()


if __name__ == "__main__":
    if os.environ.get("DOTMORN_PRIVATE_X11_INTEGRATION") != "yes":
        subprocess.run(["xvfb-run","-a","-s","-screen 0 3200x2160x24 -nolisten tcp",
                        "dbus-run-session","--",sys.executable,"-u",__file__,sys.argv[1]], check=True,
                       env=dict(os.environ, DOTMORN_PRIVATE_X11_INTEGRATION="yes", GDK_SCALE="2",
                                GDK_BACKEND="x11", GDK_DPI_SCALE="1", XDG_SESSION_TYPE="x11",
                                WAYLAND_DISPLAY="", WAYLAND_SOCKET=""))
    else:
        assert os.environ["DISPLAY"].startswith(":") and os.environ["XAUTHORITY"]
        assert os.environ["DBUS_SESSION_BUS_ADDRESS"].startswith("unix:")
        DBusGMainLoop(set_as_default=True)
        with TemporaryDirectory(prefix="dotmorn-x11-") as folder:
            run(Path(sys.argv[1]), Path(folder), scenario=scenario)
