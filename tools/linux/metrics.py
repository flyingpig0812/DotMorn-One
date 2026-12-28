"""Collect WebKitGTK WebDriver timings and /proc process-tree samples.
Launch one disposable profile per measurement. No production paths are accessed.
"""
import argparse
import json
import os
from pathlib import Path
import statistics
from tempfile import TemporaryDirectory
import time

from smoke import run


def prepare(root, profile):
    (root / "基准笔记.md").write_text("# 中文\n\n- [ ] 今天")
    for i in range(1000):
        group = root / f"样本{i // 100}"
        group.mkdir(exist_ok=True)
        name = f"{i:06d}"
        (group / (name + ".md")).write_text(
            f"# 笔记 {name}\n\n正文 CommonMarker unique{name} #学习\n- [ ] 任务 {name}\n" + "a" * 1960)


def observe(processes):
    members = processes()
    assert members
    private = pss = ticks = 0
    for pid, started in members.items():
        proc = Path("/proc") / pid
        fields = (proc / "stat").read_text().rsplit(")", 1)[1].split()
        assert fields[19] == started
        ticks += int(fields[11]) + int(fields[12])  # utime and stime, not children
        kb = {row.split(":")[0]: int(row.split()[1]) for row in (proc / "smaps_rollup").read_text().splitlines()[1:]}
        private += kb["Private_Clean"] + kb["Private_Dirty"] + kb.get("Private_Hugetlb", 0)
        pss += kb["Pss"]
    return {"processes": len(members), "privateMiB": round(private/1024, 2),
            "pssMiB": round(pss/1024, 2)}, members, ticks


def measure(binary, periods, reuse):
    result = {"engine": "WebKitGTK", "cache": "reuse" if reuse else "new"}
    queried = None

    def scenario(root, invoke, until, execute):
        nonlocal queried
        until(lambda: execute("""return !!document.querySelector('[data-item="基准笔记.md"]')"""))

        def complete():
            status = invoke("knowledge", "state")
            return (status and not status["indexing"] and status["activeTaskCount"] == 1001 and
                    invoke("work", "query", "CommonMarker", "", "全部", "", 1)["total"] == 1000)
        until(complete, 90)
        data = execute("""
            const done = arguments[0];
            (async()=>{
                const hits=[],times=[];
                for(const q of ['unique000000','CommonMarker','000000','正文','unique-not-present','unique000000','CommonMarker']){
                    const before=performance.now();
                    const r=await window.__TAURI_INTERNALS__.invoke('work_command',
                        {request:{op:'query',args:[q,'','全部','',40]}});
                    hits.push(r.total);
                    times.push(Math.round((performance.now()-before)*10)/10);
                }
                done({hits,times});
            })().catch(()=>done(null))
        """, async_js=True)
        assert data["hits"] == [1, 1000, 1, 1000, 0, 1, 1000]
        result["queryMs"] = data["times"]
        result["medianQueryMs"] = statistics.median(data["times"])
        queried = time.monotonic()

    def samples(start, ready, processes):
        result["readyMs"] = round((ready - start)*1000)
        result["searchCompleteMs"] = round((queried - start)*1000)
        result["samples"] = []
        last = None
        for sec in periods:
            time.sleep(max(0, sec - (time.monotonic() - start)))
            row, group, ticks = observe(processes)
            now = time.monotonic()
            row["elapsed"] = round(now-start, 2)
            if last:
                prev_time, prev_group, prev_ticks = last
                if group == prev_group:
                    row["cpuOneCorePct"] = round(100*(ticks-prev_ticks)/os.sysconf("SC_CLK_TCK")/(now-prev_time), 3)
            last = now, group, ticks
            result["samples"].append(row)
        print("MEASURED", json.dumps(result), flush=True)

    with TemporaryDirectory(prefix="dotmorn-gtk-measure-") as folder:
        if reuse:
            run(binary, Path(folder), prepare=prepare, scenario=scenario)
        run(binary, Path(folder), prepare=None if reuse else prepare, scenario=scenario,
            measure=samples, reopen=reuse)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("binary", type=Path)
    parser.add_argument("--quick", action="store_true")
    parser.add_argument("--reuse", action="store_true")
    args = parser.parse_args()
    measure(args.binary, (5, 10) if args.quick else (8, 30, 60), args.reuse)
