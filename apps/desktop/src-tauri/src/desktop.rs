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
// This operation is only a hint. The editor, sync and reminders must keep running.
// The main-thread callback owns the COM interfaces, including on older runtimes
// where ICoreWebView2_19 isn't available. No COM interface crosses threads.
#[cfg(windows)]
fn memory_target(w: &WebviewWindow, idle: Option<bool>) -> Result<V> {
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        ICoreWebView2_19, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW as LOW,
        COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL as NORMAL,
    };
    use windows_core::Interface;
    let (send, receive) = std::sync::mpsc::sync_channel(1);
    w.with_webview(move |view| {
        let read = || -> windows_core::Result<bool> {
            // SAFETY: Tauri supplies a live controller on its owning STA.
            unsafe {
                let web: ICoreWebView2_19 = view.controller().CoreWebView2()?.cast()?;
                if let Some(idle) = idle {
                    web.SetMemoryUsageTargetLevel(if idle { LOW } else { NORMAL })?;
                    return Ok(idle);
                }
                let mut current = NORMAL;
                web.MemoryUsageTargetLevel(&mut current)?;
                Ok(current == LOW)
            }
        };
        let _ = send.send(read().ok());
    })?;
    // Hide / restore can run on the window thread. Never wait for a queued
    // callback there. Only a read via tray_command (spawn_blocking) waits.
    if idle.is_some() {
        return Ok(V::Null);
    }
    Ok(json!(receive.recv_timeout(Duration::from_secs(3))?))
}

