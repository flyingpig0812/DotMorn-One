"""Middle step of a Windows -> Linux -> Windows test on a shared fixture directory."""
import base64
import json
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
from smoke import run

START = "# Windows\r\n- [ ] 桌面首端写入 🚀\r\n"
REPLY = "# Linux\n- [x] 另一端回复 ✅ 2026-12-01\n"


def main(binary, folder):
    marker = folder / "dotmorn-exchange-v1"
    assert not marker.is_symlink() and marker.read_text() == "dotmorn-desktop-interop-v1"
    library = folder / "双端 交换 🍁"
    assert library.resolve(strict=True).parent == folder and not library.is_symlink()
    fixtures = json.loads((Path(__file__).resolve().parents[2] / "tests/fixtures/portable.json").read_text())
    for name, data in fixtures.items():
        assert (library / name).read_bytes() == (data.encode() if isinstance(data, str)
                                                 else base64.b64decode(data["base64"]))
    assert (library / "包含 空格.md").read_bytes() == START.encode()
    assert not (library / "回复.md").exists()

    def prepare(root, profile):
        (profile / "workspace.json").write_text(json.dumps({"root": str(library)}))

    def check(root, invoke, until, execute):
        until(lambda: invoke("work", "query", "桌面首端写入", "", "正文", "", 40)["total"] == 1)
        assert invoke("vault", "read", "包含 空格.md")["text"] == START
        assert len(list((root.parent / "profile/index-rust").rglob("*.sqlite"))) == 1
        assert invoke("vault", "create", "回复", REPLY)["path"] == "回复.md"
        assert (library / "回复.md").read_bytes() == REPLY.encode()
        until(lambda: any("另一端回复" in t["text"] for t in invoke("knowledge", "tasks", str(library))))
        subprocess.run(["git", "-C", str(library), "-c", "core.autocrlf=false", "-c", "core.fsmonitor=false",
                        "diff", "--no-ext-diff", "--exit-code", "--quiet", "--"], check=True)
        print("PASS Linux read shared Windows vault, rebuilt index, wrote task, no tracked changes")

    with TemporaryDirectory(prefix="dotmorn-interop-") as temp:
        run(binary, Path(temp), scenario=check, prepare=prepare)


if __name__ == "__main__":
    main(Path(sys.argv[1]), Path(sys.argv[2]).resolve(strict=True))
