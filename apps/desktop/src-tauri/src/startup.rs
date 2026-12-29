//! Prepare the most recent vault in parallel with webview or document loading.
//! Only the first restore consumes the startup result. Subsequent restores
//! always read the current profile (including explicit close/remove).
use super::*;
#[cfg(desktop)]
use anyhow::{anyhow, Result};
#[cfg(desktop)]
use std::sync::Mutex;
#[cfg(desktop)]
use std::thread::{Builder, JoinHandle};
use tauri::App;

// Monotonic timings for desktop benchmarks. No paths, document
// titles or profile data are retained. Reading the marks never delays startup.
#[cfg(desktop)]
pub struct Timing {
    start: std::time::Instant,
    marks: Mutex<serde_json::Map<String, V>>,
}

#[cfg(desktop)]
impl Timing {
    pub fn start() -> Self {
        Self {
            start: std::time::Instant::now(),
            marks: Mutex::default(),
        }
    }
    pub fn mark(&self, phase: &'static str) {
        if let Ok(mut marks) = self.marks.lock() {
            marks
                .entry(phase)
                .or_insert_with(|| json!(self.start.elapsed().as_millis()));
        }
    }
    pub fn snapshot(&self) -> V {
        self.marks
            .lock()
            .map(|m| {
                let mut result = m.clone();
                result.insert("elapsedMs".into(), json!(self.start.elapsed().as_millis()));
                V::Object(result)
            })
            .unwrap_or_default()
    }
}

// The single-instance plugin uses the application identifier before setup.
// A separate, explicit test profile must never wake the operator's window or
// send it test file arguments. Reopening that same profile still activates it.
#[cfg(any(windows, target_os = "linux"))]
pub fn isolated_context(mut context: tauri::Context<tauri::Wry>) -> tauri::Context<tauri::Wry> {
    if let Some(dir) = std::env::var_os("DOTMORN_PROFILE") {
        let path = std::path::PathBuf::from(dir);
        if path.is_absolute() {
            let path = dunce::canonicalize(&path).unwrap_or(path);
            let id = dotmorn_vault::revision(path.as_os_str().as_encoded_bytes());
            context.config_mut().identifier.push_str(".test");
            context.config_mut().identifier.push_str(&id[..24]);
        }
    }
    context
}

// The window-state plugin creates app_config_dir even when its filename is
// absolute. On Windows that folder is outside the temporary test profile.
// Only remember an absent, isolated directory. Never remove its contents.
#[cfg(windows)]
pub struct TestConfig(std::path::PathBuf);

#[cfg(windows)]
impl TestConfig {
    pub fn track(app: &App) {
        if !std::env::var_os("DOTMORN_PROFILE")
            .is_some_and(|p| std::path::Path::new(&p).is_absolute())
        {
            return;
        }
        let Some((_, id)) = app.config().identifier.rsplit_once(".test") else {
            return;
        };
        if id.len() == 24 && id.bytes().all(|c| c.is_ascii_hexdigit()) {
            if let Ok(dir) = app.path().app_config_dir() {
                if matches!(dir.try_exists(), Ok(false)) {
                    app.manage(Self(dir));
                }
            }
        }
    }

    pub fn finish(app: &tauri::AppHandle) {
        if let Some(dir) = app.try_state::<Self>() {
            let _ = std::fs::remove_dir(&dir.0);
        }
    }
}

#[cfg(desktop)]
pub struct Restore(Mutex<Option<JoinHandle<Result<V>>>>);
#[cfg(desktop)]
impl Restore {
    pub fn start(app: &App) {
        let handle = app.handle().clone();
        let job = Builder::new()
            .name("library-startup".into())
            .spawn(move || {
                let engine = handle.state::<Engine>();
                engine.execute(
                    "vault",
                    &Request {
                        op: "restore".into(),
                        args: Vec::new(),
                    },
                )
            })
            .ok();
        app.manage(Self(Mutex::new(job)));
    }

    pub fn take(&self, e: &Engine, r: &Request) -> Result<V> {
        let mut lock = self.0.lock().map_err(|_| anyhow!("恢复工作区失败"))?;
        if let Some(handle) = lock.take() {
            let view = handle.join().map_err(|_| anyhow!("恢复工作区失败"))??;
            if view.is_null() || e.session().is_ok_and(|s| view["jobId"] == s.id) {
                return Ok(view);
            }
            // Another explicit open/close took precedence while the page loaded.
        }
        e.execute("vault", r)
    }
}

// Boot metadata is only used for rendering. All authorisation stays in Rust.
pub fn script(app: &App) -> (String, &'static str) {
    let value = app
        .state::<Engine>()
        .execute(
            "appearance",
            &Request {
                op: "get".into(),
                args: vec![],
            },
        )
        .unwrap_or_default();
    let theme = match value.as_str() {
        Some("light") => "light",
        Some("lavender") => "lavender",
        _ => "dark",
    };
    // Only isolated automation profiles may override the host language.
    let test_locale = std::env::var_os("DOTMORN_PROFILE")
        .and_then(|_| std::env::var("DOTMORN_TEST_LOCALE").ok())
        .filter(|s| matches!(s.as_str(), "zh-CN" | "zh-HK" | "en-US"));
    let data = json!({"theme":theme,"profile":"","testLocale":test_locale,"os":app.try_state::<mobile::Phone>().map(|p|p.os).unwrap_or(std::env::consts::OS)});
    let script = format!("if (window.top===window) Object.defineProperty(window,'__DOTMORN_BOOT__',{{value:Object.freeze({data})}});");
    (script, theme)
}
