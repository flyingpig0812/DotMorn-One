"""Markdown semantics regression test under the private Linux WebKitGTK display."""
from pathlib import Path
import sys
from tempfile import TemporaryDirectory

from smoke import run


NOTE = "Minutes.md"
SOURCE = "\r\n".join((
    "# Review", "",
    "> 会议主题：测试", "> ", r"> 会议时间：14:29 \- 15:14（GMT\+08）", "> ",
    "> 参会人：@小林@小陈", "> ", "> ", "", "> 请核对", "",
    r"9~10 和 12~13，user@example.org \==literal==", "",
    "| \x60key|alias\x60 | value |", "|---|---|", "| \x60a|b\x60 | order_item_id |", "",
    "> \x60\x60\x60sql", r"> SELECT '%%', '@alex', '\-';", "> \x60\x60\x60", "",
    "%%", "Hidden comment", "%%", "", "After comment",
)).encode()


def prepare(root, profile):
    (root / NOTE).write_bytes(SOURCE)
    (root / "Other.md").write_text("Other note", encoding="utf-8")


def verify(root, invoke, until, execute):
    def click(selector):
        until(lambda: execute("""
            const node=document.querySelector(arguments[0]);
            if (!node || node.disabled) return false;
            node.click();
            return true;
        """, selector))

    def check(container, quote):
        data = until(lambda: execute("""
            const box=document.querySelector(arguments[0]);
            const el=box?.querySelector(arguments[1]);
            if (!el || !box.querySelector('td') || !box.querySelector('.dt-mention')) return false;
            return {
                height:el.offsetHeight,
                rule:getComputedStyle(el).borderLeftWidth,
                names:Array.from(box.querySelectorAll('.dt-mention[data-initial]'),e=>e.textContent),
                cells:Array.from(box.querySelectorAll('td'),e=>e.textContent),
                text:box.innerText
            };
        """, container, quote))
        assert data["names"] == ["小林", "小陈"], data
        assert data["rule"] == "3px" and 40 < data["height"] < 190, data
        assert data["cells"] == ["a|b", "order_item_id"], data
        text = data["text"]
        assert "14:29 - 15:14（GMT+08）" in text and "9~10 和 12~13" in text, text
        assert r"SELECT '%%', '@alex', '\-';" in text and "Hidden comment" not in text, text
        assert (root / NOTE).read_bytes() == SOURCE

    click('[data-item="Minutes.md"]')
    check(".editor-host.live .cm-content", ".dt-live-quote")
    click(".note-actions .segmented button:nth-child(2)")
    until(lambda: execute("return !!document.querySelector('.editor-host:not(.live) .cm-content')"))
    assert not execute("return !!document.querySelector('.editor-host .dt-mention')")
    click(".note-actions .segmented button:nth-child(4)")
    check(".dt-reader", "blockquote")
    click(".note-actions .segmented button:first-child")
    click('[data-item="Other.md"]')
    until(lambda: execute("return document.querySelector('.cm-content')?.innerText.includes('Other note')"))
    click('[data-item="Minutes.md"]')
    check(".editor-host.live .cm-content", ".dt-live-quote")
    assert not execute("return !!document.querySelector('.note-label .dirty-dot')")
    print("PASS WebKitGTK quotes, mentions, tables, code, mode switch and byte-identical CRLF", flush=True)


if __name__ == "__main__":
    with TemporaryDirectory(prefix="dotmorn-semantics-") as tmp:
        run(Path(sys.argv[1]), Path(tmp), scenario=verify, prepare=prepare)
