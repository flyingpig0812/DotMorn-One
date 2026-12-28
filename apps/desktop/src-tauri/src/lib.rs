mod files;
#[cfg(windows)]
mod login;
#[cfg(windows)]
mod notifications;
#[cfg(windows)]
pub use notifications::serve as serve_notifications;
#[cfg(target_os = "macos")]
mod macos;
mod mobile;
mod panes;
mod startup;
use dotmorn_core::profiles::Profiles;
#[cfg(desktop)]
mod desktop;
#[cfg(desktop)]
mod incoming;
#[cfg(desktop)]
mod mcp;
#[cfg(desktop)]
mod printing;
#[cfg(desktop)]
mod reminders;
#[cfg(desktop)]
mod transfer;
#[cfg(desktop)]
mod update;
use dotmorn_core::{Engine, Request};
use serde::Serialize;
use serde_json::{json, Value as V};
use std::sync::Arc;
use tauri::{Emitter, Manager, WebviewWindow, WindowEvent};

#[derive(Serialize, Debug)]
struct Failure {
    code: &'static str,
    message: String,
}
impl From<anyhow::Error> for Failure {
    fn from(e: anyhow::Error) -> Self {
        let code = match e.downcast_ref::<std::io::Error>().map(|e| e.kind()) {
            Some(std::io::ErrorKind::NotFound) => "NOT_FOUND",
            Some(std::io::ErrorKind::PermissionDenied) => "PERMISSION_DENIED",
            Some(std::io::ErrorKind::AlreadyExists) => "ALREADY_EXISTS",
            _ => "REQUEST_FAILED",
        };
        Self {
            code,
            message: e.to_string(),
        }
    }
}

fn native(window: &WebviewWindow, domain: &str, r: &Request) -> anyhow::Result<V> {
    let app = window.app_handle();
    let engine = app.state::<Engine>();
    if let Some(phone) = app.try_state::<mobile::Phone>() {
        if let Some(result) = phone.dispatch(app, &engine, domain, r)? {
            return Ok(result);
        }
    }
    match (domain, r.op.as_str()) {
        #[cfg(desktop)]
        ("mcp", "manage") => mcp::manage(window, &engine, r.value(0)),
        #[cfg(mobile)]
        ("mcp", "manage") => Ok(
            json!({"policy":dotmorn_core::mcp::Policy::default(),"ready":false,"projects":[],"message":"MCP 标准输入输出服务仅适用于桌面端"}),
        ),
        #[cfg(desktop)]
        ("work", "dropPane") => panes::drop_pane(window, r),
        #[cfg(desktop)]
        ("work", "transfer") => transfer::handle(window, r),
        #[cfg(desktop)]
        ("work", "open-associated" | "has-associated") => incoming::request(window, r),
        #[cfg(desktop)]
        ("task-reminder", _) => reminders::check(app, Some(r)),
        #[cfg(windows)]
        ("task-notification", "take") => notifications::take(window),
        #[cfg(desktop)]
        ("task-notification", _) => reminders::notify(app, r),
        #[cfg(desktop)]
        ("task-quick-add", "get" | "set") => desktop::quick(app, r),
        #[cfg(desktop)]
        ("updates", "command") | ("about", "verify" | "check") | ("network", "test") => {
            update::request(window, domain, r)
        }
        #[cfg(desktop)]
        ("vault", "restore") => app.state::<startup::Restore>().take(&engine, r),
        #[cfg(desktop)]
        ("work", "startup-timing") => Ok(app.state::<startup::Timing>().snapshot()),
        ("work", "profile-id") => Ok(app.state::<Profiles>().id().into()),
        #[cfg(desktop)]
        ("work", "profiles") => app.state::<Profiles>().request(r.string(0)?, r.value(1)),
        ("about", "notices") => Ok(include_str!(concat!(env!("OUT_DIR"), "/notices.txt")).into()),
        #[cfg(desktop)]
        ("about", "details") => Ok(
            json!({"version":env!("CARGO_PKG_VERSION"),"platform":std::env::consts::OS,"arch":std::env::consts::ARCH,"electron":"Tauri 2","chrome":tauri::webview_version().unwrap_or_default(),"node":"—","profile":engine.profile,"program":std::env::current_exe()?,"upgrade":if app.state::<Profiles>().warning{"配置选择记录异常，已使用默认配置"}else if app.state::<Profiles>().id().is_empty(){"当前使用独立的本机配置"}else{"当前使用旧版配置的迁移副本"},"pending":update::drafts(&engine)?}),
        ),
        #[cfg(desktop)]
        ("tray", _) => desktop::tray(window, r),
        #[cfg(mobile)]
        ("tray", "auto") => Ok(json!(
            window.is_visible()?
                || engine.execute(
                    "tray",
                    &Request {
                        op: "get".into(),
                        args: vec![]
                    }
                )?["sync"]
                    == true
        )),
        #[cfg(desktop)]
        ("layout", "reset") => {
            window.unmaximize()?;
            window.center()?;
            Ok(V::Null)
        }
        _ => files::file(window, domain, r),
    }
}

