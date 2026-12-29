use anyhow::{ensure, Result};
use dotmorn_core::{
    vault::{self, Vault},
    Engine, Request,
};
use dotmorn_index::{cache, Jobs, Preferences};
use serde_json::{json, Value as V};
use std::{
    fs,
    path::Path,
    sync::Arc,
    thread,
    time::{Duration, Instant},
};
fn engine(p: &Path) -> Result<Engine> {
    Engine::new(&p.join("profile"), Arc::new(|_, _| {}))
}
fn wait_for(mut f: impl FnMut() -> bool, seconds: u64) -> Result<()> {
    let start = Instant::now();
    while !f() {
        ensure!(
            start.elapsed().as_secs() < seconds,
            "wait timed out after {} s",
            seconds
        );
        thread::sleep(Duration::from_millis(15));
    }
    Ok(())
}
fn done(j: &Jobs) -> Result<()> {
    wait_for(
        || matches!(j.progress().state.as_str(), "已完成" | "部分完成" | "失败"),
        60,
    )?;
    ensure!(j.progress().state != "失败", "{:?}", j.progress());
    Ok(())
}
fn query(j: &Jobs, q: &str) -> Result<V> {
    j.query(
        &[json!(q), json!(""), json!("全部"), json!(""), json!(12)],
        true,
    )
}
#[test]
fn directory_sort_orders_by_path_before_limiting_results() -> Result<()> {
    let t = tempfile::tempdir()?;
    let r = root(t.path())?;
    let e = engine(t.path())?;
    fs::create_dir_all(r.join("A/二级"))?;
    fs::create_dir(r.join("Z"))?;
    fs::write(r.join("A/二级/报告.md"), "正文仅有唯一关键词")?;
    fs::write(r.join("Z/唯一关键词.md"), "标题优先")?;
    e.open(&r)?;
    let jobs = e.session()?.jobs.clone();
    done(&jobs)?;
    let first = |dir: &str, sort: &str| -> Result<V> {
        let result = jobs.query(
            &[
                json!("唯一关键词"),
                json!(""),
                json!("全部"),
                json!(dir),
                json!(1),
                json!(sort),
            ],
            true,
        )?;
        Ok(result["items"][0]["path"].clone())
    };
    assert_eq!(first("", "相关性")?, "Z/唯一关键词.md");
    for sort in ["目录", "路径", "名称"] {
        assert_eq!(first("", sort)?, "A/二级/报告.md");
    }
    for dir in ["A/二级", " a/二级/ ", "Ａ\\二级", "a\\二级\\"] {
        assert_eq!(first(dir, "目录")?, "A/二级/报告.md");
    }
    Ok(())
}

fn root(tmp: &Path) -> Result<std::path::PathBuf> {
    let root = tmp.join("测试 🚀");
    fs::create_dir(&root)?;
    Ok(root)
}
#[test]
fn bounded_pages_match_complete_order_and_support_cancel() -> Result<()> {
    let t = tempfile::tempdir()?;
    let r = root(t.path())?;
    let e = engine(t.path())?;
    for dir in ["A", "B"] {
        fs::create_dir(r.join(dir))?;
        for i in (0..100).rev() {
            let title = if i % 4 == 0 { "关键样本" } else { "文档" };
            let tag = if i % 2 == 0 { "#even" } else { "#odd" };
            fs::write(
                r.join(format!("{dir}/{title}{i:03}.md")),
                format!("开头\n关键样本 {tag}\n"),
            )?;
        }
    }
    e.open(&r)?;
    let j = e.session()?.jobs.clone();
    done(&j)?;
    assert_eq!(j.progress().storage, "SQLite FTS5");
    for (mode, tag, dir, expected) in [
        ("正文", "", "", 200),
        ("全部", "even", "A", 50),
        ("标题", "", "", 50),
        ("路径", "", "B", 25),
    ] {
        for sort in ["", "路径", "修改时间"] {
            let find = |limit| {
                j.query(
                    &[
                        json!("关键样本"),
                        json!(tag),
                        json!(mode),
                        json!(dir),
                        json!(limit),
                        json!(sort),
                    ],
                    true,
                )
            };
            let all = find(300)?;
            assert_eq!(all["total"], expected);
            assert!(all.get("timing").is_none());
            for limit in [1, 3, 16, 40] {
                let page = find(limit)?;
                assert_eq!(page["total"], expected);
                let rows = page["items"].as_array().unwrap();
                assert_eq!(
                    rows,
                    &all["items"].as_array().unwrap()[..limit.min(expected)]
                );
                if mode == "正文" {
                    assert!(rows.iter().all(|v| v["line"] == 2));
                }
            }
        }
    }
    let attempts = std::cell::Cell::new(0);
    assert!(cache::Cache::matches(&j.v, "关键样本", || {
        attempts.set(attempts.get() + 1);
        attempts.get() > 4
    })
    .is_err());
    assert_eq!(attempts.get(), 5);
    assert_eq!(query(&j, "关键样本")?["total"], 200);
    j.stop();
    Ok(())
}

