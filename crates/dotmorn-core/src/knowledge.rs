use super::*;
use std::collections::{HashMap, HashSet};
use unicode_normalization::UnicodeNormalization;
use workspace::Session;

fn key(s: &str) -> String {
    let n = s.nfc().collect::<String>().to_lowercase();
    n.strip_suffix(".md").unwrap_or(&n).to_owned()
}
impl Session {
    pub fn properties(&self) -> V {
        V::Array(
            self.jobs
                .catalog
                .all()
                .iter()
                .filter(|d| !d.facts.inbox)
                .map(|d| {
                    let mut p = d.facts.properties.clone();
                    if p.get("properties").is_none() {
                        p["properties"] = json!({})
                    }
                    p["path"] = json!(d.path);
                    p["title"] = json!(d.title);
                    if !d.facts.tags.is_empty() {
                        p["tags"] = json!(d.facts.tags)
                    }
                    if !d.facts.links.is_empty() {
                        p["links"] =
                            V::Array(d.facts.links.iter().map(|t| t["target"].clone()).collect())
                    }
                    p
                })
                .collect(),
        )
    }
    pub fn graph(&self, dest: Option<&str>) -> V {
        let docs = self.jobs.catalog.all();
        let mut targets = HashMap::new();
        let (mut notes, mut links) = (vec![], vec![]);
        for doc in docs.iter().filter(|d| !d.facts.inbox) {
            for (folder, name) in [(true, &doc.path), (false, &doc.title)] {
                targets
                    .entry((folder, key(name)))
                    .and_modify(|item| *item = None)
                    .or_insert(Some(&doc.path));
            }
            if dest.is_none() {
                let mut choice = doc.choice();
                if !doc.facts.tags.is_empty() {
                    choice["tags"] = json!(doc.facts.tags)
                }
                notes.push(choice)
            }
        }
        for doc in docs.iter().filter(|d| !d.facts.inbox) {
            let mut seen = HashSet::new();
            for link in &doc.facts.links {
                let Some(name) = link["target"].as_str().map(str::trim) else {
                    continue;
                };
                let Some(Some(path)) = targets.get(&(
                    name.contains('/'),
                    key(name.strip_prefix("./").unwrap_or(name)),
                )) else {
                    continue;
                };
                if *path == &doc.path || !seen.insert(*path) {
                    continue;
                }
                if let Some(d) = dest {
                    if d == path.as_str() {
                        links.push(json!({"path":doc.path,"title":doc.title,"line":link["line"]}))
                    }
                } else {
                    links.push(json!({"from":doc.path,"to":path}))
                }
            }
        }
        if dest.is_some() {
            V::Array(links)
        } else {
            json!({"notes":notes,"links":links})
        }
    }
}

