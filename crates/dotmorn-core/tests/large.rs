//! Opt-in, disposable library benchmark. No existing vault or profile may be supplied.
use anyhow::{ensure, Result};
use dotmorn_core::{Engine, Request};
use dotmorn_index::Jobs;
use serde_json::json;
use std::{
    fs,
    sync::Arc,
    thread,
    time::{Duration, Instant},
};
fn ready(j: &Jobs) -> Result<()> {
    let timer = Instant::now();
    while j.progress().state == "进行中" {
        ensure!(timer.elapsed() < Duration::from_secs(1500), "后台扫描超时");
        thread::sleep(Duration::from_millis(20))
    }
    let p = j.progress();
    ensure!(p.state == "已完成" && p.storage == "SQLite FTS5", "{p:?}");
    Ok(())
}
#[test]
#[ignore = "creates 100k temporary notes; run explicitly with cargo test --release -p dotmorn-core --test large -- --ignored --nocapture"]
fn large_libraries() -> Result<()> {
    let tmp = tempfile::tempdir()?;
    let root = tmp.path().join("十万笔记");
    let blank = tmp.path().join("空库");
    fs::create_dir(&root)?;
    fs::create_dir(&blank)?;
    let mut previous = 0usize;
    for size in [10_000usize, 50_000, 100_000] {
        let folder = |i| root.join(format!("主题{:04}", i));
        let prep = Instant::now();
        thread::scope(|scope| {
            for t in 0..8 {
                scope.spawn(move || {
                    let mut content = String::from("# 例行检查\n\n- [ ] 未完成\n#开发\n\n");
                    content.push_str(&"a".repeat(2000));
                    for d in ((previous / 500 + t)..(size / 500)).step_by(8) {
                        let parent = folder(d);
                        fs::create_dir(&parent).unwrap();
                        for n in 0..500 {
                            let i = d * 500 + n;
                            fs::write(
                                parent.join(format!("{n}.md")),
                                format!("{content}\n唯一编号{i:06} 🚀"),
                            )
                            .unwrap();
                        }
                    }
                });
            }
        });
        println!(
            "fixture notes={size} generation_ms={}",
            prep.elapsed().as_millis()
        );
        previous = size;
        let e = Engine::new(
            &tmp.path().join(format!("profile-{size}")),
            Arc::new(|_, _| {}),
        )?;
        let start = Instant::now();
        let session = e.open(&root)?;
        let ms = start.elapsed().as_millis();
        let j = e.session()?.jobs.clone();
        assert_eq!(session["entries"], json!([]));
        let file = "主题0000/0.md";
        let old = j.v.required(file)?;
        let save = Instant::now();
        let result = e.execute(
            "vault",
            &Request {
                op: "save".into(),
                args: vec![
                    json!(file),
                    json!(format!("{} 编辑{}", old.text, size)),
                    json!(old.revision),
                    json!(j.v.root),
                ],
            },
        )?;
        assert_eq!(result["ok"], true);
        let save_ms = save.elapsed().as_millis();
        ready(&j)?;
        let first = start.elapsed().as_millis();
        let p = j.progress();
        assert_eq!(j.catalog.all().len(), size);
        let mut times = Vec::new();
        for q in [
            "唯一编号000023",
            "例行检查",
            "开发",
            "🚀",
            "中",
            "唯一编号000999",
        ] {
            let s = Instant::now();
            let r = j.query(
                &[json!(q), json!(""), json!("全部"), json!(""), json!(20)],
                true,
            )?;
            times.push((q, s.elapsed().as_millis()));
            if q.starts_with("唯一") {
                assert_eq!(r["total"], 1)
            }
            if matches!(q, "开发" | "例行检查" | "🚀") {
                assert_eq!(r["total"], size)
            }
        }
        let warm = Instant::now();
        j.action("检查")?;
        ready(&j)?;
        let warm_ms = warm.elapsed().as_millis();
        let reused = j.progress().reused;
        ensure!(reused >= size - 1, "缓存未复用 {reused}");
        j.action("重建")?;
        j.action("暂停")?;
        assert_eq!(j.progress().state, "已暂停");
        j.action("取消")?;
        assert_eq!(j.progress().state, "已取消");
        j.action("检查")?;
        let switch = Instant::now();
        e.open(&blank)?;
        let switch_ms = switch.elapsed().as_millis();
        assert_eq!(e.session()?.vault.root, dunce::canonicalize(&blank)?);
        let new = e.session()?;
        ready(&new.jobs)?;
        assert_eq!(new.jobs.catalog.all().len(), 0);
        e.close(&new.id, true)?;
        println!(
            "RESULT {}",
            json!({"files":size,"sizeBytes":2048,"openMs":ms,"saveWhileScanningMs":save_ms,"scanMs":first,"warmMs":warm_ms,"reused":reused,"switchMs":switch_ms,"queryMs":times,"cacheBytes":p.bytes})
        );
    }
    Ok(())
}
