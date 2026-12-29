use super::*;

// This operation is only a hint. The editor, sync and reminders must keep running.
// The main-thread callback owns the COM interfaces, including on older runtimes
// where ICoreWebView2_19 isn't available. No COM interface crosses threads.
#[cfg(windows)]
pub(super) fn memory_target(w: &WebviewWindow, idle: Option<bool>) -> Result<V> {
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

pub fn active_main_window(w: &WebviewWindow) -> Result<bool> {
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
pub(super) fn hide(app: &AppHandle) -> Result<()> {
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
