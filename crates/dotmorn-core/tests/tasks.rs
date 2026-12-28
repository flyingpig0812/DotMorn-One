use anyhow::Result;
use dotmorn_core::{
    vault::{
        self,
        tasks::{date, extract},
        INBOX, MARKER,
    },
    Engine, Request,
};
use serde_json::{json, Value as V};
use std::{fs, sync::Arc};
fn setup() -> Result<(tempfile::TempDir, Engine)> {
    let t = tempfile::tempdir()?;
    let r = t.path().join("vault");
    fs::create_dir(&r)?;
    let e = Engine::new(&t.path().join("profile"), Arc::new(|_, _| {}))?;
    e.open(&r)?;
    Ok((t, e))
}
fn call(e: &Engine, op: &str, args: V) -> Result<V> {
    e.execute(
        if op == "batchTasks" {
            "work"
        } else {
            "knowledge"
        },
        &Request {
            op: op.into(),
            args: serde_json::from_value(args)?,
        },
    )
}
fn draft(text: &str) -> V {
    json!({"text":text,"priority":"high","project":"开发","dueDate":"2024-01-31"})
}
#[test]
fn raw_coordinates_round_trip() -> Result<()> {
    let (_t, e) = setup()?;
    let s = e.session()?;
    let v = &s.vault;
    let src =
        "\u{feff}标题 🚀\r\n\r\n> 1. [ ] **测试文字** 📅 2025-02-28\r\n\r\n- [ ] 第二条 🧪\r\n";
    let n = v.create("原文.md", src)?;
    let all = extract(src);
    assert_eq!(all.len(), 2);
    for task in &all {
        assert_eq!(src[..task.byte].encode_utf16().count(), task.offset);
    }
    let mut a = json!({"path":"原文.md","root":v.root,"revision":n.revision,"offset":all[0].offset,"completed":true});
    assert!(call(&e, "edit-task", json!([a])).is_err());
    assert_eq!(call(&e, "set-task", json!([a]))?, true);
    assert_eq!(v.required("原文.md")?.text, src.replacen("[ ]", "[x]", 1));
    a["completed"] = json!(false);
    assert_eq!(call(&e, "set-task", json!([a]))?, false);
    assert!(v.required("原文.md")?.text.contains("[x]"));
    Ok(())
}
#[test]
fn repeat_generation_happens_once_and_is_calendar_based() -> Result<()> {
    let (_t, e) = setup()?;
    let s = e.session()?;
    let v = &s.vault;
    let mut d = draft("月末");
    d["repeat"] = json!("monthly");
    call(&e, "create-inbox-task", json!([v.root, d]))?;
    let when = date("2024-01-31").unwrap();
    for completed in [true, false, true] {
        let n = v.required(INBOX)?;
        let tasks = extract(&n.text);
        let a = json!({"path":INBOX,"revision":n.revision,"offset":tasks[0].offset,"completed":completed});
        v.modify_task("set-task", &a, when)?;
    }
    let doc = v.required(INBOX)?;
    let tasks = extract(&doc.text);
    assert_eq!(tasks.len(), 2);
    assert!(tasks[0].recurrence.as_ref().unwrap().generated);
    assert_eq!(tasks[1].due_date.as_deref(), Some("2024-02-29"));
    assert_eq!(
        tasks[1]
            .recurrence
            .as_ref()
            .unwrap()
            .next(date("2024-02-29").unwrap(), when)?,
        "2024-03-31"
    );
    Ok(())
}
#[test]
fn create_reorder_delete_and_selective_clean() -> Result<()> {
    let (_t, e) = setup()?;
    let s = e.session()?;
    let v = &s.vault;
    let tasks = || -> Result<Vec<V>> { Ok(s.task_list()) };
    for name in ["父", "其他"] {
        call(&e, "create-inbox-task", json!([v.root, draft(name)]))?;
    }
    let mut child = draft("子");
    child["parentTask"] = tasks()?[0].clone();
    call(&e, "create-inbox-task", json!([v.root, child]))?;
    let mut a = tasks()?[0].clone();
    a["root"] = json!(v.root);
    a["direction"] = json!("down");
    assert_eq!(call(&e, "move-inbox-task", json!([a]))?, true);
    let list = tasks()?;
    assert_eq!(list.len(), 3);
    assert_eq!(list[0]["text"], "其他");
    assert_eq!(list[2]["parent"], list[1]["offset"]);
    for index in [0, 1] {
        let mut a = tasks()?[index].clone();
        a["root"] = json!(v.root);
        a["completed"] = json!(true);
        assert_eq!(call(&e, "set-task", json!([a]))?, true);
    }
    let r = call(
        &e,
        "clear-inbox-completed",
        json!([v.root, tasks()?[0]["revision"], INBOX]),
    )?;
    assert_eq!(r["removed"], 1);
    assert_eq!(tasks()?.len(), 2);
    let mut a = tasks()?[0].clone();
    a["root"] = json!(v.root);
    call(&e, "delete-inbox-task", json!([a]))?;
    assert!(tasks()?.is_empty());
    Ok(())
}
#[test]
fn import_validates_every_row_and_honors_legacy_inbox() -> Result<()> {
    let (_t, e) = setup()?;
    let s = e.session()?;
    let v = &s.vault;
    let file = vault::INBOXES[2];
    v.mkdirs(vault::parent(file))?;
    let old = v.create(file, &format!("{MARKER}\r\n# 收件箱\r\n"))?;
    let error = call(
        &e,
        "import-inbox-tasks",
        json!([v.root, [draft(""), draft("OK"), draft("含\n换行")]]),
    )
    .unwrap_err();
    assert!(error.to_string().contains("1、3"));
    assert_eq!(v.required(file)?.revision, old.revision);
    let mut d = draft("已完成");
    d["completed"] = json!(true);
    d["completedDate"] = json!("2024-02-02");
    let result = call(&e, "import-inbox-tasks", json!([v.root, [d, d]]))?;
    assert_eq!(result["added"], 1);
    assert_eq!(result["skipped"], 1);
    assert!(v.required(file)?.text.ends_with("✅ 2024-02-02\r\n"));
    assert!(v.read(INBOX)?.is_none());
    v.mkdirs(vault::parent(INBOX))?;
    v.create(INBOX, MARKER)?;
    assert!(call(&e, "create-inbox-task", json!([v.root, draft("请选择")])).is_err());
    e.choose_inbox(v.root_str(), file)?;
    call(&e, "create-inbox-task", json!([v.root, draft("写入旧版")]))?;
    assert!(v.required(file)?.text.contains("写入旧版"));
    Ok(())
}
#[test]
fn atomic_batch_preview_and_validation() -> Result<()> {
    let (_t, e) = setup()?;
    let s = e.session()?;
    let v = &s.vault;
    let f = "开发.md";
    let n = v.create(f, "- [ ] 中文🚀 #项目/开发 📅 2025-10-01\n- [ ] 任务 🌲\n")?;
    let list = extract(&n.text)
        .iter()
        .map(|t| json!({"path":f,"revision":n.revision,"offset":t.offset}))
        .collect::<Vec<_>>();
    let op = json!({"field":"priority","value":"low"});
    let r = call(&e, "batchTasks", json!([v.root, list, op]))?;
    assert_eq!(v.required(f)?.text, n.text);
    assert!(call(&e, "batchTasks", json!([v.root, list, op, "stale"])).is_err());
    let result = call(&e, "batchTasks", json!([v.root, list, op, r["token"]]))?;
    assert_eq!(result["done"], json!([f]));
    assert_eq!(v.required(f)?.text.matches("🔽").count(), 2);
    assert!(call(&e, "batchTasks", json!([v.root, list, op, r["token"]])).is_err());
    Ok(())
}
