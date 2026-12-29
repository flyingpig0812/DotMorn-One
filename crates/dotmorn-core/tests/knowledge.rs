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
fn property_patch_with_comments_bom_and_stale_revision() -> Result<()> {
    let x = Sample::new()?;
    let root = x.root.clone();
    let source =
        "\u{feff}---\r\nstatus: active # 注释\r\nnested: {x: 1}\r\nempty:\r\n---\r\n不改正文";
    let note = x.v.create("测试.md", source)?;
    let summary = vault::properties::extract(source);
    assert_eq!(summary["unsupportedFields"], json!(["nested"]));
    assert_eq!(summary["nullFields"], json!(["empty"]));
    assert_eq!(summary["properties"]["status"], "active");
    assert_eq!(
        vault::properties::extract("---\nfoo: 1\nfoo: 2\n---")["invalidProperties"],
        true
    );
    let args = |text: &str| json!([root, "测试.md", note.revision, text, "status"]);
    assert!(x
        .call("knowledge:commit", args(&source.replace("正文", "入侵")))
        .is_err());
    assert!(x
        .call("knowledge:commit", args(&source.replace("x: 1", "x: 0")))
        .is_err());
    let updated = source.replace("active", "\"已完成\"");
    assert_eq!(x.call("knowledge:commit", args(&updated))?, true);
    assert_eq!(x.call("knowledge:commit", args(source))?, false);
    assert_eq!(x.v.required("测试.md")?.text, updated);
    let item = json!({"kind":"create","name":" SQL ","settings":{"query":"","columns":["测试","测试"],"sortField":null,"field":"","descending":false}});
    let state = x.call("properties:change-view", json!([root, item]))?;
    assert_eq!(state["views"][0]["settings"]["columns"], json!(["测试"]));
    assert!(x
        .call("properties:change-view", json!([root, item]))
        .is_err());
    assert_eq!(x.call("properties:views", json!([root]))?, state);
    assert_eq!(
        x.call(
            "properties:change-view",
            json!([root,{"kind":"delete","id":state["activeId"]}])
        )?,
        json!({"views":[],"activeId":null})
    );
    assert!(x
        .call("knowledge:snapshot", json!(["wrong", "测试.md"]))
        .is_err());
    Ok(())
}
#[test]
fn graph_dedup_and_ambiguity() -> Result<()> {
    let x = Sample::new()?;
    let s = x.engine.session()?;
    x.v.mkdirs("子")?;
    for (path, body) in [
        (
            "入口.md",
            "[[同名]] [[入口]]\n[[子/同名]] [[子/同名]] #标签",
        ),
        ("同名.md", ""),
        ("子/同名.md", ""),
    ] {
        s.accept(path, &x.v.create(path, body)?);
    }
    assert_eq!(
        s.graph(None)["links"],
        json!([{"from":"入口.md","to":"子/同名.md"}])
    );
    assert_eq!(
        s.graph(Some("子/同名.md")),
        json!([{"title":"入口","path":"入口.md","line":2}])
    );
    assert_eq!(s.graph(Some("同名.md")), json!([]));
    Ok(())
}
#[test]
fn catalog_repair_move_in_markdown_and_canvas() -> Result<()> {
    let x = Sample::new()?;
    let v = &x.v;
    v.mkdirs("图片")?;
    for file in ["图片/a.png", "图片/b.png"] {
        fs::write(v.resolve(file)?, b"identical")?
    }
    v.create("目标.md", "目标")?;
    v.create("白板.canvas",r#"{"nodes":[{"id":"n","file":"错误.md","type":"file"},{"id":"bg","background":"图片/a.png"}],"edges":[]}"#)?;
    v.create("说明.md","[[错误#章节|别名]] ![图](图片/a.png) \x60[[错误]]\x60\n~~~\n[[错误]]\n~~~\n[原文](不存在.md#节)")?;
    let catalog = x.call("files:catalog", json!([x.root, true]))?;
    let a = catalog["files"]
        .as_array()
        .unwrap()
        .iter()
        .find(|e| e["path"] == "图片/a.png")
        .unwrap();
    assert_eq!(a["same"].as_array().unwrap().len(), 2);
    assert_eq!(a["refs"].as_array().unwrap().len(), 2);
    let scan = x.call("files:scan-broken-links", json!([x.root]))?;
    let actions = scan["items"]
        .as_array()
        .unwrap()
        .iter()
        .map(|i| json!({"id":i["id"],"target":"目标.md"}))
        .collect::<Vec<_>>();
    assert_eq!(actions.len(), 3, "{scan}");
    assert_eq!(
        x.call("files:fix-broken-links", json!([x.root, "stale", actions]))?["ok"],
        false
    );
    assert_eq!(
        x.call(
            "files:fix-broken-links",
            json!([x.root, scan["fingerprint"], actions])
        )?["fixed"],
        3
    );
    let n = v.required("说明.md")?;
    assert!(
        n.text.contains("[[目标#章节|别名]]")
            && n.text.contains("\x60[[错误]]\x60")
            && n.text.ends_with(".md#节)")
    );
    let p = v.preview_move(vault::files::Move {
        from: "目标.md".into(),
        folder: "".into(),
        name: "新名称".into(),
    })?;
    let token = p.preview["token"].as_str().unwrap().to_owned();
    v.apply_move(p, &token)?;
    assert!(v.required("白板.canvas")?.text.contains("新名称.md"));
    assert!(v.required("说明.md")?.text.contains("[[新名称#章节|别名]]"));
    Ok(())
}
#[test]
fn used_markdown_definitions_are_repaired_and_moved_once() -> Result<()> {
    let x = Sample::new()?;
    let v = &x.v;
    v.mkdirs("Assets")?;
    v.mkdirs("Notes")?;
    fs::write(v.resolve("Assets/a b.txt")?, b"attachment")?;
    v.create("old.md", "target")?;
    let original = concat!(
        "# 示例\r\n\r\n[文档][A] ![附件][a] [nested][] [nested] [bad]\r\n\r\n",
        "[a]: <Assets/a b.txt> \"说明\"\r\n",
        "[nested]: old.md#section 'old.md'\r\n",
        "[bad]: missing.md?mode=read#part\r\n",
        "[unused]: absent.md\r\n\r\n",
        "~~~\r\n[hidden][other]\r\n[other]: code.md\r\n~~~\r\n",
    );
    v.create("index.md", original)?;
    let catalog = x.call("files:catalog", json!([x.root, true]))?;
    for (path, line) in [("Assets/a b.txt", 5), ("old.md", 6)] {
        let row = catalog["files"]
            .as_array()
            .unwrap()
            .iter()
            .find(|r| r["path"] == path)
            .unwrap();
        assert_eq!(row["refs"], json!([{"file":"index.md", "line":line}]));
    }
    let scan = x.call("files:scan-broken-links", json!([x.root]))?;
    assert_eq!(scan["items"].as_array().unwrap().len(), 1, "{scan}");
    let issue = &scan["items"][0];
    assert_eq!(issue["rawTarget"], "missing.md?mode=read#part");
    let repair = x.call(
        "files:fix-broken-links",
        json!([x.root,scan["fingerprint"],[{"id":issue["id"],"target":"old.md"}]]),
    )?;
    assert_eq!(repair["fixed"], 1);
    let moved = v.preview_move(vault::files::Move {
        from: "old.md".into(),
        folder: "Notes".into(),
        name: "new".into(),
    })?;
    let token = moved.preview["token"].as_str().unwrap().to_owned();
    v.apply_move(moved, &token)?;
    let expected = original
        .replace("old.md#", "Notes/new.md#")
        .replace("missing.md?", "Notes/new.md?");
    assert_eq!(v.required("index.md")?.text, expected);
    assert_eq!(
        x.call("files:scan-broken-links", json!([x.root]))?["items"],
        json!([])
    );
    Ok(())
}

#[test]
fn replace_preview_cas_and_undo_do_not_touch_code_or_yaml() -> Result<()> {
    let x = Sample::new()?;
    let v = &x.v;
    let src = "---\nname: 关键\n---\n关键內容 关键 \x60关键\x60\n[关键](关键.md)\n~~~\n关键\n~~~\n";
    let file = "替换.md";
    v.create(file, src)?;
    let op = |action: V| x.call("work:replace", json!([x.root, action, []]));
    let q = json!({"kind":"preview","query":"关键","value":"新"});
    let a = op(q.clone())?;
    assert_eq!(a["rows"][0]["count"], 2);
    let mut t = q;
    t["kind"] = json!("apply");
    t["selected"] = a["rows"].clone();
    assert_eq!(op(t.clone())?["done"], json!([file]));
    assert_eq!(
        v.required(file)?.text,
        src.replace("关键內容 关键", "新內容 新")
    );
    assert!(op(t).is_err());
    op(json!({"kind":"undo"}))?;
    assert_eq!(v.required(file)?.text, src);
    Ok(())
}
