"""Run WebKitGTK and virtual keyboard input on an isolated, headless Sway seat."""
from pathlib import Path
from tempfile import TemporaryDirectory
import os
import subprocess
import sys
import time


def check(binary):
    with TemporaryDirectory(prefix="dotmorn-sway-") as runtime:
        env = dict(os.environ, HOME=runtime, XDG_RUNTIME_DIR=runtime, XDG_SESSION_TYPE="wayland",
                   GDK_BACKEND="wayland", WLR_BACKENDS="headless", WLR_RENDERER="pixman",
                   WLR_LIBINPUT_NO_DEVICES="1", DOTMORN_PRIVATE_SWAY=runtime)
        for key in ("DISPLAY", "XAUTHORITY", "WAYLAND_DISPLAY", "WAYLAND_SOCKET",
                    "DOTMORN_TEST_PRIVATE_XVFB", "SWAYSOCK", "I3SOCK", "DBUS_SESSION_BUS_ADDRESS"):
            env.pop(key, None)
        config = Path(runtime) / "config"
        config.write_text('xwayland disable\noutput * mode 1440x960\nseat seat0 fallback true\n'
                          'bindsym Control+F8 exec touch "$XDG_RUNTIME_DIR/quick-add"\n')
        compositor = subprocess.Popen(["sway", "-c", str(config)], env=env)
        try:
            for _ in range(120):
                if compositor.poll() is not None:
                    raise RuntimeError("private compositor exited")
                socket = next((f for f in Path(runtime).glob("wayland-*") if f.is_socket()), None)
                if socket:
                    break
                time.sleep(.1)
            else:
                raise TimeoutError("no private Wayland display")
            env["WAYLAND_DISPLAY"] = socket.name
            subprocess.run([sys.executable, "-u", str(Path(__file__).with_name("portal.py")),
                            str(Path(binary).resolve(strict=True)), "--wayland"],
                           env=env, check=True, timeout=155)
            print("PASS headless Sway, Xwayland disabled", Path(binary).suffix or "DEB")
        finally:
            compositor.terminate()
            try:
                compositor.wait(timeout=8)
            except subprocess.TimeoutExpired:
                compositor.kill()
                compositor.wait()


if __name__ == "__main__":
    if not sys.argv[1:] or os.geteuid() == 0:
        raise SystemExit("run as a non-root user with at least one test binary")
    for program in sys.argv[1:]:
        check(program)
