//! Rust-only access to a single folder grant. No JavaScript plugin commands.
#![cfg(any(target_os = "android", target_os = "ios"))]
use serde_json::Value;
use tauri::{
    plugin::{Builder, PluginHandle, TauriPlugin},
    AppHandle, Manager, Runtime,
};

#[cfg(target_os = "ios")]
tauri::ios_plugin_binding!(init_plugin_vault_access);

struct Access<R: Runtime>(PluginHandle<R>);

pub fn init<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("vault-access")
        .setup(|app, api| {
            #[cfg(target_os = "android")]
            let handle = api.register_android_plugin("app.dotmorn.access", "VaultAccessPlugin")?;
            #[cfg(target_os = "ios")]
            let handle = api.register_ios_plugin(init_plugin_vault_access)?;
            app.manage(Access(handle));
            Ok(())
        })
        .build()
}

pub fn call<R: Runtime>(app: &AppHandle<R>, op: &str, body: Value) -> anyhow::Result<Value> {
    anyhow::ensure!(
        matches!(
            op,
            "grant" | "inspect" | "forget" | "publish" | "collect" | "protect" | "style"
        ),
        "未知操作"
    );
    let plugin = app
        .try_state::<Access<R>>()
        .ok_or_else(|| anyhow::anyhow!("系统文件服务尚未准备好"))?;
    plugin
        .0
        .run_mobile_plugin::<Value>(op, body)
        .map_err(|e| anyhow::anyhow!("{e}"))
}