pub fn restore(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        #[cfg(windows)]
        let _ = memory_target(&w, Some(false));
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
        let _ = w.emit_to("main", "tray:background", vec![true]);
        let _ = w.emit_to("main", "window:resume", Vec::<V>::new());
    }
}
fn hide(app: &AppHandle) -> Result<()> {
    #[cfg(target_os = "linux")]
    ensure_tray_host()?;
    if let Some(w) = app.get_webview_window("main") {
        if let Some(d) = app.try_state::<Desktop>() {
            let prefs = lock(&d.prefs).clone();
            if prefs.enabled && app.tray_by_id(ID).is_some() {
                w.hide()?;
                #[cfg(windows)]
                let _ = memory_target(&w, Some(true));
                let _ = w.emit_to("main", "tray:background", vec![prefs.sync]);
                return Ok(());
            }
        }
    }
    anyhow::bail!("系统托盘不可用")
}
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
                if !confirm
                    || files::confirm(
                        &w,
                        "确定完全退出 DotMorn One？退出后将停止后台提醒和同步。".into(),
                    )
                {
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
// GTK can create an invisible status item when the desktop shell has no
// app-indicator extension. In that case the close button must still work.
#[cfg(target_os = "linux")]
fn ensure_tray_host() -> Result<()> {
    let bus = dbus::blocking::Connection::new_session().context("桌面没有会话总线")?;
    let proxy = bus.with_proxy(
        "org.freedesktop.DBus",
        "/org/freedesktop/DBus",
        Duration::from_millis(500),
    );
    let (available,): (bool,) = proxy.method_call(
        "org.freedesktop.DBus",
        "NameHasOwner",
        ("org.kde.StatusNotifierWatcher",),
    )?;
    ensure!(
        available,
        "桌面环境未提供系统托盘，启用状态指示器后可以重试。"
    );
    Ok(())
}
fn create(app: &AppHandle) -> Result<()> {
    #[cfg(target_os = "linux")]
    ensure_tray_host()?;
    if let Some(icon) = app.tray_by_id(ID) {
        icon.set_visible(true)?;
        return Ok(());
    }
    let menu = Menu::new(app)?;
    let item = |id: &str, label: &str, enabled: bool| -> Result<MenuItem<Wry>> {
        let it = MenuItem::with_id(app, format!("dotmorn-{id}"), label, enabled, None::<&str>)?;
        menu.append(&it)?;
        Ok(it)
    };
    let sep = || menu.append(&PredefinedMenuItem::separator(app)?);
    item("open", "打开 DotMorn One", true)?;
    let caption = item("caption", "本地笔记与任务", false)?;
    sep()?;
    let note = item("note", "新建笔记", false)?;
    let task = item("task", "新建任务", false)?;
    let daily = item("daily", "今日笔记", false)?;
    let today = item("today", "今天到期", false)?;
    let overdue = item("overdue", "已逾期", false)?;
    sep()?;
    let sync = item("sync", "立即同步", false)?;
    item("settings", "设置", true)?;
    if cfg!(windows) {
        item("update", "软件更新", true)?;
    }
    sep()?;
    item("quit", "完全退出", true)?;
    let icon = app.default_window_icon().context("托盘图标不存在")?.clone();
    TrayIconBuilder::with_id(ID)
        .icon(icon)
        .tooltip("DotMorn One")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_tray_icon_event(|tray, event| {
            if matches!(
                event,
                TrayIconEvent::Click {
                    button: MouseButton::Left,
                    button_state: MouseButtonState::Up,
                    ..
                }
            ) {
                restore(tray.app_handle())
            }
        })
        .on_menu_event(|app, e| {
            if let Some(id) = e.id().as_ref().strip_prefix("dotmorn-") {
                activate(app, id)
            }
        })
        .build(app)?;
    *lock(&app.state::<Desktop>().handles) = Some(Arc::new(Handles {
        caption,
        sync,
        today: today.clone(),
        overdue: overdue.clone(),
        local: vec![note, task, daily, today, overdue],
    }));
    Ok(())
}
fn refresh(app: &AppHandle) -> Result<()> {
    let state = app.state::<Desktop>();
    let opt = lock(&state.prefs).clone();
    if !opt.enabled {
        return Ok(());
    }
    let report = lock(&state.report).clone();
    let Some(items) = lock(&state.handles).clone() else {
        return Ok(());
    };
    let session = app
        .state::<Engine>()
        .session()
        .ok()
        .filter(|s| s.vault.root_str() == report.root && s.check().is_ok());
    let ready = session.is_some();
    let title = session
        .as_ref()
        .and_then(|s| s.vault.root.file_name())
        .and_then(|s| s.to_str())
        .unwrap_or("DotMorn One");
    let mut label = title.to_string();
    if opt.status && ready && !report.caption.is_empty() {
        label.push_str(" · ");
        label.push_str(&report.caption)
    }
    items.caption.set_text(label.replace('&', "&&"))?;
    if let Some(icon) = app.tray_by_id(ID) {
        let _ = icon.set_tooltip(Some(label.chars().take(90).collect::<String>()));
    }
    for it in &items.local {
        it.set_enabled(ready)?;
    }
    items.sync.set_text(if report.conflict {
        "处理同步冲突"
    } else {
        "立即同步"
    })?;
    items.sync.set_enabled(ready && report.can_sync)?;
    let counts = if opt.counts {
        session.and_then(|s| s.deadlines(&dotmorn_vault::today()))
    } else {
        None
    };
    for (item, title, n) in [(&items.today, "今天到期", 0), (&items.overdue, "已逾期", 1)] {
        item.set_text(counts.map_or_else(|| title.into(), |c| format!("{title}  {}", c[n])))?;
    }
    Ok(())
}
#[cfg(windows)]
fn login(app: &AppHandle) -> Result<crate::login::Login<'_>> {
    crate::login::Login::new(&app.package_info().name, &std::env::current_exe()?)
}
fn startup_enabled(app: &AppHandle) -> Result<bool> {
    #[cfg(windows)]
    let enabled = login(app)?.enabled()?;
    #[cfg(not(windows))]
    let enabled = app.autolaunch().is_enabled()?;
    Ok(enabled)
}
fn startup(app: &AppHandle, enabled: bool) -> Result<()> {
    ensure!(
        std::env::var_os("DOTMORN_PROFILE").is_none(),
        "独立测试目录不修改系统启动项。"
    );
    #[cfg(windows)]
    login(app)?.set(enabled)?;
    #[cfg(not(windows))]
    if enabled {
        app.autolaunch().enable()?
    } else {
        app.autolaunch().disable()?
    }
    Ok(())
}
fn configure(w: &WebviewWindow, input: &V) -> Result<V> {
    let app = w.app_handle();
    let d = app.state::<Desktop>();
    ensure!(
        !d.configuring.swap(true, Ordering::AcqRel),
        "托盘设置正在更新"
    );
    let old = lock(&d.prefs).clone();
    let result = (|| -> Result<()> {
        let mut opts = serde_json::from_value::<Options>(input.clone()).context("托盘设置无效")?;
        opts.normalize();
        if opts.enabled {
            create(app)?
        }
        if opts.startup != old.startup {
            startup(app, opts.startup)?
        }
        if let Err(e) = app.state::<Engine>().configure("tray.json", &json!(opts)) {
            if opts.startup != old.startup {
                let _ = startup(app, old.startup);
            }
            return Err(e);
        }
        *lock(&d.prefs) = opts.clone();
        if !opts.enabled {
            if !w.is_visible()? {
                restore(app);
            }
            if let Some(icon) = app.tray_by_id(ID) {
                icon.set_visible(false)?
            }
        }
        w.emit_to(
            "main",
            "tray:background",
            vec![w.is_visible()? || opts.sync],
        )?;
        refresh(app)?;
        Ok(())
    })();
    if result.is_err() && !old.enabled {
        if let Some(tray) = app.tray_by_id(ID) {
            let _ = tray.set_visible(false);
        }
    }
    d.configuring.store(false, Ordering::Release);
    result?;
    Ok(V::Null)
}
pub fn tray(w: &WebviewWindow, r: &Request) -> Result<V> {
    let app = w.app_handle();
    let d = app.state::<Desktop>();
    let opts = lock(&d.prefs).clone();
    match r.op.as_str() {
        "get" => Ok(json!(opts)),
        "set" => configure(w, r.value(0)),
        "auto" => Ok(json!(opts.sync || w.is_visible()?)),
        #[cfg(windows)]
        "memory" => memory_target(w, r.value(0).as_bool()),
        "minimize" => {
            if !opts.minimize || hide(app).is_err() {
                w.minimize()?
            }
            Ok(V::Null)
        }
        "status" => {
            let a = r.value(0);
            *lock(&d.report) = Report {
                root: a["root"].as_str().unwrap_or_default().into(),
                caption: a["caption"]
                    .as_str()
                    .unwrap_or_default()
                    .chars()
                    .filter(|c| !c.is_control())
                    .take(128)
                    .collect(),
                can_sync: a["canSync"] == true,
                conflict: a["conflict"] == true,
            };
            refresh(app)?;
            Ok(V::Null)
        }
        _ => anyhow::bail!("未知托盘操作"),
    }
}
pub fn event(w: &tauri::Window, e: &WindowEvent) {
    let app = w.app_handle();
    let Some(state) = app.try_state::<Desktop>() else {
        return;
    };
    let options = lock(&state.prefs).clone();
    match e {
        WindowEvent::CloseRequested { api, .. } => {
            // A successfully hidden window remains open. Only ask the editor
            // to save and quit when there is no usable tray.
            let hidden = options.close && app.tray_by_id(ID).is_some() && hide(app).is_ok();
            if hidden
                || w.emit_to("main", "window:request-close", Vec::<V>::new())
                    .is_ok()
            {
                api.prevent_close();
            }
        }
        WindowEvent::Resized(_) if options.minimize && w.is_minimized().unwrap_or(false) => {
            let _ = hide(app);
        }
        _ => {}
    }
}
fn read_options(app: &AppHandle) -> Options {
    app.state::<Engine>()
        .preference("tray.json", V::Null)
        .ok()
        .and_then(|v| serde_json::from_value::<Options>(v).ok())
        .unwrap_or_default()
}

