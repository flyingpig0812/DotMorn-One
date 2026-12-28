use anyhow::{ensure, Result};
use dotmorn_core::{
    mobile::{allowed, Libraries},
    Engine, Request,
};
use serde_json::{json, Value as V};
use std::{fs, path::Path, sync::Arc};

fn r(op: &str, args: Vec<V>) -> Request {
    Request {
        op: op.into(),
        args,
    }
}
fn no_provider(_: &str, _: V) -> Result<V> {
    anyhow::bail!("需要重新授权")
}

#[test]
fn copies_are_scoped_separate_and_reopenable() -> Result<()> {
    let d = tempfile::tempdir()?;
    let e = Engine::new(&d.path().join("profile"), Arc::new(|_, _| {}))?;
    let api = Libraries::new(d.path())?;
    let old = api.request(&e, &r("bootstrap", vec![]), no_provider)?;
    let root = old["workspace"]["root"].clone();
    assert_eq!(old["id"], "Local");
    e.execute(
        "vault",
        &r("create", vec![json!("原有"), json!("保持不变")]),
    )?;
    let import = api.request(&e, &r("import", vec![root.clone()]), |op, v| {
        assert_eq!(op, "collect");
        let stage = Path::new(v["stage"].as_str().unwrap());
        fs::create_dir(stage.join("文档"))?;
        fs::write(stage.join("文档/文档.md"), "示例 🚀\r\n- [ ] 待办\r\n")?;
        fs::write(stage.join("图.png"), [3, 5, 6])?;
        Ok(json!({"skipped":1}))
    })?;
    assert_eq!(import["files"], 2);
    assert_eq!(import["skipped"], 1);
    assert!(import["remembered"] == true);
    let new = import["workspace"]["root"].clone();
    assert_ne!(root, new);
    assert_eq!(
        fs::read_to_string(Path::new(root.as_str().unwrap()).join("原有.md"))?,
        "保持不变"
    );
    assert_eq!(
        api.request(&e, &r("bootstrap", vec![]), no_provider)?["id"],
        import["id"]
    );
    let published = api.request(&e, &r("export", vec![new.clone()]), |op, v| {
        ensure!(op == "publish", "invalid operation");
        let stage = Path::new(v["stage"].as_str().unwrap());
        assert_ne!(stage.to_str(), new.as_str());
        assert_eq!(fs::read(stage.join("图.png"))?, vec![3, 5, 6]);
        assert_eq!(
            fs::read_to_string(stage.join("文档/文档.md"))?,
            "示例 🚀\r\n- [ ] 待办\r\n"
        );
        Ok(v)
    })?;
    assert_eq!(published["files"], 2);
    assert!(published["name"].as_str().unwrap().starts_with("DotMorn-"));
    let again = api.request(&e, &r("activate", vec![json!("Local")]), no_provider)?;
    assert_eq!(again["workspace"]["root"], root);
    assert_eq!(
        api.request(&e, &r("libraries", vec![]), no_provider)?["libraries"]
            .as_array()
            .unwrap()
            .len(),
        2
    );
    assert!(api
        .request(&e, &r("activate", vec![json!("../profile")]), no_provider)
        .is_err());
    assert!(api
        .request(&e, &r("export", vec![new]), no_provider)
        .is_err());
    Ok(())
}

#[test]
fn revoked_empty_invalid_or_oversize_never_publish() -> Result<()> {
    let d = tempfile::tempdir()?;
    let e = Engine::new(&d.path().join("profile"), Arc::new(|_, _| {}))?;
    let api = Libraries::new(d.path())?;
    let ws = api.request(&e, &r("bootstrap", vec![]), no_provider)?;
    let req = r("import", vec![ws["workspace"]["root"].clone()]);
    assert!(api.request(&e, &req, no_provider).is_err());
    for name in [
        "",
        "bad.md",
        "private.exe",
        "con.txt",
        ".git",
        "oversize.md",
        "hardlink.md",
    ] {
        assert!(
            api.request(&e, &req, |_, v| {
                let dir = Path::new(v["stage"].as_str().unwrap());
                match name {
                    "" => {}
                    "oversize.md" => {
                        fs::File::create(dir.join(name))?.set_len(4 * 1024 * 1024 + 1)?
                    }
                    "hardlink.md" => {
                        fs::write(d.path().join("sensitive"), "secret")?;
                        fs::hard_link(d.path().join("sensitive"), dir.join(name))?;
                    }
                    _ => fs::write(dir.join(name), [0xff, 0xfe])?,
                }
                Ok(json!({}))
            })
            .is_err(),
            "{name}"
        );
        assert_eq!(fs::read_dir(d.path().join("Libraries"))?.count(), 1);
        assert_eq!(ws["workspace"]["jobId"], e.session()?.id);
    }
    Ok(())
}

#[test]
fn desktop_only_calls_are_denied_on_mobile() {
    for (domain, op) in [
        ("git", "act"),
        ("work", "profiles"),
        ("vault", "choose"),
        ("work", "cloneVault"),
        ("tray", "set"),
        ("mcp", "manage"),
        ("layout", "reset"),
        ("updates", "command"),
        ("work", "libraryFolder"),
    ] {
        assert!(!allowed(domain, &r(op, vec![])));
    }
    for (provider, expect) in [
        ("local", true),
        ("webdav", true),
        ("git", false),
        ("s3", false),
        ("folder", false),
    ] {
        assert_eq!(
            allowed(
                "sync",
                &r(
                    "run",
                    vec![
                        json!(""),
                        json!({"kind":"configure","config":{"provider":provider}})
                    ]
                )
            ),
            expect
        );
    }
}
