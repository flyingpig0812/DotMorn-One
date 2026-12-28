use super::*;
use anyhow::{ensure, Context, Result};
#[cfg(desktop)]
use dotmorn_update::verify;
use dotmorn_update::Manager as Updater;
use std::time::Duration;

pub fn setup(app: &tauri::AppHandle) {
    let h = app.clone();
    #[cfg(target_os = "linux")]
    let bundle = match tauri::utils::platform::bundle_type() {
        Some(tauri::utils::config::BundleType::Deb) => Some("deb"),
        Some(tauri::utils::config::BundleType::AppImage) => Some("appimage"),
        _ => None,
    };
    #[cfg(not(target_os = "linux"))]
    let bundle = None;
    let service = Updater::open(
        &app.state::<Engine>().profile,
        Arc::new(move |value| {
            let _ = h.emit_to("main", "updates:status", vec![value]);
        }),
        bundle,
    );
    let Ok(service) = service else {
        eprintln!("无法打开更新目录，请检查应用数据目录的权限");
        return;
    };
    let service = Arc::new(service);
    app.manage(service.clone());
    if !cfg!(all(
        any(windows, target_os = "linux"),
        target_arch = "x86_64"
    )) || dotmorn_update::KEY.is_none()
        || cfg!(debug_assertions)
    {
        return;
    }
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_secs(15));
        let mut launch = true;
        loop {
            if service.due(launch) {
                let _ = service.command("check", &V::Null);
            }
            launch = false;
            std::thread::sleep(Duration::from_secs(30 * 60));
        }
    });
}
pub fn drafts(e: &Engine) -> Result<bool> {
    let Ok(s) = e.session() else { return Ok(false) };
    let d = s.vault.draft_list()?;
    Ok(d["damaged"] != 0
        || d["notice"] != ""
        || d["items"].as_array().is_some_and(|a| !a.is_empty()))
}

fn active_main_window(w: &WebviewWindow) -> Result<bool> {
    if w.label() != "main" || !w.is_visible()? || w.is_minimized()? {
        return Ok(false);
    }
    #[cfg(windows)]
    {
        // WebView2 can hold keyboard focus in a child HWND. Compare the actual
        // foreground top-level window with the caller, not a cached focus bit.
        let main = w.hwnd()?;
        // SAFETY: GetForegroundWindow takes no arguments and returns a borrowed
        // handle. We only compare its value and never dereference or close it.
        let foreground = unsafe { windows::Win32::UI::WindowsAndMessaging::GetForegroundWindow() };
        Ok(!main.0.is_null() && foreground == main)
    }
    #[cfg(not(windows))]
    {
        Ok(w.is_focused()?)
    }
}

pub fn request(w: &WebviewWindow, d: &str, r: &Request) -> Result<V> {
    use dotmorn_sync::network::Network;
    let updater = w.try_state::<Arc<Updater>>().context("更新目录不可用")?;
    let e = w.state::<Engine>();
    match (d, r.op.as_str()) {
        #[cfg(target_os = "linux")]
        ("updates", "command") if r.string(0)? == "reveal" => {
            use tauri_plugin_opener::OpenerExt;
            ensure!(w.is_visible()? && w.is_focused()?, "请在主窗口查看更新包");
            let file = updater.verified_linux_package()?;
            w.opener()
                .reveal_item_in_dir(file)
                .context("无法打开文件管理器")?;
            updater.command("status", &V::Null)
        }
        ("updates", "command") if r.string(0)? == "install" => {
            ensure!(active_main_window(w)?, "请在主窗口确认安装");
            let session = e.session().ok();
            let _lock = session.as_ref().map(|s| s.writing()).transpose()?;
            ensure!(!drafts(&e)?, "仍有未恢复的草稿，请先处理");
            if let Some(s) = session {
                ensure!(
                    !s.sync()?.busy()
                        && !matches!(s.jobs.progress().state.as_str(), "进行中" | "已暂停"),
                    "请等后台任务完成后再安装"
                );
            }
            updater.install()?;
            for (label, child) in w.app_handle().webview_windows() {
                if label != "main" {
                    let _ = child.destroy();
                }
            }
            w.destroy()?;
            Ok(V::Null)
        }
        ("updates", "command") => updater.command(r.string(0)?, r.value(1)),
        ("network", "test") => updater.probe(r.value(0)),
        ("about", "check") => {
            dotmorn_update::check_release(&Network::load(&e.profile)?, r.string(0)?)
        }
        #[cfg(desktop)]
        ("about", "verify") => {
            use tauri_plugin_dialog::DialogExt;
            let digest = r.string(0)?.trim().to_ascii_lowercase();
            ensure!(verify::digest_valid(&digest), "请输入完整的 SHA-256 校验值");
            let Some(file) = w
                .dialog()
                .file()
                .set_parent(w)
                .set_title("选择需要校验的安装包或 ZIP")
                .add_filter("DotMorn One", &["exe", "zip", "dmg", "deb", "AppImage"])
                .blocking_pick_file()
            else {
                return Ok(V::Null);
            };
            Ok((verify::hash(&file.into_path()?)? == digest).into())
        }
        _ => anyhow::bail!("当前平台不支持此操作"),
    }
}
