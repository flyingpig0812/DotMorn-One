"""Desktop parity in a real WebKitGTK process, with no user library or display."""
from datetime import date
from pathlib import Path
from tempfile import TemporaryDirectory
import sys

from smoke import run


def prepare(root, profile):
    today = date.today().isoformat()
    note = ("# 跨平台 🍃\r\n[[关联]]\r\n"
            f"- [ ] active #项目/开发 📅 {today}\r\n"
            f"- [x] legacy\r\n- [x] migrated ✅ {today}\r\n")
    (root / "工作 清单.md").write_bytes(note.encode())
    (root / "关联.md").write_text("# 待办\n\n正文 unchanged\n", encoding="utf-8")
    (root / "脚本.md").write_text("# SQL\n\n~~~mysql\nSELECT 42;\n~~~\n", encoding="utf-8")
    (root / "Case.md").write_text("UpperAlpha", encoding="utf-8")
    (root / "case.md").write_text("LowerAlpha", encoding="utf-8")
    outside = root.parent / "unrelated"
    outside.mkdir()
    (outside / "other.md").write_text("outside_private", encoding="utf-8")
    (root / "导出.md").symlink_to(outside / "other.md")
    (root / "库外").symlink_to(outside, target_is_directory=True)
    locked = root / "不可读.md"
    locked.write_bytes(b"unreadable_private")
    locked.chmod(0)


def verify_paths(root, invoke):
    assert invoke("vault", "read", "Case.md")["text"] == "UpperAlpha"
    assert invoke("vault", "read", "case.md")["text"] == "LowerAlpha"
    assert invoke("vault", "read", "CASE.md") is None
    for path in ("导出.md", "库外/other.md", "不可读.md"):
        try:
            invoke("vault", "read", path)
        except AssertionError as error:
            result = error.args[0]
            assert isinstance(result, dict) and result.get("error"), result
            if path != "不可读.md":
                assert "链接" in str(result), result
            else:
                assert any(t in str(result) for t in ("os error 13", "权限", "Permission denied")), result
        else:
            raise AssertionError(f"Read should have failed: {path}")
    for key in ("outside_private", "unreadable_private"):
        assert invoke("work", "query", key, "", "全部", "", 10)["total"] == 0
    assert (root.parent / "unrelated" / "other.md").read_bytes() == b"outside_private"
    locked = root / "不可读.md"
    locked.chmod(0o600)
    assert invoke("vault", "read", locked.name)["text"] == "unreadable_private"
    print("PASS Linux case-sensitive names, symlink boundaries and permission recovery")


def verify(root, invoke, until, execute):
    assert "lowMemory" not in invoke("tray", "get")
    tasks = lambda: invoke("knowledge", "tasks", str(root))
    until(lambda: len(tasks()) == 3)
    verify_paths(root, invoke)
    original = (root / "工作 清单.md").read_bytes()
    assert invoke("knowledge", "graph")["links"] == [{"from": "工作 清单.md", "to": "关联.md"}]
    assert invoke("knowledge", "backlinks", "关联.md")[0]["line"] == 2
    assert invoke("work", "query", "unchanged", "", "全部", "", 10)["total"] == 1

    def click(selector):
        until(lambda: execute("""const b=document.querySelector(arguments[0]);
            if(!b || b.disabled || !b.getClientRects().length) return false;
            b.click(); return true""", selector))

    def toggle(done):
        task = next(item for item in tasks() if item["text"] == "active")
        assert task["completed"] != done
        assert invoke("knowledge", "set-task", dict(task, root=str(root), completed=done))
        until(lambda: any(t["text"] == "active" and t["completed"] == done for t in tasks()))
        recorded = (root / "工作 清单.md").read_bytes()
        assert (b"[x] active" in recorded) == done
        assert recorded.count(b"\r\n") == recorded.count(b"\n") == original.count(b"\n")
        assert (root / "关联.md").read_bytes() == "# 待办\n\n正文 unchanged\n".encode()

    toggle(True)
    click('.tool-rail [aria-label^="任务清单"]')
    click('.task-tools [title="统计"]')
    kpi = lambda: execute("return Array.from(document.querySelectorAll('.st-kpi strong'),x=>x.textContent)")
    until(lambda: kpi() == ["1", "1", "2"])
    execute("""const select=document.querySelector('.st-filters select');
        select.value="开发";select.dispatchEvent(new Event('change',{bubbles:true}))""")
    until(lambda: kpi()[2:] == ["1"])
    backgrounds = set()
    for label, theme in [("深色", "dark"), ("浅色", "light"), ("浅紫", "lavender")]:
        click(".theme-trigger")
        until(lambda: execute("""const b=[...document.querySelectorAll('.theme-menu button')]
            .find(el=>el.textContent.trim()===arguments[0]);
            if(!b||!b.getClientRects().length)return false;b.click();return true""", label))
        until(lambda: execute("return document.documentElement.dataset.theme") == theme)
        until(lambda: invoke("appearance", "get") == theme)
        info = execute("""const p=document.querySelector('.st-page');
            return [p.clientWidth,p.scrollWidth,getComputedStyle(p.querySelector('.st-card')).backgroundColor,
                    document.querySelector('.st-filters select').value]""")
        assert info[1] <= info[0]+1 and info[3] == "开发", info
        backgrounds.add(info[2])
    assert len(backgrounds) >= 2
    toggle(False)
    until(lambda: kpi()[2:] == ["0"])
    assert (root / "工作 清单.md").read_bytes() == original
    click('.tool-rail [aria-label="笔记"]')
    click('[data-item="脚本.md"]')
    until(lambda: execute("return document.querySelector('.cm-content')?.textContent.includes('SELECT 42')"))
    click('[title="阅读"]')
    until(lambda: execute("return [...document.querySelectorAll('pre code')].some(n=>n.textContent.includes('SELECT 42'))"))
    print("PASS GTK note graph, search, Markdown code, CRLF, completion and undo, statistics, project filter and themes")


if __name__ == "__main__":
    with TemporaryDirectory(prefix="dotmorn-workbench-") as folder:
        run(Path(sys.argv[1]), Path(folder), scenario=verify, prepare=prepare, measure=True)
