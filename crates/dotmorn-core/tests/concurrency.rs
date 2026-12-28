//! Launch independent application cores to exercise actual OS locks, not just
//! the per-session mutex. Everyone reads one known revision before the race.
use anyhow::{ensure, Context, Result};
use dotmorn_core::{
    vault::{self, Vault},
    Engine, Request,
};
use serde_json::json;
use std::{
    fs,
    path::Path,
    process::Command,
    sync::Arc,
    time::{Duration, Instant},
};
fn until(test: impl Fn() -> bool) -> Result<()> {
    let start = Instant::now();
    while !test() {
        ensure!(
            start.elapsed() < Duration::from_secs(15),
            "timed out waiting for workers"
        );
        std::thread::sleep(Duration::from_millis(30));
    }
    Ok(())
}
#[test]
fn writer() -> Result<()> {
    let Ok(path) = std::env::var("DOTMORN_RACE_CASE") else {
        return Ok(());
    };
    let index: usize = std::env::var("DOTMORN_WRITER")?.parse()?;
    let dir = Path::new(&path);
    ensure!(
        dir.file_name()
            .and_then(|f| f.to_str())
            .is_some_and(|f| f.starts_with("dotmorn-race-")),
        "invalid temporary directory"
    );
    let root = dir.join("笔记库");
    let engine = Engine::new(&dir.join("profile"), Arc::new(|_, _| {}))?;
    engine.open(&root).context("open concurrent workspace")?;
    let note = engine.session()?.vault.required("shared.md")?;
    fs::write(dir.join(format!("ready-{index}")), b"")?;
    until(|| dir.join("start").is_file())?;
    let text = format!("进程 {index} 🚀\n- [x] 同时保存");
    let response = engine.execute(
        "vault",
        &Request {
            op: "save".into(),
            args: vec![
                json!("shared.md"),
                json!(text),
                json!(note.revision),
                json!(root),
            ],
        },
    )?;
    vault::atomic_json(&dir.join(format!("result-{index}.json")), &response)?;
    engine.close(&engine.session()?.id, false)?;
    Ok(())
}
#[test]
fn exactly_one_process_commits_the_same_revision() -> Result<()> {
    let t = tempfile::Builder::new().prefix("dotmorn-race-").tempdir()?;
    let dir = dunce::canonicalize(t.path())?;
    let root = dir.join("笔记库");
    let profile = dir.join("profile");
    fs::create_dir(&root)?;
    fs::create_dir(&profile)?;
    fs::write(root.join("shared.md"), "原始笔记\n- [ ] 同时保存")?;
    let mut children = vec![];
    let n = 6;
    for k in 0..n {
        children.push(
            Command::new(std::env::current_exe()?)
                .args(["--exact", "writer", "--quiet"])
                .env("DOTMORN_RACE_CASE", &dir)
                .env("DOTMORN_WRITER", k.to_string())
                .spawn()?,
        );
    }
    until(|| (0..n).all(|i| dir.join(format!("ready-{i}")).exists()))?;
    fs::write(dir.join("start"), b"")?;
    for mut c in children {
        assert!(c.wait()?.success());
    }
    let final_note = Vault::open(&root, &profile)?.required("shared.md")?;
    let mut wins = 0;
    for i in 0..n {
        let r = vault::strict_json(&dir.join(format!("result-{i}.json")))?;
        if r["ok"] == true {
            wins += 1;
            assert_eq!(r["note"]["text"], final_note.text)
        } else {
            assert_eq!(r["current"]["revision"], final_note.revision);
            assert_eq!(r["current"]["text"], final_note.text)
        }
    }
    assert_eq!(wins, 1);
    assert!(final_note.text.ends_with("[x] 同时保存"));
    Ok(())
}
