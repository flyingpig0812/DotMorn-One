#!/usr/bin/env python3
"""Drive an actual desktop bundle against disposable local Apache or MinIO.

Use a private Xvfb and DBus session. No service, bucket, address, profile or
credentials can be supplied from outside. Only the named test server is started.
"""
from contextlib import contextmanager
from pathlib import Path
from tempfile import TemporaryDirectory
from smoke import run
import argparse
import os
import secrets
import shutil
import socket
import subprocess
import time


def port():
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


@contextmanager
def serve(base, kind, user, secret):
    address = port()
    endpoint = "http://127.0.0.1:" + str(address)
    directory = base / "data"
    directory.mkdir()
    env = {"HOME": str(base), "PATH": os.environ["PATH"], "LANG": "C.UTF-8"}
    if kind == "webdav":
        if os.getuid() == 0:
            raise RuntimeError("Run Apache as an unprivileged user")
        root = Path("/usr/lib/apache2/modules")
        modules = ["mpm_event", "authn_core", "authz_core", "authz_user", "authn_file",
                   "auth_basic", "dav", "dav_fs"]
        imports = "\n".join(f"LoadModule {m}_module {root}/mod_{m}.so" for m in modules)
        config = base / "httpd.conf"
        password_file = base / "qa-users"
        subprocess.run(["htpasswd", "-iBc", str(password_file), user], env=env,
                       input=(secret + "\n").encode(), check=True, stderr=subprocess.DEVNULL)
        config.write_text(f"""ServerRoot "{base}"
DefaultRuntimeDir "{base}"
ServerName localhost
Listen 127.0.0.1:{address}
{imports}
ErrorLog "{base}/error.log"
PidFile "{base}/httpd.pid"
DavLockDB "{base}/locks"
DocumentRoot "{directory}"
<Directory "{directory}">
    Options None
    AllowOverride None
    DAV On
    AuthType Basic
    AuthName "Temporary QA"
    AuthUserFile "{password_file}"
    Require valid-user
</Directory>
""")
        command = ["apache2", "-X", "-f", str(config)]
    else:
        env.update(MINIO_ROOT_USER=user, MINIO_ROOT_PASSWORD=secret, MINIO_BROWSER="off",
                   MINIO_UPDATE="off")
        command = ["minio", "server", "--quiet", "--address", "127.0.0.1:" + str(address), str(directory)]
    if not shutil.which(command[0]):
        raise FileNotFoundError(command[0])
    # Keep the generated test credentials out of service logs and command lines.
    with subprocess.Popen(command, cwd=base, env=env, stdout=subprocess.DEVNULL,
                          stderr=subprocess.DEVNULL) as service:
        try:
            for _ in range(200):
                if service.poll() is not None:
                    raise RuntimeError(kind + " exited during startup")
                try:
                    with socket.create_connection(("127.0.0.1", address), .3):
                        break
                except OSError:
                    time.sleep(.1)
            else:
                raise TimeoutError(kind + " did not start")
            if kind == "s3":
                curl = ["curl", "--noproxy", "*", "--silent", "--show-error", "--fail", "--max-time", "12"]
                subprocess.run([*curl, "--retry", "5", "--retry-all-errors", endpoint + "/minio/health/ready"],
                               env=env, check=True, stdout=subprocess.DEVNULL)
                subprocess.run([*curl, "--config", "-", "--aws-sigv4", "aws:amz:us-east-1:s3",
                                "--request", "PUT", endpoint + "/dotmorn-qa"],
                               env=env, input=('user = "' + user + ':' + secret + '"\n').encode(),
                               check=True, stdout=subprocess.DEVNULL)
            yield endpoint
        finally:
            service.terminate()
            try:
                service.wait(timeout=8)
            except subprocess.TimeoutExpired:
                service.kill()
                service.wait(timeout=5)


