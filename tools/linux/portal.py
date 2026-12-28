"""Exercise the Wayland shortcut client over a private D-Bus connection.

The mock only replaces the system portal. The application, WebKit, IPC,
notification of the renderer, profile writes and task dialog are real. Run
--wayland inside an isolated compositor, or use Xvfb for the transport test.
"""
from pathlib import Path
from tempfile import TemporaryDirectory
import os
import subprocess
import sys
import threading
import time

import dbus
import dbus.service
from dbus.mainloop.glib import DBusGMainLoop
from gi.repository import GLib

from smoke import run

DEST = "org.freedesktop.portal.Desktop"
ROOT = "/org/freedesktop/portal/desktop"
API = "org.freedesktop.portal.GlobalShortcuts"
REGISTRY = "org.freedesktop.host.portal.Registry"
REQUEST = "org.freedesktop.portal.Request"
SESSION = "org.freedesktop.portal.Session"


class Response(dbus.service.Object):
    @dbus.service.signal(REQUEST, signature="ua{sv}")
    def Response(self, code, result):
        pass

    @dbus.service.method(REQUEST, in_signature="", out_signature="")
    def Close(self):
        self.closed = True


class Session(dbus.service.Object):
    closed = False

    @dbus.service.method(SESSION, in_signature="", out_signature="")
    def Close(self):
        self.closed = True

    @dbus.service.signal(SESSION, signature="a{sv}")
    def Closed(self, details):
        pass


def shortcuts(description):
    return dbus.Array([("quick-add", {"trigger_description": description})] if description else [],
                      signature="(sa{sv})")


class Portal(dbus.service.Object):
    mode = "grant"
    delayed = None

    def __init__(self, bus):
        self.owner = dbus.service.BusName(DEST, bus=bus, do_not_queue=True)
        self.references = []
        self.registered = set()
        self.inspected = set()
        super().__init__(self.owner, ROOT)

    @dbus.service.method(REGISTRY, in_signature="sa{sv}", out_signature="", sender_keyword="sender")
    def Register(self, desktop_id, options, sender=None):
        if self.mode == "legacy":
            raise dbus.exceptions.DBusException("No registry", name="org.freedesktop.DBus.Error.UnknownMethod")
        assert sender not in self.registered and sender not in self.inspected
        assert desktop_id == "DotMorn One Preview" and not options
        self.registered.add(sender)

    @dbus.service.method(dbus.PROPERTIES_IFACE, in_signature="ss", out_signature="v", sender_keyword="sender")
    def Get(self, interface, name, sender=None):
        assert interface == API and name == "version"
        self.inspected.add(sender)
        return dbus.UInt32(1)

    def request(self, sender, options):
        path = ROOT + "/request/" + sender[1:].replace(".", "_") + "/" + options["handle_token"]
        reply = Response(self.owner, path)
        self.references.append(reply)
        return reply

    @dbus.service.method(API, in_signature="a{sv}", out_signature="o", sender_keyword="sender")
    def CreateSession(self, options, sender=None):
        if self.mode == "missing-id" or (self.mode != "legacy" and sender not in self.registered):
            raise dbus.exceptions.DBusException("An app id is required", name="org.freedesktop.portal.Error.NotAllowed")
        path = ROOT + "/session/" + sender[1:].replace(".", "_") + "/" + options["session_handle_token"]
        self.session = Session(self.owner, path)
        self.references.append(self.session)
        request = self.request(sender, options)
        # Deliberately race the signal with the synchronous method response.
        request.Response(0, {"session_handle": dbus.String(path)})
        return request.__dbus_object_path__

    @dbus.service.method(API, in_signature="oa(sa{sv})sa{sv}", out_signature="o", sender_keyword="sender")
    def BindShortcuts(self, session, entries, parent, options, sender=None):
        assert session == self.session.__dbus_object_path__
        assert entries[0][0] == "quick-add"
        assert entries[0][1]["preferred_trigger"] == "CTRL+ALT+SHIFT+k"
        request = self.request(sender, options)
        if self.mode == "pending":
            self.delayed = request
        elif self.mode == "deny":
            request.Response(1, {})
        else:
            request.Response(0, {"shortcuts": shortcuts("Ctrl+F8" if self.mode in ("grant", "legacy") else None)})
        return request.__dbus_object_path__

    @dbus.service.signal(API, signature="osta{sv}")
    def Activated(self, session, key, stamp, details):
        pass

    @dbus.service.signal(API, signature="oa(sa{sv})")
    def ShortcutsChanged(self, session, assignments):
        pass


