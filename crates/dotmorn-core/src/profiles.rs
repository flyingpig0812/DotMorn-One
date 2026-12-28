//! Profile migration is an explicit, offline COPY into a new generation.
//! No read or write operations are performed on vault content. Switching the
//! pointer takes effect at next start, keeping every prior generation intact.
use super::*;
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::{
    collections::{BTreeMap, HashMap},
    io::{Read, Write},
};
use vault::{atomic_json, checked_dir, id, plain, regular, revision, segment, strict_json};
const BRANDS: [&str; 4] = ["MyNode", "DotTask", "DotMorn One", "dotmorn-one"];
const POINTER: &str = "profile-selection.json";
const GENERATIONS: &str = "profile-copies";
const MAX_FILES: usize = 200000;
const MAX_BYTES: u64 = 32 * 1024 * 1024 * 1024;
const SINGLE: [&str; 10] = [
    "appearance.json",
    "save-settings.json",
    "quick-add.json",
    "recent-vaults.json",
    "workspace.json",
    "tray.json",
    "frames.json",
    "network.json",
    "updates/state.json",
    "preferences.json",
];
fn hex(s: &str) -> bool {
    s.len() == 64 && s.bytes().all(|b| b.is_ascii_hexdigit())
}
fn dir(p: &Path) -> Result<()> {
    let m = fs::symlink_metadata(p)?;
    ensure!(
        plain(&m) && m.is_dir() && dunce::canonicalize(p)? == p,
        "配置目录不是独立的本地目录"
    );
    Ok(())
}
fn safe_file(root: &Path, rel: &str) -> Result<PathBuf> {
    let p = root.join(rel);
    dir(p.parent().context("无效的配置路径")?)?;
    regular(&p)?;
    ensure!(dunce::canonicalize(&p)? == p, "配置文件路径已变化");
    Ok(p)
}
fn uuid(name: &str) -> bool {
    uuid::Uuid::parse_str(name).is_ok_and(|v| v.to_string() == name)
}
#[derive(Default, Serialize, Deserialize, Clone, PartialEq, Debug)]
struct Selection {
    current: String,
    previous: String,
}
impl Selection {
    fn read(root: &Path) -> Result<Self> {
        let p = root.join(POINTER);
        if !p.try_exists()? {
            return Ok(Self::default());
        }
        let s: Self = serde_json::from_value(strict_json(&p)?)?;
        ensure!(
            [&s.current, &s.previous]
                .iter()
                .all(|s| s.is_empty() || uuid(s)),
            "配置选择记录无效"
        );
        Ok(s)
    }
    fn folder(&self, root: &Path) -> Result<PathBuf> {
        if self.current.is_empty() {
            return Ok(root.to_owned());
        }
        let base = root.join(GENERATIONS);
        dir(&base)?;
        let p = base.join(&self.current);
        dir(&p)?;
        let marker = strict_json(&p.join("migration.json"))?;
        ensure!(
            marker["schema"] == 1 && marker["id"] == self.current,
            "迁移记录不完整"
        );
        Ok(p)
    }
}
#[derive(Serialize, Debug, PartialEq)]
struct Item {
    source: String,
    dest: String,
    bytes: u64,
    sha: String,
}
#[derive(Serialize)]
struct Plan {
    source: String,
    files: Vec<Item>,
    bytes: u64,
    counts: BTreeMap<&'static str, usize>,
    skipped: usize,
    last: Option<String>,
    token: String,
}
impl Plan {
    fn describe(&self) -> V {
        json!({"source":self.source,"token":self.token,"count":self.files.len(),"bytes":self.bytes,
            "last":self.last,"groups":self.counts,"skipped":self.skipped})
    }
}
fn stream(input: &Path, out: &mut impl Write) -> Result<(u64, String)> {
    let mut reader = fs::File::open(input)?;
    let mut hash = Sha256::new();
    let mut total = 0;
    let mut buf = vec![0u8; 131072];
    loop {
        let n = reader.read(&mut buf)?;
        if n == 0 {
            break;
        }
        total += n as u64;
        ensure!(total <= MAX_BYTES, "单个迁移文件过大");
        hash.update(&buf[..n]);
        out.write_all(&buf[..n])?;
    }
    let digest = hash.finalize().iter().map(|b| format!("{b:02x}")).collect();
    Ok((total, digest))
}
fn translate(file: &str, data: &mut V) -> Result<()> {
    match file {
        "appearance.json" => ensure!(
            matches!(data["theme"].as_str(), Some("dark" | "light" | "lavender")),
            "未知的主题设置"
        ),
        "tray.json" => {
            data["startup"] = false.into();
            data["quiet"] = false.into();
        }
        "workspace.json" => {
            if let Some(path) = data.get("root").and_then(V::as_str) {
                ensure!(Path::new(path).is_absolute(), "笔记库路径无效")
            }
        }
        "recent-vaults.json" => ensure!(
            data.as_array().is_some_and(|a| a
                .iter()
                .all(|p| p.as_str().is_some_and(|v| Path::new(v).is_absolute()))),
            "最近笔记库列表无效"
        ),
        "network.json" => {
            let parsed: dotmorn_sync::network::Network = serde_json::from_value(data.clone())?;
            *data = json!(parsed.checked()?)
        }
        "updates/state.json" => {
            let p = &data["prefs"];
            *data = json!({"prefs":{"mode":if p["mode"]=="manual"{"manual"}else{"automatic"},"frequency":match p["frequency"].as_str(){Some("launch")=>"launch",Some("weekly")=>"weekly",_=>"daily"},
                "channel":if p["channel"]=="preview"{"preview"}else{"stable"},"backup":p["backup"]!=false,"restart":p["restart"]!=false}});
        }
        s if s.starts_with("local-history/") && s.ends_with("/settings.json") => {
            data["auto"] = false.into();
            data["directory"] = json!("");
            data["failure"] = json!("");
        }
        s if s.starts_with("scan-settings/") => {
            serde_json::from_value::<dotmorn_index::Preferences>(data.clone())?.validate()?;
        }
        _ => {}
    }
    Ok(())
}
fn valid_target(f: &str) -> bool {
    if f.is_empty() || f.starts_with("//") || f.starts_with("\\\\") {
        return false;
    }
    let p = Path::new(f);
    p.is_absolute() && p.parent().is_some()
}
fn plan(base: &Path, name: &str) -> Result<Plan> {
    ensure!(BRANDS.contains(&name), "只能迁移已识别的旧版本");
    let source = base.join(name);
    dir(&source)?;
    let mut p = Plan {
        source: name.to_owned(),
        files: vec![],
        bytes: 0,
        counts: Default::default(),
        last: None,
        skipped: 0,
        token: String::new(),
    };
    let mut add = |rel: &str, dest: &str, category: &'static str| -> Result<()> {
        let path = safe_file(&source, rel)?;
        let before = fs::metadata(&path)?;
        ensure!(
            p.bytes + before.len() <= MAX_BYTES && p.files.len() < MAX_FILES,
            "配置规模超出单次迁移上限"
        );
        let (bytes, sha) = stream(&path, &mut std::io::sink())?;
        ensure!(
            bytes == before.len() && before.modified()? == fs::metadata(&path)?.modified()?,
            "源文件正在被修改，请关闭旧版再试"
        );
        if let Some(hash) = rel.rsplit('/').next().and_then(|f| f.strip_suffix(".blob")) {
            ensure!(sha == hash, "本地历史内容校验失败")
        }
        if rel.ends_with(".json") || rel.ends_with(".pending") || rel.ends_with(".ready") {
            let mut data = strict_json(&path).with_context(|| format!("旧配置无法读取：{rel}"))?;
            ensure!(
                data.is_object() || rel == "recent-vaults.json",
                "格式不正确：{rel}"
            );
            translate(rel, &mut data)?;
        }
        p.bytes += bytes;
        *p.counts.entry(category).or_default() += 1;
        p.files.push(Item {
            source: rel.into(),
            dest: dest.into(),
            bytes,
            sha,
        });
        Ok(())
    };
    let mut map = HashMap::new();
    for rel in SINGLE {
        if !source.join(rel).try_exists()? {
            continue;
        }
        let dest = if rel == "updates/state.json" {
            "updates-tauri/state.json"
        } else {
            rel
        };
        add(rel, dest, "全局配置")?;
        if !matches!(rel, "workspace.json" | "recent-vaults.json") {
            continue;
        }
        let v = strict_json(&source.join(rel))?;
        let paths: Vec<_> = if rel == "workspace.json" {
            v["root"].as_str().into_iter().collect()
        } else {
            v.as_array().unwrap().iter().filter_map(V::as_str).collect()
        };
        for s in paths {
            ensure!(
                valid_target(s),
                "不支持自动迁移此笔记库，请使用旧版偏好导出功能"
            );
            if rel == "workspace.json" {
                p.last = Some(s.into());
            }
            map.insert(
                revision(s.as_bytes()),
                revision(
                    (if cfg!(windows) {
                        s.to_lowercase()
                    } else {
                        s.to_owned()
                    })
                    .as_bytes(),
                ),
            );
        }
    }
    for (category, label) in [
        ("workspace-sessions", "工作区布局"),
        ("workspace-property-views", "属性视图"),
        ("workspace-task-reminders", "提醒"),
        ("scan-settings", "扫描偏好"),
    ] {
        let folder = source.join(category);
        if !folder.try_exists()? {
            continue;
        }
        dir(&folder)?;
        for e in fs::read_dir(folder)? {
            let file = e?
                .file_name()
                .into_string()
                .map_err(|_| anyhow!("配置文件名无效"))?;
            let Some(key) = file.strip_suffix(".json").filter(|h| hex(h)) else {
                p.skipped += 1;
                continue;
            };
            let rel = format!("{category}/{file}");
            if category == "scan-settings" {
                let Some(target) = map.get(key) else {
                    p.skipped += 1;
                    continue;
                };
                add(&rel, &format!("index-prefs/{target}/settings.json"), label)?;
            } else {
                add(&rel, &rel, label)?
            }
        }
    }
    for (category, label) in [
        ("drafts", "草稿"),
        ("local-history", "本地历史"),
        ("statistics", "统计事件"),
    ] {
        let top = source.join(category);
        if !top.try_exists()? {
            continue;
        }
        dir(&top)?;
        for e in fs::read_dir(&top)? {
            let e = e?;
            let k = e.file_name().to_string_lossy().into_owned();
            if !hex(&k) {
                p.skipped += 1;
                continue;
            }
            let sub = e.path();
            dir(&sub)?;
            for f in fs::read_dir(&sub)? {
                let file = f?.file_name().to_string_lossy().into_owned();
                let keep = match category {
                    "drafts" => file.ends_with(".json"),
                    "local-history" => {
                        file == "settings.json"
                            || file.strip_suffix(".blob").is_some_and(hex)
                            || file.ends_with(".json") && file.starts_with(['b', 'h'])
                    }
                    _ => {
                        matches!(
                            file.as_str(),
                            "statistics.sqlite"
                                | "statistics.sqlite-wal"
                                | "statistics.sqlite-journal"
                        ) || file.ends_with(".pending")
                            || file.ends_with(".ready")
                    }
                };
                if !keep {
                    p.skipped += 1;
                    continue;
                }
                segment(&file)?;
                let rel = format!("{category}/{k}/{file}");
                add(&rel, &rel, label)?;
            }
        }
    }
    ensure!(!p.files.is_empty(), "没有可迁移的配置");
    p.files.sort_by(|a, b| a.dest.cmp(&b.dest));
    ensure!(
        p.files.windows(2).all(|p| p[0].dest != p[1].dest),
        "迁移目标重复，请检查配置"
    );
    p.token = revision(&serde_json::to_vec(&(&p.source, &p.files))?);
    Ok(p)
}
fn copy(base: &Path, staging: &Path, p: &Plan) -> Result<()> {
    let root = base.join(&p.source);
    for item in &p.files {
        let input = safe_file(&root, &item.source)?;
        let mut location = staging.to_path_buf();
        let mut components = item.dest.split('/').peekable();
        while let Some(part) = components.next() {
            segment(part)?;
            if components.peek().is_some() {
                location = checked_dir(&location, part)?
            } else {
                location.push(part)
            }
        }
        let mut out = fs::File::create_new(&location)?;
        let (n, sha) = stream(&input, &mut out)?;
        out.sync_all()?;
        drop(out);
        ensure!(
            n == item.bytes
                && sha == item.sha
                && stream(&location, &mut std::io::sink())?.1 == item.sha,
            "文件已变化或复制结果不一致"
        );
        if item.source.ends_with(".json") {
            let mut data = strict_json(&location)?;
            let old = data.clone();
            translate(&item.source, &mut data)?;
            if data != old {
                atomic_json(&location, &data)?;
            }
        }
    }
    // Validate only the staged copy, never open the old application's database.
    for f in &p.files {
        if f.dest.ends_with("statistics.sqlite") {
            let path = staging.join(&f.dest);
            let db = rusqlite::Connection::open_with_flags(
                path,
                rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY,
            )?;
            let version: i64 = db.pragma_query_value(None, "user_version", |r| r.get(0))?;
            ensure!(version == 1, "统计文件版本不兼容，原文件已保留");
            let health: String = db.pragma_query_value(None, "quick_check", |r| r.get(0))?;
            ensure!(health == "ok", "统计数据库检查失败，已停止迁移");
            db.prepare("SELECT id,task,day,at,revoked FROM events LIMIT 0")?;
        }
    }
    ensure!(
        plan(base, &p.source)?.token == p.token,
        "迁移时源配置发生变化，请重新预览"
    );
    Ok(())
}
pub struct Profiles {
    root: PathBuf,
    legacy: PathBuf,
    active: Selection,
    guard: Mutex<()>,
    pub warning: bool,
}
impl Profiles {
    pub fn new(root: &Path, legacy: &Path) -> Result<Self> {
        fs::create_dir_all(root)?;
        let root = dunce::canonicalize(root)?;
        let legacy = if legacy.try_exists()? {
            dunce::canonicalize(legacy)?
        } else {
            legacy.to_owned()
        };
        let selected = Selection::read(&root).and_then(|s| {
            s.folder(&root)?;
            Ok(s)
        });
        let warning = selected.is_err();
        Ok(Self {
            root,
            legacy,
            active: selected.unwrap_or_default(),
            guard: Mutex::new(()),
            warning,
        })
    }
    pub fn current(&self) -> Result<PathBuf> {
        self.active.folder(&self.root)
    }
    pub fn id(&self) -> &str {
        &self.active.current
    }
    fn info(&self) -> Result<V> {
        let rows = BRANDS
            .iter()
            .filter(|name| {
                let p = self.legacy.join(name);
                p != self.root
                    && dir(&p).is_ok()
                    && (SINGLE.iter().any(|f| p.join(f).is_file())
                        || [
                            "statistics",
                            "drafts",
                            "local-history",
                            "workspace-sessions",
                        ]
                        .iter()
                        .any(|d| p.join(d).is_dir()))
            })
            .collect::<Vec<_>>();
        let saved = Selection::read(&self.root).unwrap_or_default();
        let pending = if self.warning {
            false
        } else {
            self.active != saved
        };
        let source = if self.id().is_empty() {
            V::Null
        } else {
            strict_json(&self.current()?.join("migration.json"))?["source"].clone()
        };
        Ok(
            json!({"brands":rows,"active":self.id(),"source":source,"pending":pending,
            "rollback":self.active.current!=self.active.previous,"warning":self.warning}),
        )
    }
    pub fn request(&self, op: &str, input: &V) -> Result<V> {
        let _guard = self.guard.lock().map_err(|_| anyhow!("配置迁移繁忙"))?;
        if op == "status" {
            return self.info();
        }
        ensure!(
            !self.warning,
            "配置选择记录无法验证，已回到默认配置，未覆盖原记录"
        );
        let name = || input["source"].as_str().context("请选择旧版配置");
        if op == "preview" {
            return Ok(plan(&self.legacy, name()?)?.describe());
        }
        ensure!(input["confirmed"] == true, "请确认已退出旧版并保留笔记备份");
        let pointer = self.root.join(POINTER);
        let saved = Selection::read(&self.root)?;
        if op == "cancel" {
            ensure!(saved != self.active, "没有待生效的切换");
            atomic_json(&pointer, &json!(self.active))?;
            return self.info();
        }
        ensure!(saved == self.active, "已经安排切换，请先完全退出并重启应用");
        let next = match op {
            "rollback" => {
                ensure!(saved.previous != saved.current, "没有上一个配置副本");
                let target = Selection {
                    current: saved.previous,
                    previous: saved.current,
                };
                target.folder(&self.root)?;
                target
            }
            "copy" => {
                let p = plan(&self.legacy, name()?)?;
                ensure!(input["token"] == p.token, "预览已失效，请重新检测旧版数据");
                let base = checked_dir(&self.root, GENERATIONS)?;
                let id = id();
                let stage = tempfile::Builder::new()
                    .prefix("migration-")
                    .tempdir_in(&base)?;
                copy(&self.legacy, stage.path(), &p)?;
                let mut marker = p.describe();
                marker["schema"] = json!(1);
                marker["id"] = json!(id);
                marker["created"] = json!(vault::now());
                atomic_json(&stage.path().join("migration.json"), &marker)?;
                fs::rename(stage.path(), base.join(&id))?;
                Selection {
                    current: id,
                    previous: saved.current,
                }
            }
            _ => bail!("未知配置迁移操作"),
        };
        next.folder(&self.root)?;
        atomic_json(&pointer, &json!(next))?;
        self.info()
    }
}
