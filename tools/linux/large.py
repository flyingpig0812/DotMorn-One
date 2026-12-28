"""Opt-in GTK stress test. Only creates synthetic documents under a fresh temporary directory."""
from pathlib import Path
from tempfile import TemporaryDirectory
from time import monotonic
import argparse
import json

from smoke import run

NOTE = "000-交互.md"
BODY = "# 交互\n\n持续编辑"


def probe(binary, count):
    results = {"count": count, "bytesPerSample": 2048}
    start = 0

    def elapsed():
        return round(1000 * (monotonic() - start))

    def seed(root, profile):
        nonlocal start
        (root / NOTE).write_text(BODY)
        for i in range(count - 1):
            folder = root / f"技术{i//500:03}"
            if i % 500 == 0:
                folder.mkdir()
            header = f"# 技术样本\n\n唯一编号{i:06} #工程\n- [ ] 记录 {i:06}\n"
            (folder / f"{i:06}.md").write_bytes(header.encode().ljust(2048, b"x"))
        start = monotonic()

    def scenario(root, invoke, until, execute):
        def job():
            return invoke("library", "jobs", "", 9007199254740991)["job"]

        def click(selector, name=""):
            until(lambda: execute("""const b=Array.from(document.querySelectorAll(arguments[0]))
                .find(x=>x.getClientRects().length && !x.disabled && (!arguments[1] || x.innerText.trim()===arguments[1]));
                if(!b)return false; b.click();return true""", selector, name), 50)

        results["visibleMs"] = elapsed()
        execute("""
            const expected=arguments[0], perf=window.qa={maxGap:0,over250ms:0,mounted:0,events:0,samples:0};
            let last=performance.now();
            perf.timer=setInterval(()=>{
               const now=performance.now(),gap=Math.round(now-last);
               last=now;
               if(!document.hidden){
                 perf.samples++;
                 perf.maxGap=Math.max(perf.maxGap,gap);
                 if(gap>250)perf.over250ms++;
               }
               perf.mounted=Math.max(perf.mounted,document.querySelectorAll('.file-window .file-row').length);
            },50);
            window.addEventListener('library-progress',({detail:j})=>{
              perf.events++;
              if(j?.total===expected && ['已完成','部分完成','失败'].includes(j.state))
                perf.full ??= {state:j.state,done:j.done,storage:j.storage,failures:j.failures};
            });""", count)
        until(lambda: execute("return !!document.querySelector('[data-item=\"000-交互.md\"]')"), 100)
        results["fileVisibleMs"] = elapsed()
        assert job()["state"] == "进行中"
        click(".job-trigger")
        actions = '[aria-label="后台任务"] button'
        click(actions, "暂停")
        until(lambda: job()["state"] == "已暂停")
        click(actions, "继续")
        until(lambda: job()["state"] == "进行中")
        click('[aria-label="收起后台任务"]')
        click('[data-item="000-交互.md"]')
        until(lambda: execute("return !!document.querySelector('.primary-group .cm-content')"))
        assert job()["state"] == "进行中"
        before = elapsed()
        execute("""const doc=document.querySelector('.primary-group .cm-content'); doc.focus();
            const range=document.createRange();range.selectNodeContents(doc);range.collapse(false);
            getSelection().removeAllRanges();getSelection().addRange(range);
            return document.execCommand('insertText',false,'后台保存成功')""")
        until(lambda: "后台保存成功" in (root / NOTE).read_text(), 35)
        results["editAndAutosaveMs"] = elapsed() - before
        assert job()["state"] == "进行中"
        print("PASS interactive while indexing", results, flush=True)
        until(lambda: execute("return !!window.qa.full"), 900)
        summary = execute("return window.qa.full")
        assert summary == {"state":"已完成","done":count,"storage":"SQLite FTS5","failures":0}, summary
        results["doneMs"] = elapsed()
        until(lambda: job()["state"] == "已完成", 180)
        results["settledMs"] = elapsed()
        results["queries"] = []
        for query, expected in [("技术样本",count-1), ("唯一编号000314",1), ("后台保存成功",1)]:
            at = elapsed()
            rows = invoke("work", "query", query, "", "正文", "", 40)
            results["queries"].append([query,elapsed()-at,rows["total"]])
            assert rows["total"] == expected
        stats = execute("clearInterval(window.qa.timer);return window.qa")
        assert stats["samples"] > 1 and 0 < stats["mounted"] < 180 and stats["events"] > 1, stats
        results["responsiveness"] = stats
        print("MEASURED", json.dumps(results, ensure_ascii=False), flush=True)

    with TemporaryDirectory(prefix="dotmorn-gtk-qa-") as folder:
        run(binary, Path(folder), prepare=seed, scenario=scenario, measure=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("binary", type=Path)
    parser.add_argument("count", type=int, choices=[10000, 50000, 100000])
    args = parser.parse_args()
    probe(args.binary, args.count)
