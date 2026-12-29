//! Desktop lifecycle. The renderer owns the save/discard handshake. Hiding a
//! window never acknowledges a close or abandons unsaved editor state.
use super::*;
use anyhow::{ensure, Context, Result};
use serde::Deserialize;
use std::{
    sync::{
        atomic::{AtomicBool, Ordering},
        Mutex, MutexGuard,
    },
    time::Duration,
};
use tauri::{
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Wry,
};
#[cfg(not(windows))]
use tauri_plugin_autostart::ManagerExt;
const ID: &str = "dotmorn-one";
fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

#[derive(Serialize, Deserialize, Clone)]
#[serde(default)]
struct Options {
    startup: bool,
    quiet: bool,
    enabled: bool,
    close: bool,
    minimize: bool,
    counts: bool,
    status: bool,
    reminders: bool,
    sync: bool,
    confirm: bool,
    #[cfg(windows)]
    #[serde(rename = "lowMemory")]
    low_memory: bool,
}
impl Default for Options {
    fn default() -> Self {
        Self {
            startup: false,
            quiet: true,
            enabled: true,
            close: true,
            minimize: false,
            counts: true,
            status: true,
            reminders: true,
            sync: true,
            confirm: false,
            #[cfg(windows)]
            low_memory: true,
        }
    }
}
impl Options {
    fn normalize(&mut self) {
        if !self.enabled {
            self.close = false;
            self.minimize = false;
            self.quiet = false
        }
    }
}
#[derive(Clone, Default)]
struct Report {
    root: String,
    caption: String,
    can_sync: bool,
    conflict: bool,
}
struct Handles {
    labels: Vec<(&'static str, MenuItem<Wry>)>,
    today: MenuItem<Wry>,
    overdue: MenuItem<Wry>,
    sync: MenuItem<Wry>,
    caption: MenuItem<Wry>,
    local: Vec<MenuItem<Wry>>,
}
struct Desktop {
    prefs: Mutex<Options>,
    report: Mutex<Report>,
    handles: Mutex<Option<Arc<Handles>>>,
    configuring: AtomicBool,
    quitting: AtomicBool,
}
pub fn state_file() -> String {
    std::env::var_os("DOTMORN_PROFILE")
        .map(std::path::PathBuf::from)
        .filter(|p| p.is_absolute())
        .map(|p| p.join("window-state.json").to_string_lossy().into_owned())
        .unwrap_or_else(|| "window-state.json".into())
}

mod shortcut;
mod startup;
mod tray;
mod window;
pub use shortcut::quick;
use shortcut::*;
#[cfg(windows)]
pub use startup::low_memory;
use startup::*;
pub use startup::{prepare, quiet_launch};
pub use tray::tray;
pub(super) fn refresh_locale(app: &AppHandle) -> Result<()> {
    tray::refresh(app)
}
use tray::*;
use window::*;
pub use window::{active_main_window, event, restore};
pub(super) fn activate(app: &AppHandle, cmd: &str) {
    restore(app);
    let Some(w) = app.get_webview_window("main") else {
        return;
    };
    match cmd {
        "quit" => {
            let d = app.state::<Desktop>();
            if d.quitting.swap(true, Ordering::AcqRel) {
                return;
            }
            let confirm = lock(&d.prefs).confirm;
            tauri::async_runtime::spawn_blocking(move || {
                if !confirm || files::confirm(&w, crate::i18n::text("quitPrompt").into()) {
                    let _ = w.emit_to("main", "window:request-close", Vec::<V>::new());
                }
                w.state::<Desktop>()
                    .quitting
                    .store(false, Ordering::Release);
            });
        }
        "open" => {}
        "note" | "daily" | "task" | "today" | "overdue" | "settings" | "sync" | "update" => {
            let _ = w.emit_to("main", "tray:action", vec![cmd]);
        }
        _ => {}
    }
}
pub fn setup(app: &AppHandle) -> Result<()> {
    let mut opt = lock(&app.state::<Desktop>().prefs).clone();
    let quiet = quiet_launch(app);
    let show = || -> Result<()> {
        if let Some(w) = app.get_webview_window("main") {
            if !w.is_visible()? {
                w.show()?;
            }
            app.state::<crate::startup::Timing>().mark("showMs");
        }
        Ok(())
    };
    // Never flash a quiet login window. A regular launch can present the
    // workbench without waiting for the shell to construct its tray menu.
    if !quiet {
        show()?;
    }
    opt.startup =
        std::env::var_os("DOTMORN_PROFILE").is_none() && startup_enabled(app).unwrap_or(false);
    lock(&app.state::<Desktop>().prefs).startup = opt.startup;
    if opt.enabled && create(app).is_err() {
        opt.enabled = false;
        opt.normalize();
        *lock(&app.state::<Desktop>().prefs) = opt.clone();
    }
    if quiet && hide(app).is_err() {
        show()?;
    }
    setup_shortcut(app);
    let app = app.clone();
    std::thread::Builder::new()
        .name("desktop-clock".into())
        .spawn(move || {
            let mut previous = std::time::Instant::now();
            loop {
                std::thread::sleep(Duration::from_secs(15));
                let Some(w) = app.get_webview_window("main") else {
                    break;
                };
                if previous.elapsed() > Duration::from_secs(45) {
                    let _ = w.emit_to("main", "window:resume", Vec::<V>::new());
                }
                previous = std::time::Instant::now();
                let enabled = lock(&app.state::<Desktop>().prefs).reminders;
                if enabled || w.is_visible().unwrap_or(false) {
                    let _ = reminders::check(&app, None);
                }
                let _ = refresh(&app);
            }
        })?;
    Ok(())
}

use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};
#[cfg(target_os = "linux")]
pub(super) mod wayland;

#[derive(Default)]
struct QuickAdd {
    #[cfg(target_os = "linux")]
    generation: std::sync::atomic::AtomicU64,
    state: Mutex<V>,
    changing: AtomicBool,
}
