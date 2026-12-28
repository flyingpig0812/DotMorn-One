//! One scheduler per opened library. Searches never hold the write lock during I/O.
use anyhow::{anyhow, bail, ensure, Context, Result};
pub use dotmorn_storage::cache;
use dotmorn_vault::{self as vault, Entry, Vault};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value as V};
use std::{
    collections::{HashMap, HashSet, VecDeque},
    sync::{
        atomic::{AtomicBool, AtomicU64, Ordering},
        Arc, Condvar, Mutex, MutexGuard, RwLock, RwLockReadGuard, RwLockWriteGuard,
    },
    thread,
    time::{Duration, Instant},
};
mod model;
mod rules;
mod worker;
pub use model::{fold, Catalog, Doc, Facts};
pub use rules::Preferences;
pub type Notify = Arc<dyn Fn(&str, Vec<V>) + Send + Sync>;
fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}
fn read<T>(m: &RwLock<T>) -> RwLockReadGuard<'_, T> {
    m.read().unwrap_or_else(|e| e.into_inner())
}
fn write<T>(m: &RwLock<T>) -> RwLockWriteGuard<'_, T> {
    m.write().unwrap_or_else(|e| e.into_inner())
}
#[derive(Clone, Serialize)]
struct Branch {
    parent: String,
    items: Vec<Entry>,
}
#[derive(Clone, Serialize, Debug)]
pub struct Progress {
    pub id: String,
    pub root: String,
    pub phase: String,
    pub state: String,
    pub excluded: usize,
    pub reused: usize,
    pub found: usize,
    pub folders: usize,
    pub total: usize,
    pub done: usize,
    pub current: String,
    pub started: i64,
    pub elapsed: i64,
    pub errors: Vec<String>,
    pub failures: usize,
    pub mode: String,
    pub storage: String,
    pub bytes: u64,
    pub version: u64,
}
impl Progress {
    fn new(id: &str, v: &Vault, p: &Preferences, version: u64) -> Self {
        Self {
            id: id.into(),
            root: v.root_str().into(),
            phase: "扫描目录".into(),
            state: "进行中".into(),
            mode: p.mode.clone(),
            excluded: 0,
            reused: 0,
            found: 0,
            folders: 0,
            total: 0,
            done: 0,
            current: String::new(),
            started: vault::now(),
            elapsed: 0,
            errors: vec![],
            failures: 0,
            storage: if p.persistent {
                "等待初始化"
            } else {
                "内存检索"
            }
            .into(),
            bytes: 0,
            version,
        }
    }
    fn error(&mut self, why: String) {
        self.failures += 1;
        if self.errors.len() < 100 {
            self.errors.push(why)
        }
    }
}
struct State {
    job: Progress,
    prefs: Preferences,
    branches: Vec<Arc<Branch>>,
    base: u64,
    pending: bool,
    rebuild: bool,
    clear: bool,
    clearing: Option<std::sync::mpsc::Sender<std::result::Result<(), String>>>,
    dirty: Option<Instant>,
    changed: HashSet<String>,
    full: bool,
    priority: Option<String>,
    last_emit: Instant,
}
pub struct Jobs {
    pub v: Vault,
    pub id: String,
    pub catalog: Catalog,
    pub notify: Notify,
    state: Mutex<State>,
    cond: Condvar,
    closed: AtomicBool,
    serial: AtomicU64,
    persistent: AtomicBool,
}
impl Jobs {
    pub fn new(v: &Vault, id: &str, notify: Notify) -> Result<Arc<Self>> {
        let prefs = Preferences::load(v)?;
        let job = Progress::new(id, v, &prefs, 0);
        let st = State {
            job,
            prefs,
            branches: vec![],
            base: 0,
            pending: true,
            rebuild: false,
            clear: false,
            clearing: None,
            priority: None,
            dirty: None,
            changed: HashSet::new(),
            full: false,
            last_emit: Instant::now(),
        };
        Ok(Arc::new(Self {
            v: v.clone(),
            id: id.into(),
            catalog: Default::default(),
            notify,
            state: Mutex::new(st),
            cond: Condvar::new(),
            closed: AtomicBool::new(false),
            serial: AtomicU64::new(1),
            persistent: AtomicBool::new(false),
        }))
    }
    pub fn start(self: &Arc<Self>) -> Result<()> {
        let worker = Arc::clone(self);
        thread::Builder::new()
            .name("dotmorn-library".into())
            .spawn(move || worker.run())?;
        Ok(())
    }
    pub fn stop(&self) {
        self.closed.store(true, Ordering::Release);
        self.serial.fetch_add(1, Ordering::SeqCst);
        self.cancel_query();
        self.cond.notify_all()
    }
    pub fn cancel_query(&self) {
        self.catalog.search.fetch_add(1, Ordering::SeqCst);
    }
    pub fn progress(&self) -> Progress {
        let mut p = lock(&self.state).job.clone();
        if p.state == "进行中" {
            p.elapsed = vault::now() - p.started
        }
        p
    }
    pub fn snapshot(&self, version: u64, delta: bool) -> V {
        let (mut job, base, parts, reset) = {
            let st = lock(&self.state);
            let reset = version <= st.base;
            let start = if reset {
                0
            } else {
                (version - st.base) as usize
            };
            let branches = if version >= st.job.version {
                None
            } else {
                Some(st.branches.get(start..).unwrap_or(&[]).to_vec())
            };
            (st.job.clone(), st.base, branches, reset)
        };
        if job.state == "进行中" {
            job.elapsed = vault::now() - job.started
        }
        let mut value = json!({"job":job,"cache":cache::dir(&self.v)});
        if let Some(parts) = parts {
            if delta {
                value["branches"] = json!(parts.iter().map(Arc::as_ref).collect::<Vec<_>>());
                value["reset"] = json!(reset);
                value["base"] = json!(base);
            } else {
                value["entries"] = json!(self.tree())
            }
        }
        value
    }
    pub fn tree(&self) -> Vec<Entry> {
        let branches = lock(&self.state).branches.clone();
        let mut folders = HashMap::<String, Vec<Entry>>::new();
        for part in branches.iter().rev() {
            let mut entries = part.items.clone();
            for e in &mut entries {
                if e.children.is_some() {
                    e.children = Some(folders.remove(&e.path).unwrap_or_default());
                }
            }
            folders
                .entry(part.parent.clone())
                .or_default()
                .extend(entries.into_iter().rev());
        }
        fn order(entries: &mut Vec<Entry>) {
            entries.reverse();
            for e in entries {
                if let Some(c) = &mut e.children {
                    order(c)
                }
            }
        }
        let mut tree = folders.remove("").unwrap_or_default();
        order(&mut tree);
        tree
    }
    pub fn state(&self) -> V {
        let st = self.progress();
        self.catalog.info(
            &self.v,
            st.state == "进行中" && st.phase != "自动备份",
            st.failures,
        )
    }
    pub fn query(&self, args: &[V], interactive: bool) -> Result<V> {
        self.catalog.query(
            &self.v,
            args,
            self.persistent.load(Ordering::Acquire),
            interactive,
        )
    }
    pub fn list(&self) -> Result<Vec<Entry>> {
        fn walk(v: &Vault, dir: &str, p: &Preferences) -> Result<Vec<Entry>> {
            let mut children = v.scan_level(dir, |_| Ok(()), |path| p.ignored(path))?;
            for e in &mut children {
                if e.children.is_some() {
                    e.children = Some(walk(v, &e.path, p)?)
                }
            }
            Ok(children)
        }
        walk(&self.v, "", &self.prefs())
    }
    pub fn prefs(&self) -> Preferences {
        lock(&self.state).prefs.clone()
    }
    fn restart(&self, st: &mut State, rebuild: bool) {
        self.serial.fetch_add(1, Ordering::SeqCst);
        st.pending = true;
        st.rebuild |= rebuild;
        st.job.state = "进行中".into();
        st.job.phase = "扫描目录".into();
        self.cond.notify_all()
    }
    pub fn update(&self, p: Preferences) -> Result<()> {
        p.validate()?;
        let mut st = lock(&self.state);
        if st.prefs != p {
            p.save(&self.v)?;
            st.prefs = p;
            self.restart(&mut st, false)
        }
        Ok(())
    }
    pub fn clear(&self) -> Result<()> {
        let (tx, rx) = std::sync::mpsc::channel();
        {
            let mut st = lock(&self.state);
            ensure!(!st.clear, "已在清理");
            st.clearing = Some(tx);
            st.clear = true;
            st.prefs.persistent = false;
            self.restart(&mut st, true);
        }
        rx.recv_timeout(Duration::from_secs(20))?
            .map_err(|s| anyhow!(s))
    }
    pub fn prioritize(&self, p: &str) {
        lock(&self.state).priority = Some(p.to_string())
    }
    pub fn action(&self, action: &str) -> Result<()> {
        let mut st = lock(&self.state);
        match action {
            "暂停" if st.job.state == "进行中" => st.job.state = "已暂停".into(),
            "继续" if st.job.state == "已暂停" => st.job.state = "进行中".into(),
            "取消" => {
                st.job.state = "已取消".into();
                st.job.elapsed = vault::now() - st.job.started;
                st.pending = false;
                st.dirty = None;
                self.serial.fetch_add(1, Ordering::SeqCst);
            }
            "节能" | "高性能" | "均衡" => {
                let mut p = st.prefs.clone();
                p.mode = action.into();
                drop(st);
                return self.update(p);
            }
            "重建" | "检查" | "重试" => self.restart(&mut st, action == "重建"),
            "唤醒" if st.prefs.automatic => {
                st.full = true;
                st.dirty = Some(Instant::now());
            }
            "" | "唤醒" | "暂停" | "继续" => {}
            _ => bail!("无效的后台操作"),
        }
        self.cond.notify_all();
        Ok(())
    }
    pub fn changed(&self, paths: Vec<String>, full: bool) {
        let mut st = lock(&self.state);
        if self.closed.load(Ordering::Acquire) || st.job.state == "已取消" {
            return;
        }
        st.full |= full;
        if !st.full {
            st.changed.extend(paths);
            if st.changed.len() > 1024 {
                st.full = true;
                st.changed.clear()
            }
        }
        st.dirty = Some(Instant::now());
        self.cond.notify_all();
    }
    pub fn record(&self, path: &str, n: &vault::Note) {
        if vault::ext(path) != "md"
            || vault::template(path)
            || self.prefs().ignored(vault::parent(path))
        {
            return;
        }
        let d = Doc::new(
            path,
            String::new(),
            vault::now() as u64,
            Doc::parse(path, n),
            Some(n.text.clone()),
        );
        write(&self.catalog.docs).insert(path.into(), Arc::new(d));
        self.catalog.changed();
        self.changed(vec![path.into()], false);
        self.notify_index();
    }
    pub fn notify_index(&self) {
        if !self.closed.load(Ordering::Acquire) {
            (self.notify)("knowledge:changed", vec![json!(self.v.root)])
        }
    }
}