#[test]
fn persistent_warm_short_queries_fallback_and_paging() -> Result<()> {
    let t = tempfile::tempdir()?;
    let r = root(t.path())?;
    let e = engine(t.path())?;
    fs::write(r.join("任务.md"), "第1行\n中文检索 #知识/开发 🎉\n[[二]]\n")?;
    fs::write(r.join("二.md"), "中文开发 ＡＢＣＤ")?;
    fs::create_dir(r.join("Templates"))?;
    fs::write(r.join("Templates/sample.md"), "不计入检索")?;
    fs::create_dir(r.join("node_modules"))?;
    fs::write(r.join("node_modules/隐藏.md"), "不计入检索")?;
    e.open(&r)?;
    let j = e.session()?.jobs.clone();
    done(&j)?;
    assert_eq!(j.progress().total, 2);
    assert_eq!(j.progress().storage, "SQLite FTS5", "{:?}", j.progress());
    assert_eq!(j.progress().failures, 0);
    assert!(j.progress().bytes > 0);
    let snap = j.snapshot(0, true);
    assert_eq!(snap["reset"], true);
    assert!(snap["branches"].is_array());
    assert!(j.snapshot(j.progress().version, true)["branches"].is_null());
    assert_eq!(j.tree().len(), 3);
    let test = || -> Result<_> {
        let rows = [
            "中",
            "中文",
            "中文检索",
            "abcd",
            "🎉",
            "不计入检索",
            "开发",
            "任务",
            "' OR 1=1",
            "\"",
        ]
        .map(|q| query(&j, q).unwrap());
        assert_eq!(rows[0]["total"], 2);
        assert_eq!(rows[1]["total"], 2);
        assert_eq!(rows[2]["items"][0]["line"], 2);
        assert_eq!(rows[3]["total"], 1);
        assert_eq!(rows[4]["total"], 1);
        assert_eq!(rows[5]["total"], 0);
        assert_eq!(rows[6]["total"], 2);
        assert_eq!(rows[7]["total"], 1);
        assert_eq!(rows[8]["total"], 0);
        assert_eq!(rows[9]["total"], 0);
        assert_eq!(j.query(&[json!(""), json!("知识/开发")], true)?["total"], 1);
        let page = j.query(
            &[json!("中文"), json!(""), json!("正文"), json!(""), json!(1)],
            true,
        )?;
        assert_eq!(page["total"], 2);
        assert_eq!(page["items"].as_array().unwrap().len(), 1);
        Ok(rows)
    };
    let baseline = test()?;
    j.action("检查")?;
    done(&j)?;
    assert_eq!(j.progress().reused, 2);
    assert_eq!(test()?, baseline);
    let stats = j.v.area("statistics")?.join("preserve.txt");
    fs::write(&stats, "KEEP")?;
    j.clear()?;
    done(&j)?;
    assert_eq!(j.progress().storage, "内存检索");
    assert_eq!(test()?, baseline);
    assert_eq!(fs::read_to_string(stats)?, "KEEP");
    assert!(!cache::dir(&j.v).join("content.sqlite").exists());
    Ok(())
}
#[test]
fn foreign_database_preserved_and_memory_used() -> Result<()> {
    let t = tempfile::tempdir()?;
    let r = root(t.path())?;
    let e = engine(t.path())?;
    let v = Vault::open(&r, &e.profile)?;
    let db = v.area("index-rust")?.join("content.sqlite");
    fs::write(&db, "foreign")?;
    fs::write(r.join("任务.md"), "历史资料")?;
    e.open(&r)?;
    let j = e.session()?.jobs.clone();
    done(&j)?;
    assert_eq!(j.progress().storage, "内存检索");
    assert_eq!(query(&j, "历史资料")?["total"], 1);
    assert!(j.clear().is_err());
    assert_eq!(fs::read_to_string(&db)?, "foreign");
    Ok(())
}
#[test]
fn watch_deletes_and_root_disappears() -> Result<()> {
    let t = tempfile::tempdir()?;
    let r = root(t.path())?;
    let e = engine(t.path())?;
    let sub = r.join("待移除");
    fs::create_dir(&sub)?;
    fs::write(sub.join("old.md"), "已删除的结果")?;
    e.open(&r)?;
    let j = e.session()?.jobs.clone();
    done(&j)?;
    assert_eq!(query(&j, "已删除")?["total"], 1);
    fs::write(r.join("新建.md"), "watcher 测试成功")?;
    wait_for(|| query(&j, "watcher").unwrap()["total"] == 1, 12)?;
    fs::write(r.join("新建.md"), "外部编辑器")?;
    wait_for(|| query(&j, "外部编辑器").unwrap()["total"] == 1, 12)?;
    fs::remove_file(sub.join("old.md"))?;
    fs::remove_dir(sub)?;
    wait_for(
        || query(&j, "已删除").unwrap()["total"] == 0 && j.tree().len() == 1,
        12,
    )?;
    fs::rename(&r, t.path().join("renamed"))?;
    wait_for(|| j.progress().state == "失败", 10)?;
    assert!(j.tree().is_empty());
    e.close(&j.id, true)?;
    assert!(e.session().is_err());
    Ok(())
}
#[test]
fn pause_cancel_and_switch_without_stale_work() -> Result<()> {
    let t = tempfile::tempdir()?;
    let r = root(t.path())?;
    let e = engine(t.path())?;
    for i in 0..256 {
        fs::write(r.join(format!("笔记{i}.md")), "原文")?
    }
    e.open(&r)?;
    let j = e.session()?.jobs.clone();
    j.action("暂停")?;
    wait_for(|| j.progress().state == "已暂停", 3)?;
    j.action("继续")?;
    done(&j)?;
    let mut p = j.prefs();
    p.persistent = false;
    p.automatic = false;
    p.mode = "节能".into();
    j.update(p)?;
    j.action("取消")?;
    thread::sleep(Duration::from_millis(80));
    assert_eq!(j.progress().state, "已取消");
    j.action("重试")?;
    let second = t.path().join("新库");
    fs::create_dir(&second)?;
    fs::write(second.join("切换.md"), "这是新库")?;
    let new = e.open(&second)?;
    let current = e.session()?;
    done(&current.jobs)?;
    assert_ne!(new["jobId"], j.id);
    assert_eq!(
        e.execute(
            "library",
            &Request {
                op: "jobs".into(),
                args: vec![json!(j.id), json!(0)]
            }
        )?,
        V::Null
    );
    assert_eq!(query(&current.jobs, "原文")?["total"], 0);
    assert!(e
        .execute(
            "vault",
            &Request {
                op: "save".into(),
                args: vec![
                    json!("切换.md"),
                    json!("不应覆盖"),
                    json!(vault::revision("这是新库".as_bytes())),
                    json!(j.v.root)
                ]
            }
        )
        .is_err());
    assert_eq!(current.vault.required("切换.md")?.text, "这是新库");
    Ok(())
}
#[test]
fn excludes_and_offline_backup() -> Result<()> {
    let t = tempfile::tempdir()?;
    let r = root(t.path())?;
    let e = engine(t.path())?;
    let v = Vault::open(&r, &e.profile)?;
    let dir = t.path().join("backups");
    fs::create_dir(&dir)?;
    v.choose_backup(&dir)?;
    v.backups(&json!({"kind":"preferences","auto":true,"days":1}))?;
    let p = Preferences {
        custom: vec!["工作/**/临时*".into()],
        automatic: false,
        ..Default::default()
    };
    assert!(p.ignored("工作/2026/临时1"));
    assert!(!p.ignored("工作/2026/正式"));
    p.save(&v)?;
    v.mkdirs("工作/2026/临时1")?;
    v.create("工作/2026/临时1/排除.md", "不会索引")?;
    v.create("公开.md", "需要索引")?;
    e.open(&r)?;
    let j = e.session()?.jobs.clone();
    done(&j)?;
    assert_eq!(j.progress().failures, 0, "{:?}", j.progress());
    assert_eq!(query(&j, "索引")?["total"], 1);
    let recent = v.backups(&json!({"kind":"list"}))?;
    assert_eq!(
        recent["info"]["list"][0]["files"].as_array().unwrap().len(),
        1
    );
    Ok(())
}

