use dotmorn_core::{
    profiles::Profiles,
    vault::{atomic_json, revision, strict_json, Vault},
    Engine,
};
use serde_json::{json, Value as V};
use std::{fs, path::Path, sync::Arc};

fn put(path: &Path, data: V) {
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    atomic_json(path, &data).unwrap()
}
#[test]
fn old_brand_profiles_are_previewed_then_copied_and_can_be_rolled_back() {
    for brand in ["MyNode", "DotTask", "DotMorn One", "dotmorn-one"] {
        let temp = tempfile::tempdir().unwrap();
        let base = dunce::canonicalize(temp.path()).unwrap();
        let source = base.join(brand);
        let target = base.join("native");
        let root = base.join("笔记 A");
        fs::create_dir_all(&root).unwrap();
        fs::create_dir_all(&source).unwrap();
        fs::write(root.join("A.md"), "笔记不变").unwrap();
        let v = Vault::open(&root, &source).unwrap();
        let key = &v.key;
        put(&source.join("appearance.json"), json!({"theme":"lavender"}));
        put(&target.join("appearance.json"), json!({"theme":"light"}));
        put(&source.join("workspace.json"), json!({"root":root}));
        put(&source.join("recent-vaults.json"), json!([root]));
        put(
            &source
                .join("workspace-sessions")
                .join(format!("{key}.json")),
            json!({"version":1,"tabs":[{"path":"A.md"}]}),
        );
        put(
            &source
                .join("scan-settings")
                .join(format!("{}.json", revision(v.root_str().as_bytes()))),
            json!({"custom":["build/**"]}),
        );
        put(&source.join("MCP/policy.json"), json!({"enabled":true}));
        put(
            &source.join("updates/state.json"),
            json!({"prefs":{"channel":"preview"},"downloaded":100,"snapshot":{"bad":true}}),
        );
        put(
            &source.join("local-history").join(key).join("settings.json"),
            json!({"auto":true,"directory":"old"}),
        );
        put(
            &source.join("tray.json"),
            json!({"startup":true,"quiet":true}),
        );
        let stat_dir = v.area("statistics").unwrap();
        drop(dotmorn_storage::statistics::open(&stat_dir).unwrap());
        let before = fs::read(stat_dir.join("statistics.sqlite")).unwrap();
        let profile = Profiles::new(&target, &base).unwrap();
        let status = profile.request("status", &V::Null).unwrap();
        assert_eq!(status["brands"][0], brand);
        let preview = profile
            .request("preview", &json!({"source":brand}))
            .unwrap();
        assert_eq!(preview["groups"]["统计事件"], 1);
        let mut apply = preview.clone();
        assert!(profile.request("copy", &apply).is_err());
        apply["confirmed"] = true.into();
        assert_eq!(profile.request("copy", &apply).unwrap()["pending"], true);
        assert_eq!(profile.current().unwrap(), target);
        let imported = Profiles::new(&target, &base).unwrap();
        let p = imported.current().unwrap();
        assert_ne!(p, target);
        assert!(!p.join("MCP/policy.json").exists());
        assert_eq!(
            strict_json(&p.join("updates-tauri/state.json")).unwrap()["prefs"]["channel"],
            "preview"
        );
        assert!(strict_json(&p.join("updates-tauri/state.json"))
            .unwrap()
            .get("snapshot")
            .is_none());
        assert_eq!(strict_json(&p.join("tray.json")).unwrap()["startup"], false);
        assert_eq!(
            strict_json(&p.join("appearance.json")).unwrap()["theme"],
            "lavender"
        );
        let new = Vault::open(&root, &p).unwrap();
        assert_eq!(new.history_settings().unwrap()["auto"], false);
        assert_eq!(
            dotmorn_index::Preferences::load(&new).unwrap().custom,
            ["build/**"]
        );
        let engine = Engine::new(&p, Arc::new(|_, _| {})).unwrap();
        assert_eq!(
            engine.open(&root).unwrap()["session"]["tabs"][0]["path"],
            "A.md"
        );
        engine.close(&engine.session().unwrap().id, false).unwrap();
        imported.request("rollback", &apply).unwrap();
        assert_eq!(
            Profiles::new(&target, &base).unwrap().current().unwrap(),
            target
        );
        assert_eq!(
            before,
            fs::read(stat_dir.join("statistics.sqlite")).unwrap()
        );
        assert_eq!(
            strict_json(&source.join("tray.json")).unwrap()["startup"],
            true
        );
        assert_eq!(fs::read_to_string(root.join("A.md")).unwrap(), "笔记不变");
        assert_eq!(
            strict_json(&target.join("appearance.json")).unwrap()["theme"],
            "light"
        );
    }
}
#[test]
fn refuses_stale_preview_unsafe_source_and_damaged_copy() {
    let t = tempfile::tempdir().unwrap();
    let base = dunce::canonicalize(t.path()).unwrap();
    let p = base.join("new");
    let old = base.join("DotTask");
    let file = old.join("appearance.json");
    put(&file, json!({"theme":"dark"}));
    let s = Profiles::new(&p, &base).unwrap();
    assert!(s
        .request("preview", &json!({"source":"../DotTask"}))
        .is_err());
    let mut a = s.request("preview", &json!({"source":"DotTask"})).unwrap();
    a["confirmed"] = true.into();
    put(&file, json!({"theme":"light"}));
    assert!(s.request("copy", &a).is_err());
    fs::hard_link(&file, base.join("link.json")).unwrap();
    assert!(s.request("preview", &a).is_err());
    fs::remove_file(base.join("link.json")).unwrap();
    let key = "a".repeat(64);
    let stats = old.join("statistics").join(key);
    fs::create_dir_all(&stats).unwrap();
    fs::write(stats.join("statistics.sqlite"), "corrupt").unwrap();
    let mut a = s.request("preview", &a).unwrap();
    a["confirmed"] = true.into();
    assert!(s.request("copy", &a).is_err());
    assert!(!p.join("profile-selection.json").exists());
    assert_eq!(fs::read_dir(p.join("profile-copies")).unwrap().count(), 0);
    fs::remove_file(stats.join("statistics.sqlite")).unwrap();
    let mut a = s.request("preview", &a).unwrap();
    a["confirmed"] = true.into();
    s.request("copy", &a).unwrap();
    s.request("cancel", &a).unwrap();
    assert_eq!(Profiles::new(&p, &base).unwrap().current().unwrap(), p);
    put(
        &p.join("profile-selection.json"),
        json!({"current":"..","previous":""}),
    );
    let fallback = Profiles::new(&p, &base).unwrap();
    assert!(fallback.warning);
    assert_eq!(fallback.current().unwrap(), p);
}
