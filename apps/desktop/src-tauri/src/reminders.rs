use super::*;
use anyhow::{bail, Result};
use tauri::AppHandle;
use tauri_plugin_notification::{NotificationExt, PermissionState};

fn notification(app: &AppHandle) -> tauri_plugin_notification::NotificationBuilder<tauri::Wry> {
    let builder = app.notification().builder();
    // Both packages put the executable in usr/bin. AppImage mounts its own
    // hicolor directory, which the desktop daemon cannot find by icon name.
    #[cfg(target_os = "linux")]
    if let Some(file) = std::env::current_exe()
        .ok()
        .and_then(|exe| {
            let bin = exe.parent()?;
            if !bin.ends_with("bin") {
                return None;
            }
            Some(
                bin.parent()?
                    .join("share/icons/hicolor/128x128/apps/dotmorn-one.png"),
            )
        })
        .filter(|path| path.is_file())
        .and_then(|path| path.into_os_string().into_string().ok())
    {
        return builder.icon(file);
    }
    builder
}

fn permitted(app: &AppHandle, ask: bool) -> Result<bool> {
    #[cfg(windows)]
    if notifications::installed() {
        return Ok(notifications::permitted());
    }
    let api = app.notification();
    let value = if ask {
        api.request_permission()?
    } else {
        api.permission_state()?
    };
    Ok(value == PermissionState::Granted)
}
pub fn bind(app: &AppHandle) -> Result<()> {
    let handle = app.clone();
    app.notification().on_action(move |event| {
        if event.action_id() != "tap" {
            return;
        }
        let Some(n) = event.notification() else {
            return;
        };
        let Some(key) = n.extra().get("library").and_then(V::as_str) else {
            return;
        };
        let Ok(s) = handle.state::<Engine>().session() else {
            return;
        };
        if s.vault.key != key || s.check().is_err() {
            return;
        }
        #[cfg(desktop)]
        desktop::restore(&handle);
        let filter = n.extra().get("filter").cloned().unwrap_or_default();
        let _ = handle.emit_to(
            "main",
            "task-reminder:open",
            vec![json!(s.vault.root), filter],
        );
    })?;
    Ok(())
}
fn show(
    app: &AppHandle,
    library: &str,
    title: &str,
    body: &str,
    filter: Option<&str>,
) -> Result<()> {
    #[cfg(windows)]
    if notifications::installed() {
        return notifications::show(app, library, title, body, filter);
    }
    let builder = notification(app)
        .title(title)
        .body(body)
        .extra("library", library);
    let builder = match filter {
        Some(value) => builder.extra("filter", value),
        None => builder,
    };
    builder.show()?;
    Ok(())
}
pub fn notify(app: &AppHandle, r: &Request) -> Result<V> {
    let session = app.state::<Engine>().session()?;
    session.authorize(r.string(0)?)?;
    match r.op.as_str() {
        "status" | "configure" => Ok(json!(if permitted(app, r.op == "configure")? {
            "ready"
        } else {
            "unsupported"
        })),
        "test" => {
            if !permitted(app, false)? {
                bail!("请先允许系统通知。")
            }
            show(
                app,
                &session.vault.key,
                "DotMorn One",
                crate::i18n::text("test"),
                None,
            )?;
            Ok(V::Null)
        }
        _ => bail!("未知通知操作"),
    }
}
pub fn check(app: &AppHandle, r: Option<&Request>) -> Result<V> {
    let session = app.state::<Engine>().session()?;
    let (op, value) = if let Some(r) = r {
        session.authorize(r.string(0)?)?;
        (r.op.as_str(), r.value(1))
    } else {
        ("tick", &V::Null)
    };
    let result = session.reminder(op, value, chrono::Local::now())?;
    session.check()?;
    if result.changed {
        let _ = app.emit_to("main", "task-reminder:changed", vec![&result.state]);
    }
    if result.notify && permitted(app, false).unwrap_or(false) {
        let a = &result.state["summary"];
        let filter = if a["dueToday"] == 0 {
            "已逾期"
        } else {
            "今天到期"
        };
        if show(
            app,
            &session.vault.key,
            crate::i18n::text("reminder"),
            &crate::i18n::text("counts")
                .replace("{{due}}", &a["dueToday"].to_string())
                .replace("{{late}}", &a["overdue"].to_string()),
            Some(filter),
        )
        .is_err()
        {
            eprintln!("任务通知发送失败，仍可在应用内查看提醒");
        }
    }
    Ok(result.state)
}