#[test]
fn short_words_are_exact_across_updates_and_cache_pruning() -> Result<()> {
    let t = tempfile::tempdir()?;
    let r = root(t.path())?;
    let e = engine(t.path())?;
    let v = Vault::open(&r, &e.profile)?;
    let p = Preferences {
        automatic: false,
        ..Default::default()
    };
    p.save(&v)?;
    let mixed = (0x4e00..0x6300)
        .filter_map(char::from_u32)
        .collect::<String>();
    v.create("长文.md", &format!("{mixed}末尾"))?;
    v.create("重复.md", "aabbaa 测试\n👨‍💻 🥐🚀 aa ́ 📍 #Rust")?;
    v.create("重复2.md", "a bc #rust")?;
    e.open(&r)?;
    let j = e.session()?.jobs.clone();
    done(&j)?;
    for (q, n) in [
        ("末尾", 1),
        ("a", 2),
        ("aa", 1),
        ("ab", 1),
        ("ba", 1),
        ("bc", 1),
        ("🥐🚀", 1),
        ("cc", 0),
        ("试\n", 1),
        ("中", 1),
        ("测试", 1),
    ] {
        assert_eq!(query(&j, q)?["total"], n, "{q}")
    }
    assert_eq!(j.state()["tags"][0]["count"], 2);
    let old = v.required("重复2.md")?;
    let doc = v.replace("重复2.md", "仅一篇", &old.revision)?;
    j.record("重复2.md", &doc);
    assert_eq!(query(&j, "bc")?["total"], 0);
    assert_eq!(query(&j, "仅一")?["total"], 1);
    j.action("检查")?;
    done(&j)?;
    assert_eq!(query(&j, "bc")?["total"], 0);
    assert_eq!(query(&j, "仅一")?["total"], 1);
    fs::remove_file(v.resolve("重复2.md")?)?;
    j.action("检查")?;
    done(&j)?;
    assert_eq!(query(&j, "仅一")?["total"], 0);
    assert_eq!(j.progress().failures, 0);
    Ok(())
}

