use super::*;

#[cfg(windows)]
pub(super) fn login(app: &AppHandle) -> Result<crate::login::Login<'_>> {
    crate::login::Login::new(&app.package_info().name, &std::env::current_exe()?)
}
pub(super) fn startup_enabled(app: &AppHandle) -> Result<bool> {
    #[cfg(windows)]
    let enabled = login(app)?.enabled()?;
    #[cfg(not(windows))]
    let enabled = app.autolaunch().is_enabled()?;
    Ok(enabled)
}
pub(super) fn startup(app: &AppHandle, enabled: bool) -> Result<()> {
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