impl Engine {
    pub fn knowledge(&self, domain: &str, r: &Request) -> Result<V> {
        let s = self.session()?;
        let v = &s.vault;
        if domain == "knowledge" {
            if r.op == "backlinks" {
                return Ok(s.graph(Some(r.string(0)?)));
            }
            if r.op == "graph" {
                return Ok(s.graph(None));
            }
        }
        s.authorize(r.string(0)?)?;
        match (domain, r.op.as_str()) {
            ("knowledge", "properties") => Ok(s.properties()),
            ("properties", "views" | "change-view") => {
                let _guard = s.writing()?;
                let path = vault::checked_dir(&v.profile, "workspace-property-views")?
                    .join(format!("{}.json", v.key));
                let mut state = if path.try_exists()? {
                    let mut data: V = serde_json::from_slice(&vault::limited(&path, 1 << 20)?)?;
                    ensure!(data["version"] == 1, "自定义视图版本无法识别");
                    validate_views(&mut data)?;
                    data
                } else {
                    json!({"version":1,"activeId":null,"views":[]})
                };
                if r.op == "change-view" {
                    let a = r.value(1);
                    let index = state["views"]
                        .as_array()
                        .unwrap()
                        .iter()
                        .position(|v| v["id"] == a["id"]);
                    match a["kind"].as_str() {
                        Some("create") => {
                            let id = vault::id();
                            state["views"]
                                .as_array_mut()
                                .unwrap()
                                .push(json!({"id":id,"name":a["name"],"settings":a["settings"]}));
                            state["activeId"] = id.into()
                        }
                        Some("select") if a["id"].is_null() || index.is_some() => {
                            state["activeId"] = a["id"].clone()
                        }
                        Some(op) => {
                            let i = index.context("自定义视图已不存在")?;
                            match op {
                                "rename" => state["views"][i]["name"] = a["name"].clone(),
                                "update" => state["views"][i]["settings"] = a["settings"].clone(),
                                "delete" => {
                                    state["views"].as_array_mut().unwrap().remove(i);
                                }
                                _ => bail!("无效的自定义视图操作"),
                            }
                        }
                        None => bail!("视图操作不能为空"),
                    }
                    validate_views(&mut state)?;
                    ensure!(serde_json::to_vec(&state)?.len() <= 1 << 20, "视图配置太大");
                    vault::atomic_json(&path, &state)?;
                }
                Ok(json!({"activeId":state["activeId"],"views":state["views"]}))
            }
            ("knowledge", "snapshot") | ("base", "snapshot") => {
                let file = r.string(1)?;
                if domain == "base" {
                    ensure!(vault::ext(file) == "base", "无效的数据库路径");
                    let note = v.read(file)?;
                    ensure!(
                        note.as_ref().is_none_or(|n| n.text.len() <= 256 * 1024),
                        "数据库文件过大"
                    );
                    return Ok(json!({"note":note,"properties":s.properties()}));
                }
                ensure!(vault::ext(file) == "md", "属性仅用于笔记");
                v.protect(file)?;
                Ok(json!(v.read(file)?))
            }
            ("knowledge", "snapshot-batch") => {
                let _guard = s.writing()?;
                let files: Vec<String> = r.decode(1)?;
                ensure!(
                    (1..=200).contains(&files.len()) && files.iter().all(|f| vault::ext(f) == "md"),
                    "每次最多修改 200 篇笔记"
                );
                let mut current = vec![];
                for f in &files {
                    v.protect(f)?;
                    if v.resolve(f)?.try_exists()? {
                        current.push(f.as_str())
                    }
                }
                if !current.is_empty() {
                    v.snapshot("批量属性", &current, false)?;
                }
                Ok(V::Null)
            }
            ("knowledge", "commit") | ("base", "commit") => {
                let _guard = s.writing()?;
                let (file, expected, text) = (r.string(1)?, r.string(2)?, r.string(3)?);
                v.protect(file)?;
                let Some(before) = v.read(file)? else {
                    return Ok(false.into());
                };
                if before.revision != expected {
                    return Ok(false.into());
                }
                if domain == "base" {
                    ensure!(
                        vault::ext(file) == "base" && text.len() <= 256 * 1024,
                        "数据库文件超出上限"
                    );
                    let doc = serde_yaml_ng::from_str::<V>(text)?;
                    ensure!(
                        doc["views"].as_array().is_some_and(|a| !a.is_empty()),
                        "无效的数据库视图"
                    );
                } else {
                    ensure!(vault::ext(file) == "md", "属性仅用于笔记");
                    vault::properties::check_patch(&before.text, text, r.string(4)?)?;
                }
                let n = v.replace(file, text, expected)?;
                if domain == "knowledge" {
                    s.accept(file, &n)
                } else {
                    s.jobs.changed(vec![], true)
                }
                Ok(true.into())
            }
            _ => bail!("无效的知识库操作"),
        }
    }
}

fn valid(s: &V, max: usize) -> bool {
    s.as_str()
        .is_some_and(|x| !x.chars().any(char::is_control) && x.encode_utf16().count() <= max)
}
fn validate_views(state: &mut V) -> Result<()> {
    let views = state["views"].as_array_mut().context("视图配置无效")?;
    ensure!(views.len() <= 50, "最多可保存 50 个视图");
    let mut ids = HashSet::new();
    let mut names = HashSet::new();
    for v in views {
        let id = v["id"].as_str().context("无效的视图 ID")?;
        ensure!(
            uuid::Uuid::parse_str(id).is_ok() && ids.insert(id.to_owned()),
            "无效的视图 ID"
        );
        let n = v["name"].as_str().context("视图名称不能为空")?.trim();
        ensure!(
            !n.is_empty()
                && n != "默认视图"
                && valid(&json!(n), 60)
                && names.insert(dotmorn_index::fold(n)),
            "视图名为空、过长或已存在"
        );
        v["name"] = json!(n);
        let t = &mut v["settings"];
        let field = |x: &V| valid(x, 160) && x != "";
        ensure!(
            valid(&t["query"], 256)
                && valid(&t["field"], 160)
                && t["descending"].is_boolean()
                && (t["sortField"].is_null() || field(&t["sortField"])),
            "自定义视图配置无效"
        );
        if !t["columns"].is_null() {
            let cols = t["columns"].as_array_mut().context("显示列无效")?;
            ensure!(cols.len() <= 200 && cols.iter().all(field), "显示列无效");
            let mut unique = HashSet::new();
            cols.retain(|c| unique.insert(c.clone()));
        }
    }
    if state["activeId"].as_str().is_none_or(|s| !ids.contains(s)) {
        state["activeId"] = V::Null
    }
    Ok(())
}
