//! Signed desktop updates. Only Windows release builds may hand packages
//! to the installer. Linux rechecks a download before revealing it on disk.
pub mod install;
#[cfg(test)]
mod linux_tests;
mod network;
mod transport;
pub mod verify;
use anyhow::{anyhow, bail, ensure, Context, Result};
use dotmorn_sync::network::Network;
use dotmorn_vault::{atomic_json, checked_dir, now, regular, strict_json};
pub use network::check_release;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value as V};
use std::{
    fs,
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicU8, Ordering},
        Arc, Mutex, MutexGuard,
    },
    time::Duration,
};
use verify::{Release, Signed};
pub const CURRENT: &str = env!("CARGO_PKG_VERSION");
pub const KEY: Option<&str> = option_env!("DOTMORN_UPDATE_PUBLIC_KEY");
pub type Publish = Arc<dyn Fn(V) + Send + Sync>;

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(default)]
pub struct Preferences {
    pub mode: String,
    pub frequency: String,
    pub channel: String,
    pub backup: bool,
    pub restart: bool,
}
impl Default for Preferences {
    fn default() -> Self {
        Self {
            mode: "automatic".into(),
            frequency: "daily".into(),
            channel: "stable".into(),
            backup: true,
            restart: true,
        }
    }
}
impl Preferences {
    fn configure(&mut self, p: &V) -> Result<()> {
        let mut v = json!(self);
        for (k, val) in p.as_object().context("无效的更新设置")? {
            ensure!(v.get(k).is_some(), "未知的更新设置");
            v[k] = val.clone();
        }
        let next: Self = serde_json::from_value(v)?;
        ensure!(
            matches!(next.mode.as_str(), "manual" | "automatic")
                && matches!(next.channel.as_str(), "stable" | "preview")
                && matches!(next.frequency.as_str(), "daily" | "weekly" | "launch"),
            "无效的更新偏好"
        );
        *self = next;
        Ok(())
    }
}
#[derive(Clone, Serialize, Deserialize, Default)]
#[serde(default)]
pub struct Status {
    kind: String,
    #[serde(skip)]
    configured: bool,
    current: String,
    prefs: Preferences,
    stage: String,
    message: String,
    checked: i64,
    attempted: i64,
    failures: u8,
    #[serde(rename = "retryAt")]
    retry_at: i64,
    #[serde(rename = "limitedUntil")]
    limited_until: i64,
    downloaded: i64,
    bytes: u64,
    speed: u64,
    ignored: String,
    remind: i64,
    #[serde(skip_serializing_if = "Option::is_none")]
    release: Option<Release>,
    history: Vec<V>,
    prompt: i64,
    #[serde(skip_serializing_if = "Option::is_none")]
    snapshot: Option<Signed>,
}
impl Status {
    fn view(&self) -> V {
        let mut v = json!(self);
        v.as_object_mut().unwrap().remove("snapshot");
        v["canUpdate"] = self.configured.into();
        v
    }
    fn stage(&mut self, stage: &str, msg: &str) {
        self.stage = stage.into();
        self.message = msg.into();
        self.speed = 0;
        self.prompt = 0;
    }
    fn history(&mut self, from: &str, to: &str, error: &str) {
        self.history.insert(0,json!({"time":now(),"from":from,"to":to,"error":error,"mode":self.prefs.mode,"checked":self.checked,"downloaded":self.downloaded}));
        self.history.truncate(50);
    }
    fn failed(&mut self, error: &anyhow::Error, time: i64) {
        self.failures = self.failures.saturating_add(1).min(7);
        let delay = (60_000_i64 << (self.failures - 1)).min(3_600_000);
        self.limited_until = match error.downcast_ref::<transport::Problem>() {
            Some(transport::Problem::Limited(at)) => *at,
            _ => 0,
        };
        self.retry_at = time.saturating_add(delay).max(self.limited_until);
    }
    fn clear_retry(&mut self) {
        self.retry_at = 0;
        self.limited_until = 0;
        self.failures = 0;
    }
    fn forget(&mut self) {
        self.release = None;
        self.snapshot = None;
        self.downloaded = 0;
        self.bytes = 0;
        self.remind = 0
    }
    fn active(&self) -> bool {
        matches!(
            self.stage.as_str(),
            "checking" | "downloading" | "verifying" | "preparing" | "installing"
        )
    }
    fn proof(&self, key: &str) -> Result<Release> {
        self.snapshot.as_ref().context("缺少签名清单")?.verify(
            key,
            CURRENT,
            &self.prefs.channel,
            &self.kind,
        )
    }
}
fn running(stop: &AtomicU8) -> Result<()> {
    ensure!(stop.load(Ordering::Acquire) == 0, "更新已中断");
    Ok(())
}
pub struct Manager {
    dir: PathBuf,
    profile: PathBuf,
    source: network::Source,
    key: String,
    state: Mutex<Status>,
    stop: AtomicU8,
    publish: Publish,
}
impl Manager {
    pub fn open(profile: &Path, publish: Publish, bundle: Option<&str>) -> Result<Self> {
        // Trust the bundle marker supplied by the native host, never a renderer path.
        let kind = match bundle {
            Some(k)
                if cfg!(all(
                    target_os = "linux",
                    target_arch = "x86_64",
                    not(debug_assertions)
                )) && verify::linux(k) =>
            {
                k
            }
            _ => install::kind(&std::env::current_exe()?),
        };
        let source = network::Source::default();
        let key = KEY.unwrap_or("").to_owned();
        #[cfg(debug_assertions)]
        let (kind, source, key) = match (
            std::env::var_os("DOTMORN_PROFILE"),
            std::env::var("DOTMORN_TEST_UPDATES"),
            std::env::var("DOTMORN_TEST_PUBLIC_KEY"),
        ) {
            (Some(_), Ok(url), Ok(test_key)) => (
                if cfg!(target_os = "linux") {
                    "appimage"
                } else {
                    "portable"
                },
                network::Source {
                    fixture: Some(url.parse()?),
                },
                test_key,
            ),
            _ => (kind, source, key),
        };
        Self::load(profile, publish, kind, source, key)
    }
    fn load(
        profile: &Path,
        publish: Publish,
        kind: &str,
        source: network::Source,
        key: String,
    ) -> Result<Self> {
        let dir = checked_dir(profile, "updates-tauri")?;
        let file = dir.join("state.json");
        let mut s = if file.try_exists()? {
            strict_json(&file)
                .and_then(|v| Ok(serde_json::from_value::<Status>(v)?))
                .unwrap_or_else(|_| {
                    let mut s = Status::default();
                    s.prefs.mode = "manual".into();
                    s.stage("failed", "更新设置无法读取，已切换为手动模式");
                    s
                })
        } else {
            Status::default()
        };
        let old = s.current.clone();
        let restore = s.stage.clone();
        s.kind = kind.into();
        s.configured = verify::supported(kind) && verify::key_bytes(&key).is_ok();
        s.current = CURRENT.into();
        s.release = None;
        s.prefs
            .configure(&json!({}))
            .unwrap_or_else(|_| s.prefs = Preferences::default());
        if !matches!(s.stage.as_str(), "failed") || s.snapshot.is_some() {
            s.stage(
                "idle",
                if key.is_empty() {
                    "当前构建未配置更新公钥，可通过官方发布页获取版本"
                } else {
                    "尚未检查更新"
                },
            );
        }
        if (restore == "installing"
            || (verify::linux(kind) && matches!(restore.as_str(), "ready" | "deferred")))
            && s.snapshot.as_ref().is_some_and(|sig| {
                sig.version == CURRENT && sig.confirms_install(&key, &old, &s.prefs.channel, kind)
            })
        {
            s.history(&old, CURRENT, "");
            s.forget();
            s.stage("completed", &format!("已成功更新至 v{CURRENT}"));
            s.prompt = now();
        } else if s.snapshot.is_some() {
            let restored = (|| -> Result<()> {
                let r = s.proof(&key)?;
                let p = checked_dir(&dir, &r.version)?.join(&r.asset.name);
                if matches!(
                    restore.as_str(),
                    "installing" | "ready" | "preparing" | "deferred"
                ) {
                    verify::check(&p, &r.asset)?;
                    s.bytes = r.asset.size;
                    if restore == "installing" {
                        s.history(&old, &r.version, "上次更新未完成，原程序仍可使用");
                        s.stage("deferred", "上次更新未完成，请检查安装目录");
                    } else if restore == "deferred" && s.remind > now() {
                        s.stage("deferred", "稍后提醒安装")
                    } else {
                        s.stage("ready", "更新已准备就绪");
                        s.prompt = now()
                    }
                } else {
                    s.bytes = part(&p).metadata().map(|m| m.len()).unwrap_or(0);
                    if s.bytes > 0 {
                        s.stage("paused", "下载已暂停")
                    } else {
                        s.stage("available", "发现新版本")
                    }
                }
                s.release = Some(r);
                Ok(())
            })();
            if restored.is_err() {
                s.forget();
                s.stage("failed", "更新缓存失效，请重新检查")
            }
        }
        Ok(Self {
            dir,
            profile: profile.to_path_buf(),
            source,
            key,
            state: Mutex::new(s),
            stop: AtomicU8::new(0),
            publish,
        })
    }
    fn state(&self) -> MutexGuard<'_, Status> {
        self.state.lock().unwrap_or_else(|e| e.into_inner())
    }
    fn save(&self, s: &Status) -> Result<V> {
        atomic_json(&self.dir.join("state.json"), &json!(s))?;
        let v = s.view();
        (self.publish)(v.clone());
        Ok(v)
    }
    pub fn due(&self, launch: bool) -> bool {
        let s = self.state();
        s.configured
            && s.prefs.mode == "automatic"
            && s.remind <= now()
            && s.retry_at.max(s.limited_until) <= now()
            && matches!(
                s.stage.as_str(),
                "idle" | "available" | "failed" | "latest" | "deferred"
            )
            && match s.prefs.frequency.as_str() {
                "launch" => launch,
                "weekly" => now().saturating_sub(s.checked) >= 7 * 86400000,
                _ => now().saturating_sub(s.checked) >= 86400000,
            }
    }
    pub fn probe(&self, input: &V) -> Result<V> {
        let s = self.state().clone();
        ensure!(s.limited_until <= now(), "GitHub 请求受限，请稍后重试");
        let results = self.source.probe(
            serde_json::from_value(input.clone())?,
            &s.prefs.channel,
            &s.kind,
            &self.key,
        )?;
        if let Some(until) = results
            .as_array()
            .and_then(|items| items.last())
            .and_then(|row| row["limitedUntil"].as_i64())
        {
            let mut state = self.state();
            state.limited_until = state.limited_until.max(until);
            self.save(&state)?;
        }
        Ok(results)
    }
    pub fn cancel(&self) {
        self.stop.store(1, Ordering::Release)
    }
    pub fn command(&self, cmd: &str, arg: &V) -> Result<V> {
        let mut s = self.state();
        if cmd == "status" {
            return Ok(s.view());
        }
        if s.active() {
            if matches!(cmd, "pause" | "cancel")
                && matches!(s.stage.as_str(), "checking" | "downloading" | "verifying")
            {
                self.stop
                    .store(if cmd == "pause" { 1 } else { 2 }, Ordering::Release);
                return Ok(s.view());
            }
            bail!("更新操作正在进行");
        }
        match cmd {
            "configure" => {
                let channel = s.prefs.channel.clone();
                s.prefs.configure(arg)?;
                if s.prefs.channel != channel {
                    s.forget();
                    s.checked = 0;
                    s.attempted = 0;
                    s.ignored.clear();
                    s.stage("idle", "已切换更新通道")
                }
            }
            "ack" if s.stage == "completed" => s.stage("idle", "已完成更新"),
            "show" if matches!(s.stage.as_str(), "ready" | "deferred") => {
                s.stage("ready", "更新已准备就绪");
                s.prompt = now()
            }
            "later" if s.release.is_some() => {
                s.remind = now() + 86400000;
                if matches!(s.stage.as_str(), "ready" | "deferred") {
                    s.stage("deferred", "明天提醒安装")
                } else {
                    s.stage("available", "明天提醒下载")
                }
            }
            "ignore" => {
                let r = s.proof(&self.key)?;
                s.ignored = if s.ignored == r.version {
                    String::new()
                } else {
                    r.version
                };
                let msg = if s.ignored.is_empty() {
                    "已恢复版本提醒"
                } else {
                    "已忽略该版本"
                };
                s.stage("available", msg);
            }
            "cancel" => {
                self.discard_part(&s)?;
                s.bytes = 0;
                let stage = if s.release.is_some() {
                    "available"
                } else {
                    "idle"
                };
                s.stage(stage, "已取消下载")
            }
            "download" | "check" => {
                ensure!(s.limited_until <= now(), "GitHub 请求受限，请稍后重试");
                if cmd == "check" {
                    s.attempted = now();
                }
                ensure!(cmd == "check" || s.snapshot.is_some(), "请先检查更新");
                self.stop.store(0, Ordering::Release);
                s.stage("checking", "正在检查更新…");
                (self.publish)(s.view());
                drop(s);
                let result = self.process(cmd);
                let mut s = self.state();
                if let Err(e) = result {
                    let interrupted = self.stop.load(Ordering::Acquire);
                    if interrupted == 2 {
                        self.discard_part(&s)?;
                        s.bytes = 0;
                        let stage = if s.release.is_some() {
                            "available"
                        } else {
                            "idle"
                        };
                        s.stage(stage, "已取消更新");
                    } else if interrupted == 1 && s.release.is_some() {
                        s.stage("paused", "下载已暂停")
                    } else {
                        if let Some(v) = s.release.as_ref().map(|r| r.version.clone()) {
                            s.history(CURRENT, &v, &e.to_string())
                        }
                        s.failed(&e, now());
                        s.stage("failed", &e.to_string());
                    }
                }
                return self.save(&s);
            }
            _ => bail!("该操作在当前更新状态下不可用"),
        }
        self.save(&s)
    }
    fn discard_part(&self, s: &Status) -> Result<()> {
        if let Ok(r) = s.proof(&self.key) {
            let tmp = part(&checked_dir(&self.dir, &r.version)?.join(r.asset.name));
            if tmp.try_exists()? {
                regular(&tmp)?;
                fs::remove_file(tmp)?;
            }
        }
        Ok(())
    }
    fn process(&self, cmd: &str) -> Result<()> {
        let net = Network::load(&self.profile)?;
        let s = self.state().clone();
        verify::key_bytes(&self.key)?;
        ensure!(
            verify::supported(&s.kind),
            "该平台或开发构建请通过官方发布页更新"
        );
        if cmd == "check" {
            let sig =
                self.source
                    .inspect(&net, &s.prefs.channel, &s.kind, &self.key, &self.stop)?;
            running(&self.stop)?;
            let mut state = self.state();
            // inspect has authenticated the manifest even when there is no newer package.
            state.checked = now();
            state.clear_retry();
            if verify::parse(&sig.version)? <= verify::parse(CURRENT)? {
                state.forget();
                state.stage("latest", "当前已是最新版本");
                return Ok(());
            }
            let r = sig.verify(&self.key, CURRENT, &s.prefs.channel, &s.kind)?;
            if state
                .release
                .as_ref()
                .is_none_or(|old| old.asset.sha256 != r.asset.sha256)
            {
                state.forget()
            }
            let auto = state.prefs.mode == "automatic"
                && state.ignored != r.version
                && state.remind <= now();
            state.release = Some(r);
            state.snapshot = Some(sig);
            if !auto {
                state.stage("available", "发现新版本");
                return Ok(());
            }
        }
        let r = self.state().proof(&self.key)?;
        let target = checked_dir(&self.dir, &r.version)?.join(&r.asset.name);
        if !target.try_exists()? || verify::check(&target, &r.asset).is_err() {
            let tmp = part(&target);
            {
                let mut state = self.state();
                state.stage("downloading", "正在下载更新包…");
                self.save(&state)?;
            }
            self.source
                .download(&net, &r, &tmp, &self.stop, |n, speed| {
                    let mut state = self.state();
                    state.bytes = n;
                    state.speed = speed;
                    (self.publish)(state.view());
                })?;
            running(&self.stop)?;
            {
                let mut state = self.state();
                state.stage("verifying", "正在校验安装包…");
                (self.publish)(state.view());
            }
            if let Err(e) = verify::check(&tmp, &r.asset) {
                regular(&tmp)?;
                fs::remove_file(tmp)?;
                self.state().bytes = 0;
                return Err(e);
            }
            running(&self.stop)?;
            if target.try_exists()? {
                regular(&target)?;
                fs::remove_file(&target)?
            }
            fs::rename(tmp, &target)?;
        }
        running(&self.stop)?;
        let mut s = self.state();
        s.bytes = r.asset.size;
        s.clear_retry();
        s.downloaded = now();
        s.remind = 0;
        s.stage("ready", "更新已准备就绪");
        s.prompt = now();
        Ok(())
    }
    // Never execute a download, request privileges or trust a path sent by JS.
    pub fn verified_linux_package(&self) -> Result<PathBuf> {
        let mut s = self.state();
        ensure!(
            verify::linux(&s.kind) && matches!(s.stage.as_str(), "ready" | "deferred"),
            "当前没有可用的 Linux 更新包"
        );
        let result = (|| -> Result<PathBuf> {
            let release = s.proof(&self.key)?;
            let path = checked_dir(&self.dir, &release.version)?.join(&release.asset.name);
            verify::check(&path, &release.asset)?;
            Ok(path)
        })();
        if let Err(e) = &result {
            s.stage("failed", &e.to_string());
            self.save(&s)?;
        }
        result
    }

    pub fn install(&self) -> Result<()> {
        let mut s = self.state();
        ensure!(!verify::linux(&s.kind), "Linux 更新包请通过系统安装");
        ensure!(s.stage == "ready" && s.prompt != 0, "请先确认安装");
        s.stage("preparing", "正在准备安装");
        self.save(&s)?;
        let result = (|| -> Result<()> {
            let release = s.proof(&self.key)?;
            let package = checked_dir(&self.dir, &release.version)?.join(&release.asset.name);
            verify::check(&package, &release.asset)?;
            ensure!(
                !cfg!(debug_assertions)
                    && cfg!(all(windows, target_arch = "x86_64"))
                    && KEY.is_some(),
                "测试、开发或未签名构建不能自动安装"
            );
            let dir = install::prepare(&self.profile, &self.dir, &s, &package)?;
            s.stage("installing", "正在启动更新程序");
            self.save(&s)?;
            install::launch(&dir)
        })();
        if let Err(e) = result {
            s.stage("failed", &e.to_string());
            self.save(&s)?;
            return Err(e);
        }
        Ok(())
    }
}
fn part(path: &Path) -> PathBuf {
    path.with_extension("part")
}
