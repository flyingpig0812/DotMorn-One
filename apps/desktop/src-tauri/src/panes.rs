//! A secondary editor inherits the main page via about:blank. It can only be
//! created after the active library issues a single-use reservation. Only the
//! main window can dispatch filesystem commands.
use super::*;
#[cfg(desktop)]
use anyhow::ensure;
use anyhow::{Context, Result};
#[cfg(desktop)]
use tauri::webview::NewWindowResponse;
#[cfg(desktop)]
use tauri::WebviewUrl;
use tauri::{App, WebviewWindowBuilder};
// WebView2 shares one browser environment across windows. Keep its arguments
// fixed for the entire session even if a new preference has just been saved.
#[cfg(windows)]
struct Compositor(bool);

#[cfg(windows)]
pub fn configure<'a, M: Manager<tauri::Wry>>(
    app: &tauri::AppHandle,
    builder: WebviewWindowBuilder<'a, tauri::Wry, M>,
) -> WebviewWindowBuilder<'a, tauri::Wry, M> {
    if app.state::<Compositor>().0 {
        builder.additional_browser_args(
            "--disable-features=msWebOOUI,msPdfOOUI --disable-gpu-compositing",
        )
    } else {
        builder
    }
}

pub fn create(app: &App) -> Result<()> {
    let config = app
        .config()
        .app
        .windows
        .iter()
        .find(|w| w.label == "main")
        .context("缺少主窗口配置")?;
    let (script, _theme) = startup::script(app);
    let builder = WebviewWindowBuilder::from_config(app, config)?.initialization_script(script);
    #[cfg(windows)]
    let builder = {
        app.manage(Compositor(desktop::low_memory(app.handle())));
        // Match the paper before WebView2's first paint, including quiet launches.
        let shade = if _theme == "dark" { 0x1c } else { 0xff };
        let paper = tauri::window::Color(shade, shade, shade, 255);
        // Build the regular controller in the foreground. Creating it hidden
        // defers part of WebView2 navigation until the next native show event.
        let builder = builder
            .background_color(paper)
            .visible(!desktop::quiet_launch(app.handle()));
        let builder = configure(app.handle(), builder);
        // Track only the first main-frame navigation. Neither the URL nor
        // the user's document is part of the startup measurements.
        let builder = builder.on_page_load(|window, load| {
            let mark = match load.event() {
                tauri::webview::PageLoadEvent::Started => "navigationStartedMs",
                tauri::webview::PageLoadEvent::Finished => "navigationFinishedMs",
            };
            window.state::<startup::Timing>().mark(mark);
        });
        // The resource callback is diagnostic only. Avoid the extra request
        // clone for normal profiles, especially when opening large media.
        if std::env::var_os("DOTMORN_PROFILE").is_some() {
            let handle = app.handle().clone();
            builder.on_web_resource_request(move |request, _| {
                if matches!(request.uri().path(), "/" | "/index.html") {
                    handle.state::<startup::Timing>().mark("documentReadyMs");
                }
            })
        } else {
            builder
        }
    };
    #[cfg(target_os = "macos")]
    let builder = builder.decorations(true);
    #[cfg(desktop)]
    let builder = {
        let handle = app.handle().clone();
        builder.on_new_window(move |url, features| {
            if url.as_str() != "about:blank" {
                return NewWindowResponse::Deny;
            }
            let Ok(s) = handle.state::<Engine>().session() else {
                return NewWindowResponse::Deny;
            };
            let Some(id) = s.take_pane() else {
                return NewWindowResponse::Deny;
            };
            let builder =
                WebviewWindowBuilder::new(&handle, format!("pane-{id}"), WebviewUrl::External(url))
                    .window_features(features)
                    .title("DotMorn One")
                    .min_inner_size(480., 360.)
                    .on_navigation(|url| url.as_str() == "about:blank")
                    .on_new_window(|_, _| NewWindowResponse::Deny)
                    .on_document_title_changed(|w, t| {
                        let _ = w.set_title(&t);
                    });
            #[cfg(windows)]
            let builder = configure(&handle, builder);
            match builder.build() {
                Ok(window) => NewWindowResponse::Create { window },
                Err(_) => NewWindowResponse::Deny,
            }
        })
    };
    builder.build()?;
    Ok(())
}
#[cfg(desktop)]
pub fn drop_pane(w: &WebviewWindow, r: &Request) -> Result<V> {
    let id = r.string(0)?;
    ensure!(uuid::Uuid::parse_str(id).is_ok(), "窗口编号无效");
    let e = w.state::<Engine>();
    if e.session().is_ok() {
        e.execute("work", r)?;
    }
    if let Some(child) = w.app_handle().get_webview_window(&format!("pane-{id}")) {
        child.destroy()?;
    }
    Ok(V::Null)
}