#[cfg(windows)]
pub fn low_memory(app: &AppHandle) -> bool {
    lock(&app.state::<Desktop>().prefs).low_memory
}

// Read tray and compositor preferences once, before the first WebView starts.
pub fn prepare(app: &AppHandle) {
    let mut opt = read_options(app);
    opt.normalize();
    app.manage(Desktop {
        prefs: Mutex::new(opt),
        handles: Default::default(),
        report: Default::default(),
        configuring: false.into(),
        quitting: false.into(),
    });
}

// Use the same decision for initial WebView visibility and tray setup. A
// disabled tray normalizes quiet to false, even for the legacy login command.
pub fn quiet_launch(app: &AppHandle) -> bool {
    lock(&app.state::<Desktop>().prefs).quiet
        && std::env::args_os().any(|s| s == "--dotmorn-one-login" || s == "--dottask-login")
}

pub fn setup(app: &AppHandle) -> Result<()> {
    let mut opt = lock(&app.state::<Desktop>().prefs).clone();
    let quiet = quiet_launch(app);
    let show = || -> Result<()> {
        if let Some(w) = app.get_webview_window("main") {
            if !w.is_visible()? {
                w.show()?;
            }
            app.state::<startup::Timing>().mark("showMs");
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
pub fn quick(app: &AppHandle, r: &Request) -> Result<V> {
    let quick = app.state::<QuickAdd>();
    if r.op == "get" {
        return Ok(lock(&quick.state).clone());
    }
    ensure!(
        matches!(r.op.as_str(), "set" | "restore"),
        "无效的快捷键操作"
    );
    ensure!(
        !quick.changing.swap(true, Ordering::AcqRel),
        "正在注册快捷键"
    );
    let result = (|| -> Result<V> {
        let input = r.value(0);
        let enabled = input["enabled"].as_bool().context("快捷键设置无效")?;
        let accel = input["accelerator"].as_str().unwrap_or("").trim();
        ensure!(
            !accel.is_empty() && accel.len() <= 64,
            "请输入有效的快捷键组合"
        );
        let settings = json!({"enabled":enabled,"accelerator":accel});
        let previous = lock(&quick.state).clone();
        let old = previous["settings"]["accelerator"]
            .as_str()
            .filter(|_| previous["active"] == true)
            .and_then(|s| s.parse::<Shortcut>().ok());
        let key = accel
            .parse::<Shortcut>()
            .ok()
            .filter(|k| !k.mods.is_empty());
        #[cfg(target_os = "linux")]
        if wayland::required() {
            return wayland::change(app, settings, key, r.op == "set");
        }
        let manager = app.global_shortcut();
        let mut error = V::Null;
        let mut active = false;
        if enabled {
            if let Some(k) = key {
                if old == Some(k)
                    || manager
                        .on_shortcut(k, |app, _, e| {
                            if e.state == ShortcutState::Pressed {
                                restore(app);
                                let _ = app.emit_to("main", "task:quick-add", Vec::<V>::new());
                            }
                        })
                        .is_ok()
                {
                    active = true
                } else {
                    error = json!("快捷键已被其他程序占用，请更换组合键。")
                }
            } else {
                error = json!("快捷键格式无效，请使用如 CommandOrControl+Alt+Shift+T 的格式。")
            }
        }
        if r.op == "set" {
            if let Err(e) = app.state::<Engine>().configure("quick-add.json", &settings) {
                if active && key != old {
                    if let Some(k) = key {
                        let _ = manager.unregister(k);
                    }
                }
                return Err(e);
            }
        }
        if let Some(old) = old.filter(|k| !active || key != Some(*k)) {
            let _ = manager.unregister(old);
        }
        let state = json!({"settings":settings,"active":active,"error":error});
        *lock(&quick.state) = state.clone();
        Ok(state)
    })();
    quick.changing.store(false, Ordering::Release);
    result
}
fn setup_shortcut(app: &AppHandle) {
    let default = json!({"enabled":false,"accelerator":"CommandOrControl+Alt+Shift+T"});
    app.manage(QuickAdd {
        state: Mutex::new(json!({"settings":default,"active":false,"error":null})),
        ..Default::default()
    });
    let saved = app
        .state::<Engine>()
        .preference("quick-add.json", default.clone())
        .unwrap_or(default);
    let _ = quick(
        app,
        &Request {
            op: "restore".into(),
            args: vec![saved],
        },
    );
}
