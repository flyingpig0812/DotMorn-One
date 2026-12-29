//! OS integration is local to the installation. Never accept a path, command,
//! registry key, desktop ID or arbitrary extension from a webview.
#[cfg(target_os = "linux")]
mod linux;
mod model;
#[cfg(windows)]
mod windows;

use super::{Request, WebviewWindow, V};
use anyhow::{ensure, Result};
use model::*;
use std::sync::Mutex;

pub fn request(window: &WebviewWindow, r: &Request) -> Result<V> {
    static LOCK: Mutex<()> = Mutex::new(());
    let action = Action::parse(&r.args)?;
    if action != Action::Status {
        ensure!(
            crate::desktop::active_main_window(window)?,
            "请在主窗口进行文件关联操作"
        );
    }
    let _guard = LOCK.lock().unwrap_or_else(|err| err.into_inner());
    #[cfg(windows)]
    let status = windows::run(action)?;
    #[cfg(target_os = "linux")]
    let status = linux::run(action)?;
    Ok(serde_json::to_value(status)?)
}
