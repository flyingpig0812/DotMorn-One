//! A workspace lease is scoped to one canonical, explicitly authorised directory.
//! Long reads clone the session, mutations also hold its per-vault inter-process guard.
use super::*;
use std::{
    collections::{HashMap, VecDeque},
    sync::{
        atomic::{AtomicBool, Ordering},
        MutexGuard, RwLock,
    },
};
use vault::{
    assets, atomic_json, checked_dir, child, ext, files, id, limited, millis, segment, today, Vault,
};
pub(crate) fn lock<T>(m: &Mutex<T>) -> Result<MutexGuard<'_, T>> {
    m.lock().map_err(|_| anyhow!("操作异常，请重新打开笔记库"))
}
#[derive(Default)]
pub struct Workspace {
    pub(crate) current: RwLock<Option<Arc<Session>>>,
    switching: Mutex<()>,
}
pub struct Session {
    pub(crate) task_cursors: Mutex<VecDeque<crate::tasks::Cursor>>,
    pub transfer: Mutex<Option<vault::transfer::Plan>>,
    pub(crate) reminder_summary: Mutex<V>,
    sync: std::sync::OnceLock<dotmorn_sync::Service>,
    pub vault: Vault,
    pub jobs: Arc<dotmorn_index::Jobs>,
    pub statistics: dotmorn_storage::statistics::Statistics,
    pub id: String,
    pub inactive: AtomicBool,
    pub(crate) preferred_inbox: Mutex<Option<String>>,
    plan: Mutex<Option<files::Plan>>,
    batches: Mutex<HashMap<String, assets::Batch>>,
    media: Mutex<VecDeque<(String, String)>>,
    panes: Mutex<Vec<String>>,
}
impl Session {
    pub fn sync(&self) -> Result<&dotmorn_sync::Service> {
        let s = self
            .sync
            .get_or_init(|| dotmorn_sync::Service::new(&self.vault));
        self.check()?;
        Ok(s)
    }
    pub fn check(&self) -> Result<()> {
        ensure!(!self.inactive.load(Ordering::Acquire), "笔记库已关闭或切换");
        self.vault.check_root()
    }
    pub fn authorize(&self, root: &str) -> Result<()> {
        self.vault.check(root)?;
        self.check()
    }
    pub fn writing(&self) -> Result<fs::File> {
        self.check()?;
        let f = self.vault.write_lock()?;
        self.check()?;
        Ok(f)
    }
    pub fn take_pane(&self) -> Option<String> {
        let mut waiting = self.panes.lock().ok()?;
        if waiting.is_empty() {
            None
        } else {
            Some(waiting.remove(0))
        }
    }
    pub fn media_file(&self, key: &str) -> Result<(PathBuf, &'static str)> {
        self.check()?;
        let name = lock(&self.media)?
            .iter()
            .find(|(k, _)| k == key)
            .map(|x| x.1.clone())
            .context("预览已过期")?;
        Ok((
            self.vault.resolve(&name)?,
            assets::media_mime(&ext(&name)).context("不支持的媒体")?,
        ))
    }
    pub fn finish_assets(&self, key: &str, ask: &dyn Fn(String) -> bool) -> Result<V> {
        let batch = lock(&self.batches)?.remove(key).context("上传已取消")?;
        let _g = self.writing()?;
        batch.finish(&self.vault, ask)
    }
    fn layout_path(&self) -> Result<PathBuf> {
        Ok(checked_dir(&self.vault.profile, "workspace-sessions")?
            .join(format!("{}.json", self.vault.key)))
    }
    fn layout(&self) -> V {
        (|| -> Result<V> {
            let p = self.layout_path()?;
            ensure!(vault::plain(&fs::symlink_metadata(&p)?), "非法布局");
            let v: V = serde_json::from_slice(&limited(&p, 524288)?)?;
            ensure!(
                v["version"] == 1 && v["tabs"].is_array(),
                "布局不是当前版本"
            );
            Ok(v)
        })()
        .unwrap_or(V::Null)
    }
    pub fn describe(&self, session: V, entries: V) -> V {
        json!({"name":self.vault.root.file_name().unwrap_or_default().to_string_lossy(),"root":self.vault.root,"entries":entries,"session":session,"jobId":self.id})
    }
    fn stop(&self) {
        self.inactive.store(true, Ordering::Release);
        if let Some(sync) = self.sync.get() {
            sync.stop();
        }
        self.jobs.stop();
    }
}
impl Drop for Session {
    fn drop(&mut self) {
        self.stop()
    }
}
const RECENT: &str = "recent-vaults.json";
const LAST: &str = "workspace.json";
impl Engine {
    // Serialize the read/modify/write of the two session files across processes.
    // The per-vault lock is separate, so switching does not wait for indexing.
    fn workspace_lock(&self) -> Result<fs::File> {
        let path = self.profile.join("workspace-transition.lock");
        if path.try_exists()? {
            vault::regular(&path)?;
        }
        let f = fs::File::options()
            .create(true)
            .read(true)
            .write(true)
            .truncate(false)
            .open(&path)?;
        f.lock()?;
        Ok(f)
    }
    pub fn session(&self) -> Result<Arc<Session>> {
        let s = self
            .workspace
            .current
            .read()
            .map_err(|_| anyhow!("读取工作区失败"))?
            .clone()
            .context("请先打开笔记库")?;
        s.check()?;
        Ok(s)
    }
    pub fn recent(&self) -> Result<Vec<String>> {
        Ok(self
            .preference(RECENT, json!([]))?
            .as_array()
            .context("最近列表无效")?
            .iter()
            .filter_map(|v| {
                v.as_str()
                    .filter(|x| Path::new(x).is_absolute())
                    .map(String::from)
            })
            .take(15)
            .collect())
    }
    /// Called by native folder picker. IPC cannot supply an arbitrary absolute path.
    pub fn choose(&self, base: &Path, create: &V) -> Result<V> {
        let base = dunce::canonicalize(base)?;
        if create.is_null() {
            return self.open(&base);
        }
        let name = create["name"].as_str().context("缺少笔记库名称")?.trim();
        segment(name)?;
        let dir = base.join(name);
        ensure!(!dir.starts_with(&self.profile), "请选择应用配置以外的位置");
        fs::create_dir(&dir)?;
        let v = Vault::open(&dir, &self.profile)?;
        if create["sample"] == true {
            v.mkdirs("Templates")?;
            v.create("欢迎使用.md","# 欢迎使用 DotMorn One\n\n在这里编写 Markdown 笔记。打开 [[开始使用]] 查看示例。\n")?;
            v.create(
                "开始使用.md",
                "# 开始使用\n\n- [ ] 创建自己的笔记\n- [ ] 打开今日笔记\n\n#入门\n",
            )?;
            v.create("Templates/日记.md", "# {{date}}\n\n## 今日计划\n\n- [ ] \n")?;
        }
        self.open(&dir)
    }
    pub fn open(&self, root: &Path) -> Result<V> {
        let _change = lock(&self.workspace.switching)?;
        let _profile_guard = self.workspace_lock()?;
        let mut vault = Vault::open(root, &self.profile)?;
        let statistics = dotmorn_storage::statistics::Statistics::attach(&mut vault);
        let mut recent = self.recent()?;
        recent.retain(|p| p != vault.root_str());
        recent.insert(0, vault.root_str().into());
        recent.truncate(15);
        let id = id();
        let jobs = dotmorn_index::Jobs::new(&vault, &id, self.notify.clone())?;
        let s = Arc::new(Session {
            vault,
            id,
            jobs,
            statistics,
            task_cursors: Mutex::default(),
            transfer: Mutex::default(),
            reminder_summary: Mutex::new(V::Null),
            sync: Default::default(),
            inactive: AtomicBool::new(false),
            preferred_inbox: Mutex::default(),
            plan: Mutex::default(),
            batches: Mutex::default(),
            media: Mutex::default(),
            panes: Mutex::default(),
        });
        let view = s.describe(s.layout(), json!([]));
        s.jobs.start()?;
        self.configure(RECENT, &json!(recent))?;
        self.configure(LAST, &json!({"root":s.vault.root}))?;
        if let Some(old) = self
            .workspace
            .current
            .write()
            .map_err(|_| anyhow!("切换工作区失败"))?
            .replace(s.clone())
        {
            old.stop()
        }
        Ok(view)
    }
    pub fn close(&self, uid: &str, remove: bool) -> Result<()> {
        let _change = lock(&self.workspace.switching)?;
        let _profile_guard = self.workspace_lock()?;
        let mut current = self
            .workspace
            .current
            .write()
            .map_err(|_| anyhow!("关闭工作区失败"))?;
        let s = current.as_ref().context("笔记库已关闭")?;
        ensure!(uid == s.id, "库已切换");
        if remove {
            let mut recent = self.recent()?;
            recent.retain(|p| p != s.vault.root_str());
            self.configure(RECENT, &json!(recent))?;
        }
        self.configure(LAST, &json!({}))?;
        s.stop();
        *current = None;
        Ok(())
    }
    pub fn work(&self, d: &str, r: &Request) -> Result<V> {
        let op = r.op.as_str();
        let a = r.value(0);
        let b = r.value(1);
        let c = r.value(2);
        let arg = |i| r.value(i).as_str().unwrap_or_default();
        match (d, op) {
            ("vault", "restore") => {
                let conf = self.preference(LAST, V::Null)?;
                let Some(p) = conf["root"].as_str() else {
                    return Ok(V::Null);
                };
                if !Path::new(p).is_absolute() || !Path::new(p).is_dir() {
                    return Ok(V::Null);
                }
                return self.open(Path::new(p));
            }
            ("work", "unavailable") => {
                return Ok(json!(self
                    .recent()?
                    .iter()
                    .filter(|p| !Path::new(p).is_dir())
                    .collect::<Vec<_>>()))
            }
            ("work", "recentVaults") => {
                let _change = lock(&self.workspace.switching)?;
                let _profile_guard = self.workspace_lock()?;
                let mut recent = self.recent()?;
                if let Some(p) = a.as_str() {
                    ensure!(
                        !self.session().is_ok_and(|s| s.vault.root_str() == p),
                        "请先关闭当前库"
                    );
                    recent.retain(|v| v != p);
                    self.configure(RECENT, &json!(recent))?;
                }
                return Ok(json!(recent));
            }
            ("work", "openRecent") => {
                let root = r.string(0)?;
                ensure!(
                    self.recent()?.iter().any(|p| p == root),
                    "请通过文件夹选择器授权目录"
                );
                ensure!(
                    dunce::canonicalize(root)? == Path::new(root),
                    "目录指向已变化，请重新选择"
                );
                return self.open(Path::new(root));
            }
            ("work", "closeLibrary") => {
                self.close(r.string(0)?, b == true)?;
                return Ok(V::Null);
            }
            _ => {}
        }
        let s = self.session()?;
        let v = &s.vault;
        match (d, op) {
            ("vault", "save") => v.check(r.string(3)?)?,
            ("vault", "save-session") | ("base", "create") | ("drafts", _) | ("layout", "load") => {
                v.check(r.string(0)?)?
            }
            ("files", x)
                if !matches!(
                    x,
                    "assetChunk" | "cancelAssets" | "finishAssets" | "open-attachment"
                ) =>
            {
                v.check(r.string(0)?)?
            }
            ("work", "fileDates" | "reservePane" | "fileTool" | "backups") => {
                v.check(r.string(0)?)?
            }
            _ => {}
        }
        let _guard = if matches!(
            (d, op),
            (
                "vault",
                "save" | "save-session" | "today" | "create" | "create-canvas"
            ) | (
                "files",
                "folder" | "move" | "trash" | "purge-trash" | "restore-trash"
            ) | ("base", "create")
                | ("drafts", "write" | "clear" | "resolve")
                | ("work", "fileTool")
        ) || (d == "work"
            && op == "backups"
            && !matches!(
                b["kind"].as_str(),
                Some("list" | "compare" | "preview-retention")
            )) {
            Some(s.writing()?)
        } else {
            None
        };
        let result = match (d, op) {
            ("vault", "list") => json!(s.jobs.list()?),
            ("vault", "read") => json!(v.read(r.string(0)?)?),
            ("vault", "save-session") => {
                ensure!(b.is_object() && b["tabs"].is_array(), "无效的工作区布局");
                let mut record = b.clone();
                record["version"] = json!(1);
                ensure!(
                    serde_json::to_vec(&record)?.len() <= 524288,
                    "工作区标签过多"
                );
                atomic_json(&s.layout_path()?, &record)?;
                V::Null
            }
            ("layout", "load") => s.describe(b.clone(), json!(v.tree("")?)),
            ("vault", "create" | "create-canvas" | "today") | ("base", "create") => {
                create(v, d, r)?
            }
            ("vault", "save") => {
                let file = r.string(0)?;
                let text = r.string(1)?;
                let rev = r.string(2)?;
                ensure!(
                    matches!(ext(file).as_str(), "md" | "canvas"),
                    "仅可保存笔记或白板"
                );
                v.protect(file)?;
                let current = v.read(file)?;
                if current.as_ref().is_none_or(|n| n.revision != rev) {
                    return Ok(json!({"ok":false,"current":current}));
                }
                if ext(file) == "canvas" {
                    let doc: V = serde_json::from_str(text)?;
                    ensure!(
                        doc["nodes"].is_array() && doc["edges"].is_array(),
                        "白板格式无效"
                    )
                }
                match v.replace(file, text, rev) {
                    Ok(note) => {
                        s.jobs.record(file, &note);
                        json!({"ok":true,"note":note})
                    }
                    Err(e) => {
                        let current = v.read(file)?;
                        if current.as_ref().is_some_and(|n| n.revision == rev) {
                            return Err(e);
                        }
                        json!({"ok":false,"current":current})
                    }
                }
            }
            ("vault", "image") => v.image(r.string(0)?, r.string(1)?)?,
            ("drafts", _) => v.drafts(op, b, arg(2))?,
            ("work", "backups") => v.backups(b)?,
            ("work", "fileTool") if c == "duplicate" => json!(v.duplicate(r.string(1)?)?),
            ("work", "fileDates") => {
                let mut dates = serde_json::Map::new();
                for f in v.files()? {
                    if let Ok(m) = v.resolve(&f)?.metadata() {
                        dates.insert(
                            f,
                            json!([
                                m.created().map(millis).unwrap_or_default(),
                                m.modified().map(millis).unwrap_or_default()
                            ]),
                        );
                    }
                }
                V::Object(dates)
            }
            ("work", "reservePane") => {
                let key = id();
                let mut waiting = lock(&s.panes)?;
                ensure!(waiting.len() < 16, "待打开窗口过多");
                waiting.push(key.clone());
                json!(key)
            }
            ("work", "dropPane") => {
                lock(&s.panes)?.retain(|i| a != i);
                V::Null
            }
            ("files", "folder") => {
                let p = child(r.string(1)?, r.string(2)?)?;
                fs::create_dir(v.resolve(&p)?)?;
                V::Null
            }
            ("files", "preview-move") => {
                let plan = v.preview_move(r.decode(1)?)?;
                let result = plan.preview.clone();
                *lock(&s.plan)? = Some(plan);
                result
            }
            ("files", "move") => v.apply_move(
                lock(&s.plan)?.take().context("移动预览已失效")?,
                r.string(1)?,
            )?,
            ("files", "trash") => {
                v.trash(r.string(1)?)?;
                V::Null
            }
            ("files", "list-trash") => v.list_trash()?,
            ("files", "purge-trash") => {
                v.purge(b)?;
                V::Null
            }
            ("files", "restore-trash") => json!(v.restore_trash(r.string(1)?, arg(2))?),
            ("files", "beginAssets") => {
                let mut map = lock(&s.batches)?;
                ensure!(map.len() < 8, "同时上传的附件批次过多");
                let key = id();
                map.insert(
                    key.clone(),
                    assets::Batch::new(
                        v,
                        r.string(1)?,
                        r.decode(2)?,
                        r.string(3)?,
                        r.value(4).clone(),
                    )?,
                );
                json!(key)
            }
            ("files", "assetChunk") => {
                lock(&s.batches)?
                    .get(r.string(0)?)
                    .context("上传会话无效")?
                    .append(r.decode(1)?, r.string(2)?)?;
                V::Null
            }
            ("files", "cancelAssets") => {
                lock(&s.batches)?.remove(r.string(0)?);
                V::Null
            }
            ("files", "assetView") => {
                let name = r.string(1)?;
                let mut value = v.preview_asset(name, c == true)?;
                if c != true && assets::media_mime(&ext(name)).is_some() {
                    let key = id();
                    let mut map = lock(&s.media)?;
                    if map.len() >= 256 {
                        map.pop_front();
                    }
                    map.push_back((key.clone(), name.into()));
                    let prefix = if cfg!(any(windows, target_os = "android")) {
                        "http://dt-media.localhost/"
                    } else {
                        "dt-media://localhost/"
                    };
                    value["url"] = json!(format!("{prefix}{key}"));
                }
                value
            }
            ("files", "pdf") => {
                let f = r.string(1)?;
                ensure!(ext(f) == "pdf", "请选择 PDF");
                json!(assets::as_base64(&limited(
                    &v.resolve(f)?,
                    64 * assets::MIB
                )?))
            }
            _ => bail!("不支持的文件操作 {d}/{op}"),
        };
        if _guard.is_some()
            && !matches!(
                (d, op),
                ("drafts", "write" | "clear") | ("vault", "save-session")
            )
        {
            if op == "move" {
                if let (Some(from), Some(to)) = (result["from"].as_str(), result["to"].as_str()) {
                    s.statistics.moved(from, to)
                }
            }
            if op != "save" {
                if matches!(op, "create" | "today") {
                    if let Some(path) = result["path"].as_str() {
                        s.jobs.record(path, &v.required(path)?)
                    }
                }
                s.jobs.changed(vec![], true);
            }
            (self.notify)("sync:saved", vec![json!(v.root)]);
        }
        Ok(result)
    }
}
fn create(v: &Vault, d: &str, r: &Request) -> Result<V> {
    let arg = |i| r.value(i).as_str().unwrap_or_default();
    let date = today();
    let (name,folder,suffix,template,mut text)=match(d,r.op.as_str()){
        ("base","create")=>(r.string(1)?,arg(2),"base","","filters: 'file.ext == \"md\"'\nviews:\n  - type: table\n    name: 表格\n    order:\n      - file.name\n".into()),
        (_,"create-canvas")=>(r.string(0)?,arg(2),"canvas","",r.value(1).as_str().unwrap_or("{\"nodes\":[],\"edges\":[]}").to_string()),
        (_,"today")=>{
            v.mkdirs("Daily")?;
            let file=format!("Daily/{date}.md");
            if let Some(n)=v.read(&file)?{return Ok(json!({"path":file,"note":n}))}
            (date.as_str(),"Daily","md",arg(0),format!("# {date}\n"))
        }
        _=>(r.string(0)?,arg(3),"md",arg(2),arg(1).to_string())
    };
    let name = name.trim();
    segment(name)?;
    let title = if ext(name) == suffix {
        vault::stem(name)
    } else {
        name
    };
    segment(title)?;
    let file = child(folder, &format!("{title}.{suffix}"))?;
    if !template.is_empty() {
        ensure!(vault::template(template), "请选择 Templates 中的模板");
        text = v
            .required(template)?
            .text
            .replace("{{date}}", &date)
            .replace("{{title}}", title);
    }
    let n = v.create(&file, &text)?;
    Ok(json!({"path":file,"note":n}))
}