def scenario(root, invoke, until, execute):
    bus = dbus.SessionBus()
    assert not bus.name_has_owner(DEST)
    get = lambda: invoke("task_quick_add", "get")
    key = "CommandOrControl+Alt+Shift+K"

    def change(enabled):
        request = invoke("task_quick_add", "set", {"enabled": enabled, "accelerator": key})
        assert request.get("backend") == "wayland", request
        assert request["settings"]["enabled"] is enabled
        return request

    def settled():
        until(lambda: not get().get("pending"))
        return get()

    change(True)
    state = settled()
    assert not state["active"] and "Wayland" in state["error"], state
    print("PASS no portal never claims a global binding")
    portal = Portal(bus)
    loop = GLib.MainLoop()
    worker = threading.Thread(target=loop.run, daemon=True)
    worker.start()
    try:
        portal.mode = "missing-id"
        change(True)
        state = settled()
        assert not state["active"] and "AppImage" in state["error"], state
        assert portal.registered, "application identity must precede all portal calls"
        portal.mode = "legacy"
        change(True)
        state = settled()
        assert state["active"] and state["trigger"] == "Ctrl+F8", state
        change(False)
        until(lambda: portal.session.closed)
        print("PASS desktop registration, missing app ID and legacy portal")
        for mode in ["deny", "unbound"]:
            portal.mode = mode
            change(True)
            state = settled()
            assert not state["active"] and state["error"], state
        print("PASS cancelled authorization and empty assignments")
        portal.mode = "pending"
        assert change(True)["pending"]
        until(lambda: portal.delayed is not None)
        assert not get()["active"]
        change(False)
        portal.delayed.Response(0, {"shortcuts": shortcuts("Ctrl+F8")})
        until(lambda: portal.session.closed)
        assert not get()["active"] and not get()["settings"]["enabled"]
        print("PASS cancelled pending binding ignored the late response")
        portal.mode = "grant"
        change(True)
        state = settled()
        assert state["active"] and state["trigger"] == "Ctrl+F8" and not state["error"], state
        session = portal.session.__dbus_object_path__
        portal.ShortcutsChanged(session, shortcuts("Ctrl+F9"))
        until(lambda: get().get("trigger") == "Ctrl+F9")
        portal.ShortcutsChanged(session, shortcuts(None))
        until(lambda: not get()["active"])
        portal.ShortcutsChanged(session, shortcuts("Ctrl+F9"))
        until(lambda: get()["active"])
        portal.session.Closed({})
        until(lambda: not get()["active"])
        assert get()["error"]
        change(True)
        assert settled()["active"]
        opened = lambda: execute("return document.querySelector('#task-dialog-title')?.textContent === '新建任务'")
        portal.Activated(session, "quick-add", 1, {})
        portal.Activated(portal.session.__dbus_object_path__, "other", 2, {})
        time.sleep(.35)
        assert not opened()
        if private := os.environ.get("DOTMORN_PRIVATE_SWAY"):
            # Only target the disposable compositor created by wayland.py.
            # The authorization backend remains a mock. Its assigned key is
            # delivered by Sway, never injected into the user's desktop.
            assert private == os.environ["XDG_RUNTIME_DIR"] and not os.environ.get("DISPLAY")
            assert Path(private).name.startswith("dotmorn-sway-")
            assert (Path(private) / os.environ["WAYLAND_DISPLAY"]).is_socket()
            marker = Path(private) / "quick-add"
            assert not marker.exists()
            subprocess.run(["wtype", "-M", "ctrl", "-k", "F8", "-m", "ctrl"], check=True, timeout=10)
            until(marker.exists)
            print("PASS Sway received the assigned Ctrl+F8 from a private virtual keyboard")
        portal.Activated(portal.session.__dbus_object_path__, "quick-add", 3, {})
        until(opened)
        print("PASS confirmed shortcut, reassignment, revocation, session loss, stale and real action")
        assert not change(False)["active"]
        until(lambda: portal.session.closed)
        print("PASS explicit unbind and portal session cleanup")
    finally:
        change(False)
        loop.quit()
        worker.join(timeout=5)


if __name__ == "__main__":
    native = "--wayland" in sys.argv
    if "--private" not in sys.argv:
        env = dict(os.environ, XDG_SESSION_TYPE="wayland")
        command = ["dbus-run-session", "--", sys.executable, "-u", __file__, *sys.argv[1:], "--private"]
        if native:
            assert env.get("WAYLAND_DISPLAY") and not env.get("DISPLAY")
            env["GDK_BACKEND"] = "wayland"
        else:
            command[:0] = ["xvfb-run", "-a", "-s", "-screen 0 1600x1000x24 -nolisten tcp"]
            env["GDK_BACKEND"] = "x11"
        # Never contact the user's portal or launch a real permission prompt.
        with TemporaryDirectory(prefix="dotmorn-bus-") as data:
            env["XDG_DATA_DIRS"] = data
            env["DOTMORN_PRIVATE_PORTAL"] = data
            subprocess.run(command, env=env, check=True, timeout=125)
    else:
        marker = os.environ.pop("DOTMORN_PRIVATE_PORTAL", "")
        assert marker and marker == os.environ["XDG_DATA_DIRS"] and Path(marker).name.startswith("dotmorn-bus-")
        assert os.environ.get("DBUS_SESSION_BUS_ADDRESS","").startswith("unix:")
        # Restrict D-Bus activation, but let the sandboxed GTK process load
        # its own schemas, themes and MIME information as usual.
        os.environ.pop("XDG_DATA_DIRS", None)
        DBusGMainLoop(set_as_default=True)
        with TemporaryDirectory(prefix="dotmorn-portal-") as folder:
            run(Path(sys.argv[1]), Path(folder), scenario=scenario)
