use anyhow::Result;
use dotmorn_core::{
    vault::{self, Vault},
    Engine, Request,
};
use serde_json::{json, Value as V};
use std::{fs, sync::Arc};

struct Sample {
    _temp: tempfile::TempDir,
    engine: Engine,
    v: Vault,
    root: V,
}
impl Sample {
    fn new() -> Result<Self> {
        let t = tempfile::tempdir()?;
        let base = t.path().join("笔记库🚀");
        fs::create_dir(&base)?;
        let engine = Engine::new(&t.path().join("profile"), Arc::new(|_, _| {}))?;
        let root = engine.open(&base)?["root"].clone();
        let v = engine.session()?.vault.clone();
        Ok(Self {
            _temp: t,
            engine,
            v,
            root,
        })
    }
    fn call(&self, request: &str, args: V) -> Result<V> {
        let (d, op) = request.split_once(':').unwrap();
        self.engine.execute(
            d,
            &Request {
                op: op.into(),
                args: serde_json::from_value(args)?,
            },
        )
    }
}
#[test]
fn permissions_tabs_and_old_session() -> Result<()> {
    let s = Sample::new()?;
    let session = s.engine.session()?;
    for path in [
        "../foo.md",
        "D:/doc.md",
        "../",
        ".git/index",
        "doc.md::$DATA",
        "d/../foo.md",
        "file.md ",
        "CON.md",
        "old~1/doc.md",
        "/tmp/file.md",
        "aaa\\b",
    ] {
        assert!(s.v.resolve(path).is_err(), "{path}");
    }
    assert!(s.call("work:openRecent", json!([s._temp.path()])).is_err());
    assert!(s
        .call(
            "vault:save-session",
            json!([s.root,{"tabs":[],"active":"foo"}])
        )
        .is_ok());
    s.engine.close(&session.id, false)?;
    assert!(session.check().is_err());
    assert_eq!(s.call("vault:restore", json!([]))?, V::Null);
    let next = s.call("work:openRecent", json!([s.root]))?;
    assert_eq!(next["session"]["active"], "foo");
    assert!(s.engine.close(&session.id, true).is_err());
    s.engine.close(next["jobId"].as_str().unwrap(), true)?;
    assert_eq!(s.engine.recent()?.len(), 0);
    assert!(s.v.root.exists());
    Ok(())
}
#[test]
fn races_keep_external_text_and_original_snapshots() -> Result<()> {
    let mut s = Sample::new()?;
    let path = "中文.md";
    let text = "\u{feff}测试\r\n🚀\r\n";
    let doc = s.v.create(path, text)?;
    assert_eq!(doc.revision, vault::revision(text.as_bytes()));
    let latest = s.call("vault:save", json!([path, "新版", doc.revision, s.root]))?;
    assert_eq!(latest["ok"], true);
    let conflict = s.call("vault:save", json!([path, "旧版", doc.revision, s.root]))?;
    assert_eq!(conflict["ok"], false);
    assert_eq!(conflict["current"]["text"], "新版");
    let record = s.v.backups(&json!({"kind":"list"}))?["info"]["list"][0]["id"].clone();
    let cmp =
        s.v.backups(&json!({"kind":"compare","id":record,"paths":[path]}))?;
    assert_eq!(cmp["comparison"][0]["after"], text);
    let f = s.v.resolve(path)?;
    s.v.hook = Some(Arc::new(move |_, _, _| {
        fs::write(&f, "外部编辑").unwrap();
        Box::new(|ok| assert!(!ok))
    }));
    assert!(s
        .v
        .replace(
            path,
            "不能覆盖",
            latest["note"]["revision"].as_str().unwrap()
        )
        .is_err());
    assert_eq!(s.v.required(path)?.text, "外部编辑");
    assert!(s.v.backups(&json!({"kind":"restore","id":record,"paths":[path],"check":{(path):latest["note"]["revision"]}})).is_err());
    let current = s.v.required(path)?;
    s.v.backups(
        &json!({"kind":"restore","id":record,"paths":[path],"check":{(path):current.revision}}),
    )?;
    assert_eq!(fs::read(s.v.resolve(path)?)?, text.as_bytes());
    fs::write(s.v.resolve(path)?, [0xff, 0xfe])?;
    assert!(s.v.read(path).is_err());
    Ok(())
}
#[test]
fn drafts_moves_trash_and_safe_purge() -> Result<()> {
    let s = Sample::new()?;
    let v = &s.v;
    v.mkdirs("知识")?;
    let doc = v.create("笔记.md", "备忘")?;
    v.create("索引.md", "[[笔记]]\n")?;
    let draft = json!({"documentId":vault::id(),"sequence":2,"path":"笔记.md","windowId":"main","content":"恢复草稿","baseRevision":doc.revision});
    v.drafts("write", &draft, "")?;
    let mut stale = draft.clone();
    stale["sequence"] = json!(1);
    v.drafts("clear", &stale, "")?;
    assert_eq!(v.draft_list()?["usage"]["count"], 1);
    v.drafts("resolve", &draft, "restore")?;
    assert_eq!(v.required("笔记.md")?.text, "恢复草稿");
    let req = json!([s.root,{"from":"笔记.md","folder":"知识","name":"新名字"}]);
    let p = s.call("files:preview-move", req.clone())?;
    assert_eq!(p["to"], "知识/新名字.md");
    fs::write(v.resolve("索引.md")?, "[[笔记]] 外部变更")?;
    assert!(s.call("files:move", json!([s.root, p["token"]])).is_err());
    let p = s.call("files:preview-move", req)?;
    s.call("files:move", json!([s.root, p["token"]]))?;
    assert_eq!(v.required("索引.md")?.text, "[[知识/新名字]] 外部变更");
    let uid = v.trash("知识")?;
    assert!(v.read("知识/新名字.md")?.is_none());
    v.restore_trash(&uid, "")?;
    assert_eq!(v.required("知识/新名字.md")?.text, "恢复草稿");
    v.trash("知识")?;
    let item = v.list_trash()?[0].clone();
    let mut bad = item.clone();
    bad["folder"] = json!(false);
    assert!(v.purge(&bad).is_err());
    v.purge(&item)?;
    assert_eq!(v.list_trash()?, json!([]));
    assert!(v.required("索引.md").is_ok());
    Ok(())
}
#[test]
fn templates_assets_and_session_revocation() -> Result<()> {
    let s = Sample::new()?;
    s.v.mkdirs("Templates")?;
    s.v.create("Templates/模板.md", "# {{title}} {{date}}")?;
    let d = s.call("vault:today", json!(["Templates/模板.md"]))?;
    assert_eq!(s.call("vault:today", json!([]))?, d);
    let note = s.call("vault:create", json!(["笔记", null, "Templates/模板.md"]))?;
    assert!(note["note"]["text"]
        .as_str()
        .unwrap()
        .starts_with("# 笔记 "));
    let begin = || {
        s.call("files:beginAssets",json!([s.root,note["path"],[{"name":"图.png","size":4}],"Assets",{"count":10,"single":5,"total":10,"folder":"Assets","duplicate":"reuse"}]))
    };
    for _ in 0..2 {
        let key = begin()?;
        s.call("files:assetChunk", json!([key, 0, "MTIzNA=="]))?;
        assert_eq!(
            s.engine
                .session()?
                .finish_assets(key.as_str().unwrap(), &|_| false)?[0]["path"],
            "Assets/图.png"
        );
    }
    assert_eq!(
        s.v.image("笔记.md", "Assets/图.png")?,
        "data:image/png;base64,MTIzNA=="
    );
    let key = begin()?;
    s.engine.open(&s.v.root)?;
    assert!(s
        .call("files:assetChunk", json!([key, 0, "MTIzNA=="]))
        .is_err());
    Ok(())
}
#[test]
fn cross_process_lock_and_inbox_guard() -> Result<()> {
    let s = Sample::new()?;
    let f = s.v.write_lock()?;
    let other = fs::File::open(s.v.area("workspace-locks")?.join("write.lock"))?;
    assert!(other.try_lock().is_err());
    drop(f);
    other.try_lock()?;
    s.v.mkdirs(vault::parent(vault::INBOX))?;
    s.v.create(vault::INBOX, vault::MARKER)?;
    assert!(s.v.trash(vault::parent(vault::INBOX)).is_err());
    Ok(())
}
