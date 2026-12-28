use anyhow::Result;
use dotmorn_vault::{transfer::Plan, Vault};
use serde_json::{json, Value as V};
use std::fs;
fn request(format: &str) -> V {
    json!({"format":format,"scope":"笔记.md","paper":{"size":"A4","margin":16,"wrap":true,"pages":true}})
}
fn chosen(p: &Plan) -> Result<V> {
    let v = p.preview()?;
    let names = v["rows"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|r| r["skip"].is_null())
        .map(|r| r["path"].clone())
        .collect::<Vec<_>>();
    Ok(json!({"token":v["token"],"include":names,"format":p.kind}))
}
#[test]
fn share_safe_page_and_hash_recheck() -> Result<()> {
    let tmp = tempfile::tempdir()?;
    let dir = tmp.path();
    for f in ["vault", "source", "profile", "output"] {
        fs::create_dir(dir.join(f))?
    }
    let v = Vault::open(&dir.join("vault"), &dir.join("profile"))?;
    let md="# 干净页面\n\n- [x] 完成\n\n![图](image.png)\n\n<script>alert('x')</script>\n\nD:\\private\\file.md\n\n密码：测试\n";
    fs::write(v.root.join("笔记.md"), md)?;
    fs::write(v.root.join("image.png"), [0u8, 1, 2])?;
    let plan = Plan::new(&v, &request("html"), None, || Ok(()))?;
    let preview = plan.preview()?;
    let page = preview["html"].as_str().unwrap();
    assert!(
        page.contains("<h1>干净页面")
            && page.contains("data:image/png;base64,AAEC")
            && page.contains("☑")
    );
    assert!(
        !page.contains("<script>") && !page.contains("private") && page.contains("已省略本机路径")
    );
    assert!(preview["rows"][0]["warnings"].as_array().unwrap().len() >= 2);
    let req = chosen(&plan)?;
    let exported = plan.deliver(&v, &req, &dir.join("output"), None, || Ok(()))?;
    assert_eq!(exported["ok"], json!(["笔记.html"]));
    fs::write(v.root.join("image.png"), [3u8, 1, 2])?;
    assert!(plan.verify(&v, &req).is_err());
    let md = Plan::new(&v, &request("markdown"), None, || Ok(()))?;
    assert!(md
        .deliver(&v, &chosen(&md)?, &v.root, None, || Ok(()))
        .is_err());
    let export = md.deliver(&v, &chosen(&md)?, &dir.join("output"), None, || Ok(()))?;
    assert_eq!(export["ok"].as_array().unwrap().len(), 2);
    fs::write(dir.join("source/笔记.md"), "imported")?;
    fs::write(dir.join("source/.hidden.md"), "no")?;
    let mut q = request("import");
    q["scope"] = "".into();
    let plan = Plan::new(&v, &q, Some(&dir.join("source")), || Ok(()))?;
    let reply = plan.deliver(&v, &chosen(&plan)?, &v.root, None, || Ok(()))?;
    assert_eq!(reply["ok"], json!(["笔记.md"]));
    assert_eq!(
        fs::read_to_string(v.root.join(reply["name"].as_str().unwrap()).join("笔记.md"))?,
        "imported"
    );
    assert_ne!(fs::read_to_string(v.root.join("笔记.md"))?, "imported");
    Ok(())
}
