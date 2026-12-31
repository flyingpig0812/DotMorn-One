"""Exercise picture layout and CRLF repair in the real, disposable WebKitGTK workbench."""
from pathlib import Path
import struct
import sys
from tempfile import TemporaryDirectory
import zlib

from smoke import run


NOTE = "Layout.md"
IMAGE = "![楼层](plan.png \"参观路线\")"
SOURCE = ("\r\n\r\n".join([
    "# 导览", "- **展览**", "    - **东区**", "        - 入口", "        - 售票处",
    IMAGE + "<!-- mynode-width=0 align=right -->", "    - **北区**", "        - 书展", "        - 座谈会", IMAGE,
    "    - **出口**", "- **其他**",
]) + "\r\n").encode("utf-8")


def prepare(root, profile):
    def chunk(kind, data):
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))

    header = struct.pack(">2I5B", 900, 360, 8, 2, 0, 0, 0)
    rgb = (b"\0" + b"\x98\xbf\xde" * 900) * 360
    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header) + chunk(b"IDAT", zlib.compress(rgb)) + chunk(b"IEND", b"")
    (root / "plan.png").write_bytes(png)
    (root / NOTE).write_bytes(SOURCE)


def verify(root, invoke, until, execute):
    def click(selector):
        until(lambda: execute("""
            const el = document.querySelector(arguments[0]);
            if (!el || el.disabled) return false;
            el.click();
            return true;
        """, selector))

    def check_layout(selector):
        results = until(lambda: execute("""
            const pairs = Array.from(document.querySelectorAll(arguments[0]));
            if (pairs.length !== 2 || !pairs.every(box =>
                box.querySelector('.dt-picture img')?.naturalWidth === 900)) return false;
            return pairs.map(box => {
                const text = box.querySelector('.dt-md-item,li,p').getBoundingClientRect();
                const photo = box.querySelector('.dt-picture img').getBoundingClientRect();
                const area = box.getBoundingClientRect();
                return { fits: photo.width > 0 && photo.right <= area.right + 1 && photo.left >= area.left - 1,
                    caption: box.querySelector('.dt-picture-caption')?.textContent,
                    width: area.width, delta: Math.abs(photo.top - text.top), scaled: photo.width < 900 };
            });
        """, selector))
        for result in results:
            assert result["fits"] and result["scaled"] and result["caption"] == "参观路线", result
            if result["width"] > 700:
                assert result["delta"] <= 4, result
        print("PASS", selector, results, flush=True)

    click('[data-item="Layout.md"]')
    check_layout(".dt-live-pair")
    click(".note-actions .segmented button:nth-child(4)")
    check_layout(".dt-picture-pair")
    assert not execute("return !!document.querySelector('.preview pre')")
    click(".note-actions .segmented button:first-child")
    check_layout(".dt-live-pair")
    assert (root / NOTE).read_bytes() == SOURCE
    click(".note-more")
    click("[data-layout-repair]")
    until(lambda: execute("return document.querySelectorAll('.dt-layout-diff ins').length === 2"))
    click(".dt-layout-review button.primary")
    click(".note-save")
    expected = SOURCE.replace(IMAGE.encode(), b"      " + IMAGE.encode())
    until(lambda: (root / NOTE).read_bytes() == expected)
    until(lambda: execute("return !document.querySelector('.note-label .dirty-dot')"))
    click('[data-style="undo"]')
    click(".note-save")
    until(lambda: (root / NOTE).read_bytes() == SOURCE)
    print("PASS WebKitGTK layout, opt-in repair and undo with CRLF preserved", flush=True)


if __name__ == "__main__":
    with TemporaryDirectory(prefix="dotmorn-layout-") as tmp:
        run(Path(sys.argv[1]), Path(tmp), scenario=verify, prepare=prepare)
