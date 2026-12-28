use anyhow::Result;
use dotmorn_core::{
    vault::{self, tasks, Vault},
    Engine, Request,
};
use dotmorn_storage::statistics::{fact, Snapshot, Statistics};
use serde_json::{json, Value as V};
use std::{fs, sync::Arc};
fn request() -> V {
    json!({"start":"2000-01-01","end":vault::today(),"day":vault::today(),"today":vault::today(),"skip":0,"project":"","repeat":"","source":""})
}
fn sample() -> Result<(tempfile::TempDir, Engine, Vault, Statistics)> {
    let t = tempfile::tempdir()?;
    let root = t.path().join("统计");
    fs::create_dir(&root)?;
    let e = Engine::new(&t.path().join("data"), Arc::new(|_, _| {}))?;
    e.open(&root)?;
    let s = e.session()?;
    Ok((t, e, s.vault.clone(), s.statistics.clone()))
}
fn snapshot(v: &Vault, file: &str) -> Result<Snapshot> {
    let n = v.required(file)?;
    let tasks = tasks::extract(&n.text)
        .into_iter()
        .map(|t| fact(&json!(t)))
        .collect();
    Ok(Snapshot {
        file: file.into(),
        inbox: vault::is_inbox(file, &n.text),
        tasks,
    })
}
#[test]
fn count_undo_and_reopen_without_invented_dates() -> Result<()> {
    let (_tmp, e, v, stats) = sample()?;
    let file = "进度 🚀.md";
    let n = v.create(
        file,
        "- [x] 过去完成\n- [ ] 写代码 📅 2020-02-01 #项目/技术\n- [ ] 一条\n",
    )?;
    let a = stats.report(&request(), &[snapshot(&v, file)?])?;
    assert_eq!(a["missing"], 1);
    assert_eq!(a["overdue"], 1);
    assert_eq!(a["days"], json!([]));
    let next = v.replace(file, &n.text.replacen("[ ]", "[x]", 1), &n.revision)?;
    let b = stats.report(&request(), &[snapshot(&v, file)?])?;
    assert_eq!(b["warning"], false);
    assert_eq!(b["missing"], 1);
    assert_eq!(b["quality"], json!([0, 0, 1, 0]));
    assert_eq!(b["days"][0]["count"], 1);
    assert_eq!(b["groups"][0]["project"], "技术");
    assert_eq!(b["entries"][0]["path"], file);
    let mut filter = request();
    filter["project"] = json!("@none");
    assert_eq!(
        stats.report(&filter, &[snapshot(&v, file)?])?["days"],
        json!([])
    );
    let saved = v.replace(file, &n.text, &next.revision)?;
    assert_eq!(
        stats.report(&request(), &[snapshot(&v, file)?])?["days"],
        json!([])
    );
    v.replace(file, &next.text, &saved.revision)?;
    e.open(&v.root)?;
    let report = e.execute(
        "knowledge",
        &Request {
            op: "statistics".into(),
            args: vec![json!(v.root), request()],
        },
    )?;
    assert_eq!(report["days"][0]["count"], 1);
    let moved = "新文件.md";
    fs::rename(v.resolve(file)?, v.resolve(moved)?)?;
    stats.moved(file, moved);
    assert_eq!(
        stats.report(&request(), &[snapshot(&v, moved)?])?["entries"][0]["path"],
        moved
    );
    v.trash(moved)?;
    let archived = stats.report(&request(), &[])?;
    assert_eq!(archived["days"][0]["count"], 1);
    assert_eq!(archived["entries"][0]["path"], V::Null);
    Ok(())
}
#[test]
fn recover_pending_only_when_revision_matches_and_deduplicate() -> Result<()> {
    let (_tmp, _e, v, stats) = sample()?;
    let file = "恢复.md";
    let n = v.create(file, "- [ ] 任务\n")?;
    v.replace(file, "- [x] 任务\n", &n.revision)?;
    let dir = v.area("statistics")?;
    let ready = fs::read_dir(&dir)?
        .map(|f| f.unwrap().path())
        .find(|p| p.extension().unwrap() == "ready")
        .unwrap();
    let data = fs::read(&ready)?;
    let pending = ready.with_extension("pending");
    fs::rename(&ready, &pending)?;
    let age = || -> Result<()> {
        fs::File::options()
            .write(true)
            .open(&pending)?
            .set_modified(std::time::SystemTime::now() - std::time::Duration::from_secs(20))?;
        Ok(())
    };
    fs::write(v.resolve(file)?, "外部版本")?;
    age()?;
    let conflict = stats.report(&request(), &[])?;
    assert_eq!(conflict["warning"], true);
    assert_eq!(conflict["days"], json!([]));
    assert!(pending.exists());
    fs::write(v.resolve(file)?, "- [x] 任务\n")?;
    assert_eq!(stats.report(&request(), &[])?["days"][0]["count"], 1);
    assert!(!pending.exists());
    fs::write(&ready, data)?;
    assert_eq!(stats.report(&request(), &[])?["days"][0]["count"], 1);
    Ok(())
}
#[test]
fn imported_dates_duplicates_history_and_isolation() -> Result<()> {
    let (tmp, _e, v, stats) = sample()?;
    let name = "早期导入.md";
    v.create(
        name,
        "- [x] A ✅ 2023-05-19\n- [x] A ✅ 2023-05-19\n- [x] B ✅ 2999-01-01\n",
    )?;
    for _ in 0..3 {
        let report = stats.report(&request(), &[snapshot(&v, name)?])?;
        assert_eq!(report["days"], json!([{"day":"2023-05-19","count":2}]));
        assert_eq!(report["missing"], 1);
    }
    let other = tmp.path().join("库二");
    fs::create_dir(&other)?;
    let mut v2 = Vault::open(&other, &v.profile)?;
    let independent = Statistics::attach(&mut v2);
    assert_eq!(independent.report(&request(), &[])?["days"], json!([]));
    Ok(())
}
