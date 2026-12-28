use anyhow::Result;
use chrono::{Duration, Local, TimeZone};
use dotmorn_core::Engine;
use serde_json::{json, Value as V};
use std::{fs, sync::Arc};

#[test]
fn deadline_summary_snooze_dismiss_reopen_isolation() -> Result<()> {
    let t = tempfile::tempdir()?;
    let a = t.path().join("a");
    let b = t.path().join("b");
    fs::create_dir(&a)?;
    fs::create_dir(&b)?;
    fs::write(a.join("tasks.md"),"- [ ] late 📅 2025-02-14\n- [ ] today 📅 2025-02-15\n- [x] done 📅 2025-02-15\n- [ ] later 📅 2025-02-16\n")?;
    let engine = Engine::new(&t.path().join("profile"), Arc::new(|_, _| {}))?;
    engine.open(&a)?;
    let s = engine.session()?;
    for _ in 0..200 {
        if s.deadlines("2025-02-15").is_some() {
            break;
        }
        std::thread::sleep(std::time::Duration::from_millis(20));
    }
    let at = Local.with_ymd_and_hms(2025, 2, 15, 9, 0, 0).unwrap();
    let day = json!("2025-02-15");
    let settings = json!({"enabled":true,"systemNotification":true,"time":"09:00"});
    assert!(s
        .reminder("set", &json!({"enabled":true,"time":"25:00"}), at)
        .is_err());
    let first = s.reminder("set", &settings, at - Duration::minutes(5))?;
    assert!(first.state["summary"].is_null() && !first.notify);
    let check = s.reminder("tick", &V::Null, at)?;
    assert_eq!(
        check.state["summary"],
        json!({"date":day,"dueToday":1,"overdue":1})
    );
    assert!(check.notify);
    assert!(!s.reminder("get", &V::Null, at)?.notify);
    assert!(s.reminder("snooze", &day, at)?.state["summary"].is_null());
    assert!(s
        .reminder("tick", &V::Null, at + Duration::minutes(14))?
        .state["summary"]
        .is_null());
    assert!(
        s.reminder("tick", &V::Null, at + Duration::minutes(15))?
            .notify
    );
    s.reminder("dismiss", &day, at + Duration::minutes(16))?;
    assert!(
        !s.reminder("tick", &V::Null, at + Duration::minutes(19))?
            .notify
    );
    engine.open(&b)?;
    assert!(s.reminder("get", &V::Null, at).is_err());
    assert_eq!(
        engine.session()?.reminder("get", &V::Null, at)?.state["settings"]["enabled"],
        false
    );
    engine.open(&a)?;
    let s = engine.session()?;
    for _ in 0..200 {
        if s.deadlines("2025-02-15").is_some() {
            break;
        }
        std::thread::sleep(std::time::Duration::from_millis(20));
    }
    let today = s.reminder("get", &V::Null, at + Duration::hours(1))?;
    assert_eq!(today.state["settings"], settings);
    assert!(today.state["summary"].is_null());
    assert!(s.reminder("tick", &V::Null, at + Duration::days(1))?.notify);
    Ok(())
}