// Explicit command list, with the same privilege checks for every domain. No generic file or shell plugin.
macro_rules! commands {
    ($($name:ident => $domain:literal),+ $(,)?)=>{
        $(#[tauri::command]
        async fn $name(window:WebviewWindow,request:Request)->Result<V,Failure>{
            if window.label()!="main"{return Err(Failure{code:"FORBIDDEN",message:"窗口未授权".into()})}
            tauri::async_runtime::spawn_blocking(move||native(&window,$domain,&request)).await
                .map_err(|_|Failure{code:"WORKER",message:"后台执行异常".into()})?.map_err(Into::into)
        })+
        fn handlers()->impl Fn(tauri::ipc::Invoke<tauri::Wry>)->bool+Send+Sync+'static{
            tauri::generate_handler![allow_close,$($name),+]
        }
    }
}
commands! {
    about_command => "about",
    appearance_command => "appearance",
    base_command => "base",
    drafts_command => "drafts",
    files_command => "files",
    git_command => "git",
    knowledge_command => "knowledge",
    layout_command => "layout",
    library_command => "library",
    link_command => "link",
    mcp_command => "mcp",
    mobile_command => "mobile",
    network_command => "network",
    properties_command => "properties",
    sync_command => "sync",
    task_notification_command => "task-notification",
    task_quick_add_command => "task-quick-add",
    task_reminder_command => "task-reminder",
    tray_command => "tray",
    updates_command => "updates",
    vault_command => "vault",
    work_command => "work",
}
#[tauri::command]
fn allow_close(window: WebviewWindow) -> Result<(), String> {
    if window.label() != "main" {
        return Err("无效请求".into());
    }
    #[cfg(desktop)]
    for (label, w) in window.app_handle().webview_windows() {
        if label.starts_with("print-") || label.starts_with("pane-") {
            let _ = w.destroy();
        }
    }
    window.destroy().map_err(|e| e.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[cfg(desktop)]
    let timing = startup::Timing::start();
    let context = tauri::generate_context!();
    #[cfg(any(windows, target_os = "linux"))]
    let context = startup::isolated_context(context);
    let builder = tauri::Builder::default();
    #[cfg(windows)]
    let builder = builder.manage(notifications::Activations::default());
    #[cfg(mobile)]
    let builder = builder.plugin(tauri_plugin_vault_access::init());
    #[cfg(desktop)]
    let builder = builder
        .manage(timing)
        .manage(printing::Pages::default())
        .register_uri_scheme_protocol("dt-print", |ctx, r| {
            printing::page(ctx.app_handle(), ctx.webview_label(), r.uri().path())
        })
        .manage(incoming::Incoming::default())
        .plugin(tauri_plugin_single_instance::init(|app, args, _| {
            desktop::restore(app);
            incoming::receive(app, args.into_iter().map(std::path::PathBuf::from));
        }))
        .plugin(
            tauri_plugin_window_state::Builder::default()
                .with_filename(desktop::state_file())
                .with_state_flags(
                    tauri_plugin_window_state::StateFlags::SIZE
                        | tauri_plugin_window_state::StateFlags::POSITION
                        | tauri_plugin_window_state::StateFlags::MAXIMIZED,
                )
                .build(),
        )
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build());
    #[cfg(all(desktop, not(windows)))]
    let builder = builder.plugin(
        tauri_plugin_autostart::Builder::new()
            .args(["--dotmorn-one-login"])
            .build(),
    );
    builder
        .plugin(tauri_plugin_dialog::init())
        .register_asynchronous_uri_scheme_protocol("dt-media", |ctx, request, responder| {
            let app = ctx.app_handle().clone();
            tauri::async_runtime::spawn_blocking(move || {
                let res = files::media(&app, request).unwrap_or_else(|_| {
                    tauri::http::Response::builder()
                        .status(404)
                        .body(vec![])
                        .unwrap()
                });
                responder.respond(res)
            });
        })
        .setup(|app| {
            #[cfg(desktop)]
            app.state::<startup::Timing>().mark("setupMs");
            #[cfg(windows)]
            startup::TestConfig::track(app);
            let profile = std::env::var_os("DOTMORN_PROFILE")
                .map(std::path::PathBuf::from)
                .unwrap_or(app.path().app_data_dir()?);
            let profile = mobile::prepare(app, &profile)?;
            let legacy = if std::env::var_os("DOTMORN_PROFILE").is_some() {
                profile.join("test-appdata")
            } else {
                app.path().config_dir()?
            };
            let profiles = Profiles::new(&profile, &legacy)?;
            let profile = profiles.current()?;
            app.manage(profiles);
            let h = app.handle().clone();
            let engine = Engine::new(
                &profile,
                Arc::new(move |name, data| {
                    let _ = h.emit_to("main", name, data);
                }),
            )?;
            #[cfg(desktop)]
            if engine.profile.join("MCP/policy.json").is_file() {
                // Preparing the companion verifies a whole executable. Like
                // explicit MCP configuration it holds the per-profile lock.
                let profile = engine.profile.clone();
                tauri::async_runtime::spawn_blocking(move || {
                    if mcp::prepare(&profile).is_err() {
                        eprintln!("MCP 组件更新失败，请在设置中测试服务")
                    }
                });
            }
            app.manage(engine);
            #[cfg(desktop)]
            let phone = app.try_state::<mobile::Phone>().is_some();
            #[cfg(all(desktop, not(windows)))]
            if !phone {
                startup::Restore::start(app);
            }
            #[cfg(desktop)]
            {
                desktop::prepare(app.handle());
                app.state::<startup::Timing>().mark("beforeWebViewMs");
            }
            panes::create(app)?;
            #[cfg(desktop)]
            app.state::<startup::Timing>().mark("webViewMs");
            #[cfg(desktop)]
            {
                desktop::setup(app.handle())?;
                if !phone {
                    // Avoid competing with WebView2's user data initialization
                    // for disk and CPU. Restore still overlaps document loading.
                    #[cfg(windows)]
                    startup::Restore::start(app);
                    update::setup(app.handle());
                    reminders::bind(app.handle())?;
                }
                #[cfg(target_os = "macos")]
                macos::install(app.handle())?;
                app.state::<startup::Timing>().mark("desktopMs");
                incoming::receive(
                    app.handle(),
                    std::env::args_os().skip(1).map(std::path::PathBuf::from),
                );
            }
            #[cfg(mobile)]
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.show();
            }
            Ok(())
        })
        .on_window_event(|w, event| {
            #[cfg(desktop)]
            if let (Some(id), WindowEvent::CloseRequested { api, .. }) =
                (w.label().strip_prefix("pane-"), event)
            {
                if w.emit_to("main", "pane-close", vec![id.to_owned()]).is_ok() {
                    api.prevent_close()
                }
            }
            if w.label() == "main" {
                #[cfg(desktop)]
                desktop::event(w, event);
                #[cfg(mobile)]
                if let WindowEvent::CloseRequested { api, .. } = event {
                    if w.emit_to("main", "window:request-close", Vec::<V>::new())
                        .is_ok()
                    {
                        api.prevent_close();
                    }
                }
            }
        })
        .invoke_handler(handlers())
        .build(context)
        .expect("DotMorn One startup")
        .run(|_app, _event| {
            #[cfg(windows)]
            if matches!(_event, tauri::RunEvent::Exit) {
                startup::TestConfig::finish(_app);
            }
            #[cfg(target_os = "linux")]
            if matches!(_event, tauri::RunEvent::Exit) {
                desktop::wayland::stop(_app);
            }
            #[cfg(target_os = "macos")]
            macos::event(_app, _event);
        });
}
