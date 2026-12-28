//! A synchronization session belongs to a single opened vault. Reads of status
//! and cancellation never wait for a remote request to finish.
use anyhow::{anyhow, bail, ensure, Context, Result};
use dotmorn_storage::secret;
use dotmorn_vault::{self as vault, ext, now, revision, Vault};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value as V};
use std::{
    collections::{BTreeMap, BTreeSet, HashMap, HashSet},
    fs,
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, Ordering},
        Mutex, MutexGuard,
    },
};
mod engine;
#[cfg(not(any(target_os = "android", target_os = "ios")))]
pub mod git;
pub mod network;
mod policy;
mod remote;
mod store;
pub use policy::{Config, Keys};
pub use store::{Baseline, Index, Stamp};

fn read_or(file: &Path, default: V) -> Result<V> {
    if file.try_exists()? {
        vault::regular(file)?;
        vault::strict_json(file)
    } else {
        Ok(default)
    }
}
fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}
#[derive(Default)]
struct State {
    config: Config,
    keys: Keys,
    secret: Option<String>,
    ready: bool,
    saved: String,
    last: i64,
    retry_at: i64,
    attempts: usize,
    blocked: bool,
    logs: Vec<V>,
    busy: bool,
    message: String,
    progress: String,
    plan: V,
    transfer: Option<engine::Transfer>,
    dirty: HashSet<String>,
    changed: bool,
    count: usize,
}
pub struct Service {
    v: Vault,
    state: Mutex<State>,
    cancelled: AtomicBool,
    closed: AtomicBool,
}
impl Service {
    pub fn new(v: &Vault) -> Self {
        let mut st = State {
            saved: "none".into(),
            ..Default::default()
        };
        let load = (|| -> Result<()> {
            let dir = v.area("sync")?;
            let raw = read_or(&dir.join("profile.json"), V::Null)?;
            if !raw.is_null() {
                st.config = serde_json::from_value::<Config>(raw["config"].clone())?.clean()?;
                st.last = raw["last"].as_i64().unwrap_or_default();
                st.ready = raw["ready"] == true;
                if let Some(blob) = raw["secret"].as_str() {
                    st.secret = Some(blob.into());
                    let keys = secret::open(&Self::purpose(v, &st.config), blob)
                        .and_then(|data| Ok(serde_json::from_slice::<Keys>(&data)?));
                    match keys {
                        Ok(k) => {
                            st.saved = "encrypted".into();
                            st.keys = k
                        }
                        Err(_) => {
                            st.saved = "locked".into();
                            st.blocked = true;
                            st.message = "本机凭据不可用，请在当前设备重新填写。".into()
                        }
                    }
                }
            }
            let entries = read_or(&dir.join("activity.json"), json!([]))?;
            st.logs = entries
                .as_array()
                .context("记录无效")?
                .iter()
                .filter(|e| e["at"].as_i64().is_some_and(|t| t > now() - 2_592_000_000))
                .take(300)
                .cloned()
                .collect();
            Ok(())
        })();
        if load.is_err() {
            st.blocked = true;
            st.ready = false;
            st.message = "本机同步配置或记录异常，请核对设置。".into();
        }
        Self {
            v: v.clone(),
            state: Mutex::new(st),
            cancelled: false.into(),
            closed: false.into(),
        }
    }
    pub fn stop(&self) {
        self.closed.store(true, Ordering::Release);
        self.cancelled.store(true, Ordering::Release)
    }
    pub fn busy(&self) -> bool {
        lock(&self.state).busy
    }
    pub fn check(&self, file: Option<&str>) -> Result<()> {
        ensure!(
            !self.closed.load(Ordering::Acquire) && !self.cancelled.load(Ordering::Acquire),
            "同步已停止"
        );
        if let Some(f) = file {
            ensure!(
                !lock(&self.state).dirty.contains(&policy::fold(f)),
                "存在未保存编辑或待恢复的草稿"
            )
        }
        self.v.check_root()
    }
    fn progress(&self, title: impl Into<String>) {
        lock(&self.state).progress = title.into()
    }
    fn purpose(v: &Vault, c: &Config) -> String {
        format!("sync:{}:{}", v.key, c.identity())
    }
    fn persist(&self, c: &Config, secret: Option<&String>, ready: bool, last: i64) -> Result<()> {
        let mut info = json!({"config":c,"ready":ready,"last":last});
        if let Some(x) = secret {
            info["secret"] = json!(x)
        }
        vault::atomic_json(&self.v.area("sync")?.join("profile.json"), &info)
    }
    fn base_dir(&self, c: &Config, k: &Keys) -> Result<PathBuf> {
        vault::checked_dir(&self.v.area("sync")?, &c.target(k))
    }
    fn input(&self, c: &Config, raw: &V) -> Result<Keys> {
        if !c.remote() {
            return Ok(Keys::default());
        }
        let mut keys = if raw.is_null() {
            Keys::default()
        } else {
            serde_json::from_value(raw.clone()).context("凭据格式有误")?
        };
        let st = lock(&self.state);
        if c.identity() == st.config.identity() {
            if keys.password.is_empty() {
                keys.password = st.keys.password.clone()
            }
            if keys.access.is_empty() {
                keys.access = st.keys.access.clone()
            }
        }
        if c.provider != "s3" {
            keys.access.clear()
        }
        ensure!(
            !keys.password.is_empty()
                && keys.password.len() <= 8192
                && keys.access.len() <= 1024
                && (c.provider != "s3"
                    || !keys.access.is_empty() && !keys.access.contains(['\r', '\n'])),
            "请填写凭据，变更目标后需重新输入"
        );
        Ok(keys)
    }
    fn configure(&self, r: &V) -> Result<V> {
        let c = serde_json::from_value::<Config>(r["config"].clone())
            .context("同步设置无效")?
            .clean()?;
        let keys = self.input(&c, &r["keys"])?;
        let mut st = lock(&self.state);
        let changed = c.target(&keys) != st.config.target(&st.keys);
        let sealed = if keys.password.is_empty() {
            None
        } else {
            secret::seal(&Self::purpose(&self.v, &c), &serde_json::to_vec(&keys)?).ok()
        };
        let saved = if sealed.is_some() {
            "encrypted"
        } else if keys.password.is_empty() {
            "none"
        } else {
            "session"
        };
        let ready = !changed && st.ready;
        let last = if changed { 0 } else { st.last };
        self.persist(&c, sealed.as_ref(), ready, last)?;
        st.last = last;
        st.ready = ready;
        st.config = c;
        st.keys = keys;
        st.secret = sealed;
        st.saved = saved.into();
        st.attempts = 0;
        st.retry_at = 0;
        st.blocked = false;
        st.message = if saved == "session" {
            "设置已保存，凭据仅当前会话有效。"
        } else if !ready && (st.config.remote() || st.config.provider == "git") {
            "已保存设置，请先手动同步。"
        } else {
            "已保存同步设置。"
        }
        .into();
        Ok(json!({}))
    }
    fn report(st: &State, extra: V) -> V {
        let changes = st.plan["changes"].as_array();
        let mut out = json!({"config":st.config,"message":st.message,"busy":st.busy,"last":st.last,"saved":st.saved,"retryAt":st.retry_at,
            "blocked":st.blocked,"pending":changes.map_or(0,Vec::len),"hasConflict":changes.is_some_and(|l|l.iter().any(|c|c["kind"]=="conflict")),"progress":st.progress});
        if let Some(add) = extra.as_object() {
            out.as_object_mut().unwrap().extend(add.clone())
        }
        out
    }
    fn operate(&self, kind: &str, r: &V) -> Result<V> {
        self.check(None)?;
        if kind == "configure" {
            return self.configure(r);
        }
        let (mut c, k, secret, last, ready, blocked, retry) = {
            let st = lock(&self.state);
            (
                st.config.clone(),
                st.keys.clone(),
                st.secret.clone(),
                st.last,
                st.ready,
                st.blocked,
                st.retry_at,
            )
        };
        if matches!(kind, "pause" | "resume" | "forget" | "reset") {
            let mut st = lock(&self.state);
            match kind {
                "reset" => {
                    ensure!(c.remote(), "当前同步方式没有远程基线");
                    Baseline::reset(&self.base_dir(&c, &k)?)?;
                    self.persist(&c, secret.as_ref(), false, 0)?;
                    st.last = 0;
                    st.ready = false;
                    st.blocked = false;
                    st.message = "原基线已隔离，请手动预览。".into()
                }
                "forget" => {
                    c.auto = false;
                    self.persist(&c, None, false, last)?;
                    st.config = c;
                    st.keys = Keys::default();
                    st.secret = None;
                    st.saved = "none".into();
                    st.ready = false;
                    st.message = "已移除本机同步凭据。".into()
                }
                _ => {
                    c.paused = kind == "pause";
                    self.persist(&c, secret.as_ref(), ready, last)?;
                    st.config = c;
                    st.retry_at = 0;
                    st.message = if kind == "pause" {
                        "已暂停同步。"
                    } else {
                        "已继续同步。"
                    }
                    .into()
                }
            }
            return Ok(json!({}));
        }
        if kind == "auto" {
            ensure!(
                c.auto && ready && !blocked && now() >= retry,
                "自动同步尚未就绪，请先手动同步并确认结果"
            )
        }
        if !matches!(kind, "test" | "mkdir" | "browse") {
            ensure!(
                (c.remote() || c.provider == "git") && !c.paused,
                "当前未启用同步或已暂停"
            )
        }
        self.transfer(kind, r, &c, &k)
    }
    pub fn request(&self, r: &V) -> V {
        let kind = r["kind"].as_str().unwrap_or_default();
        let tracked = matches!(kind, "preview" | "apply" | "auto");
        {
            let mut st = lock(&self.state);
            if kind == "status" {
                return Self::report(&st, json!({}));
            }
            if kind == "history" {
                let mut extra = json!({"log":st.logs});
                if !st.plan.is_null() {
                    extra["plan"] = st.plan.clone()
                }
                return Self::report(&st, extra);
            }
            if kind == "stop" {
                self.cancelled.store(true, Ordering::Release);
                if !st.busy {
                    st.plan = V::Null;
                    st.transfer = None;
                }
                return Self::report(&st, json!({"message":"正在停止，已完成的文件会保留。"}));
            }
            if kind == "guard" || !st.busy && tracked {
                st.dirty = r["dirty"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .filter_map(|s| s.as_str().map(policy::fold))
                    .collect();
                if kind == "guard" {
                    return Self::report(&st, json!({}));
                }
            }
            if st.busy {
                return Self::report(
                    &st,
                    json!({"error":true,"message":"正在处理其他同步操作。"}),
                );
            }
            st.busy = true;
            st.progress = "正在检查…".into();
            st.changed = false;
            st.count = 0;
            self.cancelled.store(false, Ordering::Release);
            if !matches!(kind, "apply" | "compare" | "auto") {
                st.plan = V::Null;
                st.transfer = None
            }
        }
        let start = now();
        let result = self.operate(kind, r);
        let mut st = lock(&self.state);
        st.busy = false;
        st.progress.clear();
        let mut state = "成功";
        let mut extra = match result {
            Ok(response) => {
                if !response["plan"].is_null() {
                    st.plan = response["plan"].clone();
                    state = "待确认";
                    st.blocked = true;
                }
                if let Some(message) = response["message"].as_str() {
                    st.message = message.to_owned();
                }
                response
            }
            Err(e) => {
                let stopped =
                    self.cancelled.load(Ordering::Acquire) || self.closed.load(Ordering::Acquire);
                #[cfg(debug_assertions)]
                if let Some(io) = e.downcast_ref::<std::io::Error>() {
                    eprintln!(
                        "sync {kind}, completed {}, error {:?} {:?}",
                        st.count,
                        io.kind(),
                        io.raw_os_error()
                    );
                }
                let message = if stopped {
                    "同步已停止".to_string()
                } else if e.is::<std::io::Error>() {
                    "文件访问失败，请检查空间、目录和读写权限".to_string()
                } else {
                    e.to_string()
                };
                state = if stopped { "已停止" } else { "失败" };
                if tracked {
                    st.message = message.clone();
                    let retry = !stopped && message.contains("连接中断");
                    st.retry_at = if retry {
                        now() + [30000, 60000, 300000, 900000][st.attempts.min(3)]
                    } else {
                        0
                    };
                    st.attempts += 1;
                    st.blocked = !retry;
                    if !(kind == "auto" && !st.plan.is_null()) {
                        st.plan = V::Null;
                        st.transfer = None;
                    }
                }
                json!({"error":true,"message":message})
            }
        };
        if tracked {
            let trigger = if kind == "auto" {
                r["trigger"]
                    .as_str()
                    .filter(|s| matches!(*s, "启动" | "定时" | "保存" | "退出" | "重试"))
                    .unwrap_or("定时")
            } else {
                "手动"
            };
            let log = json!({"at":now(),"provider":st.config.provider,"status":state,"detail":st.message,"trigger":trigger,"count":st.count,"elapsed":now()-start});
            st.logs.insert(0, log);
            st.logs.truncate(300);
            if self
                .v
                .area("sync")
                .and_then(|p| vault::atomic_json(&p.join("activity.json"), &json!(st.logs)))
                .is_err()
            {
                st.message += "记录保存失败。"
            }
        }
        extra["changed"] = st.changed.into();
        Self::report(&st, extra)
    }
}
