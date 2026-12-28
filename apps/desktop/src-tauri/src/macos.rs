//! Keep Cmd+Q on the same save / quit path as the tray. Cmd+W remains a
//! tab action in the editor. Closing the native window follows tray settings.
use super::*;
use tauri::{
    menu::{Menu, MenuItem, SubmenuBuilder},
    AppHandle, RunEvent,
};

pub fn install(app: &AppHandle) -> anyhow::Result<()> {
    let quit = MenuItem::with_id(app, "app-quit", "退出 DotMorn One", true, Some("Cmd+Q"))?;
    let settings = MenuItem::with_id(app, "app-settings", "设置…", true, Some("Cmd+,"))?;
    let application = SubmenuBuilder::new(app, "DotMorn One")
        .about(None)
        .separator()
        .item(&settings)
        .separator()
        .services()
        .separator()
        .hide()
        .hide_others()
        .show_all()
        .separator()
        .item(&quit)
        .build()?;
    let edit = SubmenuBuilder::new(app, "编辑")
        .undo()
        .redo()
        .separator()
        .cut()
        .copy()
        .paste()
        .select_all()
        .build()?;
    let window = SubmenuBuilder::new(app, "窗口")
        .minimize()
        .maximize()
        .fullscreen()
        .build()?;
    app.set_menu(Menu::with_items(app, &[&application, &edit, &window])?)?;
    app.on_menu_event(|app, event| match event.id().as_ref() {
        "app-quit" => desktop::activate(app, "quit"),
        "app-settings" => desktop::activate(app, "settings"),
        _ => {}
    });
    Ok(())
}

pub fn event(app: &AppHandle, event: RunEvent) {
    match event {
        RunEvent::Opened { urls } => {
            desktop::restore(app);
            incoming::receive(
                app,
                urls.into_iter().filter_map(|url| url.to_file_path().ok()),
            );
        }
        RunEvent::Reopen { .. } => desktop::restore(app),
        RunEvent::ExitRequested {
            api, code: None, ..
        } if app.get_webview_window("main").is_some() => {
            api.prevent_exit();
            desktop::activate(app, "quit")
        }
        _ => {}
    }
}
