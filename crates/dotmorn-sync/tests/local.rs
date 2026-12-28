use anyhow::Result;
use dotmorn_sync::{Baseline, Config, Service, Stamp};
use dotmorn_vault::Vault;
use serde_json::json;
use std::fs;
#[test]
fn local_and_external_are_offline_and_isolated() -> Result<()> {
    let temp = tempfile::tempdir()?;
    let base = temp.path();
    for name in ["profile", "a", "b"] {
        fs::create_dir(base.join(name))?
    }
    let open = |f: &str| Vault::open(&base.join(f), &base.join("profile"));
    let v = open("a")?;
    let sync = Service::new(&v);
    assert_eq!(
        sync.request(&json!({"kind":"status"}))["config"]["provider"],
        "local"
    );
    let reply=sync.request(&json!({"kind":"configure","config":{"provider":"external","endpoint":"https://example.invalid"}}));
    assert_eq!(reply["config"]["endpoint"], "");
    assert_eq!(reply["config"]["provider"], "external");
    assert_eq!(sync.request(&json!({"kind":"preview"}))["error"], true);
    assert_eq!(
        Service::new(&v).request(&json!({"kind":"status"}))["config"]["provider"],
        "external"
    );
    assert_eq!(
        Service::new(&open("b")?).request(&json!({"kind":"status"}))["config"]["provider"],
        "local"
    );
    let data = "isolated-fixture";
    let c = json!({"provider":"webdav","username":"user","endpoint":"http://127.0.0.1:49215","prefix":"中文"});
    let reply = sync.request(&json!({"kind":"configure","config":c,"keys":{"password":data}}));
    assert!(!reply.to_string().contains(data));
    assert_ne!(reply["saved"], "none");
    let restarted = Service::new(&v).request(&json!({"kind":"status"}));
    assert!(!restarted.to_string().contains(data));
    if cfg!(windows) || std::env::var_os("DOTMORN_TEST_PRIVATE_KEYRING").is_some() {
        assert_eq!(reply["saved"], "encrypted");
        assert_eq!(restarted["saved"], "encrypted");
    } else if reply["saved"] == "session" {
        assert_eq!(restarted["saved"], "none");
    }
    assert!(!fs::read_to_string(v.area("sync")?.join("profile.json"))?.contains(data));
    let changed=sync.request(&json!({"kind":"configure","config":{"provider":"webdav","username":"changed","endpoint":"https://example.invalid"}}));
    assert_eq!(changed["error"], true);
    assert_eq!(sync.request(&json!({"kind":"forget"}))["saved"], "none");
    Ok(())
}

#[test]
fn policy_and_baseline_corruption() -> Result<()> {
    let mut c = Config::default();
    for f in [
        ".git/config",
        "secrets/data.md",
        "config.json",
        "测试/credentials.md",
        "a/notes.bak.md",
        "A/script.ts",
        "A/file.docx",
    ] {
        assert!(!c.accepts(f, None), "{f}")
    }
    c.extended_assets = true;
    c.ignore = "草稿/**\n*.pdf".into();
    assert!(c.accepts("A/file.docx", None));
    assert!(!c.accepts("草稿/内容.md", None));
    assert!(!c.accepts("A/1.pdf", None));
    assert!(!c.accepts("A/1.ps1", None));
    assert!(c.accepts("技术/笔记.md", None));
    let temp = tempfile::tempdir()?;
    // On Windows TEMP may be a DOS 8.3 alias. The sync engine only passes
    // paths derived from an opened vault to Baseline. Exercise that same
    // authorization boundary without weakening the atomic writer's checks.
    let root = temp.path().join("工作区");
    let profile = temp.path().join("配置");
    fs::create_dir(&root)?;
    fs::create_dir(&profile)?;
    let opened = Vault::open(&root, &profile)?;
    let area = opened.area("sync")?;
    let p = area.as_path();
    let mut state = Baseline::load(p.into())?;
    assert!(state.first);
    state.save()?;
    let note = Stamp::data("中文.md", "内容".as_bytes(), false)?;
    state.remember("中文.md", &note, "内容".as_bytes())?;
    state.checkpoint("中文.md", Some(note.clone()))?;
    let loaded = Baseline::load(p.into())?;
    assert_eq!(loaded.data["中文.md"], note);
    assert_eq!(loaded.previous("中文.md").as_deref(), Some("内容"));
    fs::write(p.join("state.log"), b"corrupt")?;
    assert!(Baseline::load(p.into()).is_err());
    Baseline::reset(p)?;
    assert!(Baseline::load(p.into())?.first);
    assert!(fs::read_dir(p)?.flatten().any(|e| e
        .file_name()
        .to_string_lossy()
        .starts_with("state.log.damaged-")));
    Ok(())
}
