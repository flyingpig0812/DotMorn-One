use super::*;
use crate::i18n::text;

// GTK can create an invisible status item when the desktop shell has no
// app-indicator extension. In that case the close button must still work.
#[cfg(target_os = "linux")]
pub(super) fn ensure_tray_host() -> Result<()> {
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
pub(super) fn create(app: &AppHandle) -> Result<()> {
    #[cfg(target_os = "linux")]
    ensure_tray_host()?;
    if let Some(icon) = app.tray_by_id(ID) {
        icon.set_visible(true)?;
        return Ok(());
    }
    let menu = Menu::new(app)?;
    let mut labels = Vec::new();
    let mut item = |id: &'static str, enabled: bool| -> Result<MenuItem<Wry>> {
        let it = MenuItem::with_id(
            app,
            format!("dotmorn-{id}"),
            text(id),
            enabled,
            None::<&str>,
        )?;
        menu.append(&it)?;
        if !matches!(id, "caption" | "today" | "overdue" | "sync") {
            labels.push((id, it.clone()));
        }
        Ok(it)
    };
    let sep = || menu.append(&PredefinedMenuItem::separator(app)?);
    item("open", true)?;
    let caption = item("caption", false)?;
    sep()?;
    let note = item("note", false)?;
    let task = item("task", false)?;
    let daily = item("daily", false)?;
    let today = item("today", false)?;
    let overdue = item("overdue", false)?;
    sep()?;
    let sync = item("sync", false)?;
    item("settings", true)?;
    if cfg!(windows) {
        item("update", true)?;
    }
    sep()?;
    item("quit", true)?;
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
        labels,
        caption,
        sync,
        today: today.clone(),
        overdue: overdue.clone(),
        local: vec![note, task, daily, today, overdue],
    }));
    Ok(())
}
pub(super) fn refresh(app: &AppHandle) -> Result<()> {
    let state = app.state::<Desktop>();
    let opt = lock(&state.prefs).clone();
    if !opt.enabled {
        return Ok(());
    }
    let report = lock(&state.report).clone();
    let Some(items) = lock(&state.handles).clone() else {
        return Ok(());
    };
    for (key, item) in &items.labels {
        if item.text()? != text(key) {
            item.set_text(text(key))?;
        }
    }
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
        text("conflict")
    } else {
        text("sync")
    })?;
    items.sync.set_enabled(ready && report.can_sync)?;
    let counts = if opt.counts {
        session.and_then(|s| s.deadlines(&dotmorn_vault::today()))
    } else {
        None
    };
    for (item, title, n) in [
        (&items.today, text("today"), 0),
        (&items.overdue, text("overdue"), 1),
    ] {
        item.set_text(counts.map_or_else(|| title.into(), |c| format!("{title}  {}", c[n])))?;
    }
    Ok(())
}
pub(super) fn configure(w: &WebviewWindow, input: &V) -> Result<V> {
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
