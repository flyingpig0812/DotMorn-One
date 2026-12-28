//! The mobile service owns its internal libraries. Only native code receives
//! staging paths. Webviews may select a granted folder but cannot pass a URI.
use super::*;
use anyhow::{ensure, Result};
use dotmorn_core::mobile::{allowed, Libraries};
use std::path::{Path, PathBuf};

pub struct Phone {
    pub os: &'static str,
    folders: Libraries,
    #[cfg(all(debug_assertions, desktop))]
    fixture: PathBuf,
}

fn kind() -> Option<&'static str> {
    #[cfg(mobile)]
    {
        Some(std::env::consts::OS)
    }
    #[cfg(all(debug_assertions, desktop))]
    {
        std::env::var_os("DOTMORN_PROFILE")?;
        match std::env::var("DOTMORN_TEST_MOBILE").as_deref() {
            Ok("ios") => Some("ios"),
            Ok("android") => Some("android"),
            _ => None,
        }
    }
    #[cfg(all(not(debug_assertions), desktop))]
    {
        None
    }
}

pub fn prepare(app: &tauri::App, data: &Path) -> Result<PathBuf> {
    let Some(os) = kind() else {
        return Ok(data.to_owned());
    };
    std::fs::create_dir_all(data)?;
    app.manage(Phone {
        os,
        folders: Libraries::new(data)?,
        #[cfg(all(debug_assertions, desktop))]
        fixture: data.join("External"),
    });
    #[cfg(target_os = "android")]
    {
        let handle = app.handle().clone();
        dotmorn_storage::secret::register_android(move |body| {
            tauri_plugin_vault_access::call(&handle, "protect", body)
        })?;
    }
    Ok(data.join("Runtime"))
}

impl Phone {
    pub fn dispatch(
        &self,
        app: &tauri::AppHandle,
        e: &Engine,
        d: &str,
        r: &Request,
    ) -> Result<Option<V>> {
        ensure!(allowed(d, r), "移动端未开放此操作");
        // Keep native status and navigation bar contrast in step with the
        // saved theme. A missing OS styling facility must not block opening.
        #[cfg(mobile)]
        if d == "mobile" && r.op == "bootstrap" {
            let theme = e
                .execute(
                    "appearance",
                    &Request {
                        op: "get".into(),
                        args: vec![],
                    },
                )
                .unwrap_or_else(|_| json!("dark"));
            let _ = tauri_plugin_vault_access::call(app, "style", json!({"theme":theme}));
        } else if d == "appearance" && r.op == "set" {
            let reply = e.execute(d, r)?;
            let _ = tauri_plugin_vault_access::call(app, "style", json!({"theme":r.string(0)?}));
            return Ok(Some(reply));
        }
        if d != "mobile" {
            return Ok(None);
        }
        self.folders
            .request(e, r, |op, body| {
                #[cfg(mobile)]
                {
                    tauri_plugin_vault_access::call(app, op, body)
                }
                #[cfg(desktop)]
                {
                    let _ = app;
                    #[cfg(debug_assertions)]
                    {
                        self.fixture(op, body)
                    }
                    #[cfg(not(debug_assertions))]
                    {
                        let _ = (op, body);
                        anyhow::bail!("仅限移动端")
                    }
                }
            })
            .map(Some)
    }

    // Debug desktop only, activated with both an explicit temporary profile
    // and DOTMORN_TEST_MOBILE. Used for deterministic WebView2 UI regressions.
    #[cfg(all(debug_assertions, desktop))]
    fn fixture(&self, op: &str, body: V) -> Result<V> {
        use dotmorn_vault as vault;
        use std::fs;
        fn copy(src: &Path, dst: &Path) -> Result<usize> {
            let mut skipped = 0;
            for item in fs::read_dir(src)? {
                let item = item?;
                let file = item.path();
                let name = item
                    .file_name()
                    .into_string()
                    .map_err(|_| anyhow::anyhow!("无效文件名"))?;
                ensure!(vault::plain(&fs::symlink_metadata(&file)?), "无效目录");
                if name.starts_with('.') {
                    skipped += 1;
                    continue;
                }
                vault::segment(&name)?;
                let target = dst.join(&name);
                if item.file_type()?.is_dir() {
                    fs::create_dir(&target)?;
                    skipped += copy(&file, &target)?;
                } else if dotmorn_core::mobile::TYPES
                    .split_whitespace()
                    .any(|t| t == vault::ext(&name))
                {
                    vault::regular(&file)?;
                    ensure!(!target.try_exists()?, "文件重名");
                    fs::copy(&file, &target)?;
                } else {
                    skipped += 1;
                }
            }
            Ok(skipped)
        }
        let marker = self.fixture.with_extension("grant");
        let exists = self.fixture.is_dir() && vault::plain(&fs::symlink_metadata(&self.fixture)?);
        match op {
            "grant" => {
                ensure!(exists, "已取消目录授权");
                fs::OpenOptions::new()
                    .create_new(true)
                    .write(true)
                    .open(&marker)
                    .or_else(|e| {
                        if e.kind() == std::io::ErrorKind::AlreadyExists {
                            fs::File::open(&marker)
                        } else {
                            Err(e)
                        }
                    })?;
            }
            "forget" => {
                if marker.exists() {
                    fs::remove_file(&marker)?;
                }
            }
            "inspect" => {}
            _ => {
                ensure!(marker.exists() && exists, "需要重新授权");
                let stage = Path::new(body["stage"].as_str().unwrap_or_default());
                if op == "collect" {
                    return Ok(json!({"skipped":copy(&self.fixture,stage)?}));
                }
                ensure!(op == "publish", "不支持的授权操作");
                let dir = self.fixture.join(body["name"].as_str().unwrap_or_default());
                fs::create_dir(&dir)?;
                copy(stage, &dir)?;
                return Ok(json!({"name":body["name"]}));
            }
        }
        Ok(json!({"granted":exists&&marker.exists(),"name":"测试目录"}))
    }
}