def check(browser, kind, base):
    # The attachment crosses the S3 multipart boundary. Keep a binary suffix
    # and a high-entropy body to expose accidental text or newline conversions.
    attachment = secrets.token_bytes(8 * 1024 * 1024 + 17)
    note = "资料/笔记 & #1 🍁.md"
    binary = "附件/样本 1.zip"
    first = "# 桌面甲\r\n- [ ] 原任务\r\n"
    second = "# 桌面乙\n- [x] 已完成\n"
    resolved = "# 两端已合并\n"
    username, secret = secrets.token_hex(8), secrets.token_hex(24)
    with serve(base, kind, username, secret) as endpoint:
        config = dict(provider=kind, prefix="回归 QA", auto=False, startup=False,
                      endpoint=endpoint, username=username, bucket="dotmorn-qa", pathStyle=True)
        prefs = dict(config=config, keys=dict(access=username, password=secret))

        def client(step, root, invoke, until):
            def go(action, **kwargs):
                r = invoke("sync", "run", str(root), {"kind": action, **kwargs})
                if r.get("error"):
                    raise RuntimeError(f"{kind} {step} {action} {r['message']}")
                return r

            def plan():
                return go("preview")["plan"]

            def verify(expected):
                assert (root / note).read_bytes() == expected.encode()
                assert (root / binary).read_bytes() == attachment
                assert not plan()["changes"]

            go("configure", **prefs)
            try:
                if step == "send":
                    for name, content in [(note, first.encode()), (binary, attachment)]:
                        (root / name).parent.mkdir()
                        (root / name).write_bytes(content)
                    go("mkdir", **prefs)
                    go("test", **prefs)
                    proposal = plan()
                    assert len(proposal["changes"]) == 2
                    go("apply", id=proposal["id"])
                    verify(first)
                elif step == "conflict":
                    (root / note).parent.mkdir()
                    (root / note).write_bytes(first.encode())
                    proposal = plan()
                    assert any(c["kind"] == "conflict" and c["path"] == note for c in proposal["changes"])
                    comparison = go("compare", id=proposal["id"], path=note)["comparison"]
                    assert comparison["local"] == first and comparison["remote"] == second
                    go("apply", id=proposal["id"], decisions={note: {"choice": "merge", "text": resolved}})
                    verify(resolved)
                else:
                    proposal = plan()
                    assert len(proposal["changes"]) == 2
                    assert go("apply", id=proposal["id"])["changed"]
                    verify(first if step == "receive" else resolved)
                    if step == "receive":
                        (root / note).write_bytes(second.encode())
                        proposal = plan()
                        assert len(proposal["changes"]) == 1
                        go("apply", id=proposal["id"])
                        verify(second)
                    else:
                        supported = go("test", **prefs)["conditionalDelete"]
                        # Only the throwaway fixture is removed. A provider
                        # without DELETE preconditions must preserve its copy.
                        (root / binary).unlink()
                        proposal = plan()
                        assert [c["kind"] for c in proposal["changes"]] == ["removeRemote"]
                        result = go("apply", id=proposal["id"], approveRisk=True, approveDeletes=True)
                        if supported:
                            assert not plan()["changes"]
                        else:
                            assert "已保留 1 个远端文件" in result["message"]
                            assert [c["path"] for c in plan()["changes"]] == [binary]
                        print("PASS", kind, "conditional deletion" if supported else "unsafe deletion skipped", flush=True)
                print("PASS", kind, step, flush=True)
            finally:
                go("forget")

        for step in ["send", "receive", "conflict", "readback"]:
            folder = base / step
            folder.mkdir()
            run(browser, folder, provider=lambda *args: client(step, *args))
    print("PASS", kind, "loopback, signed-in clients, conditional writes, 8 MiB + 17 B, Unicode and conflict", flush=True)


if __name__ == "__main__":
    args = argparse.ArgumentParser()
    args.add_argument("app", type=Path)
    args.add_argument("provider", choices=["webdav", "s3"])
    options = args.parse_args()
    with TemporaryDirectory(prefix="dotmorn-qa-") as temporary:
        check(options.app.resolve(strict=True), options.provider, Path(temporary))