#[test]
fn mixed_refresh_retains_cache_hits_and_recovers_unreadable_rows() -> Result<()> {
    let t = tempfile::tempdir()?;
    let r = root(t.path())?;
    let e = engine(t.path())?;
    let v = Vault::open(&r, &e.profile)?;
    Preferences {
        automatic: false,
        ..Default::default()
    }
    .save(&v)?;
    let file = |n: usize| r.join(format!("文档-{n:03}.md"));
    for n in 0..261 {
        fs::write(file(n), format!("样本原文 {n}"))?;
    }
    e.open(&r)?;
    let j = e.session()?.jobs.clone();
    done(&j)?;
    assert_eq!(query(&j, "样本原文")?["total"], 261);
    for n in (0..260).step_by(2) {
        fs::write(file(n), format!("变动后的中文内容 {n} 🧪"))?;
    }
    fs::write(file(131), [0xff, 0xfe, 0xfa])?;
    fs::remove_file(file(259))?;
    j.action("检查")?;
    done(&j)?;
    let first = j.progress();
    assert_eq!(
        (first.total, first.done, first.reused, first.failures),
        (260, 260, 129, 1)
    );
    assert_eq!(query(&j, "样本原文")?["total"], 129);
    assert_eq!(query(&j, "变动后的中文内容")?["total"], 130);
    assert_eq!(query(&j, "🧪")?["total"], 130);
    fs::write(file(131), "恢复内容")?;
    j.action("检查")?;
    done(&j)?;
    let again = j.progress();
    assert_eq!((again.total, again.reused, again.failures), (260, 259, 0));
    assert_eq!(query(&j, "恢复内容")?["total"], 1);
    assert_eq!(query(&j, "变动后")?["total"], 130);
    Ok(())
}
