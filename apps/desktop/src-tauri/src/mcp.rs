//! Integration points owned by the Tauri host. All client file selection is native.
use super::*;
use anyhow::{bail, ensure, Context, Result};
use dotmorn_core::{
    mcp::{
        self,
        clients::{self, Locations},
        Policy,
    },
    vault,
};
use std::{
    fs,
    io::Write,
    path::{Path, PathBuf},
    process::{Command, Stdio},
    time::{Duration, Instant},
};
use tauri_plugin_opener::OpenerExt;
const COMPANION: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/mcp-bin"));

#[cfg(windows)]
fn registered_apps() -> Vec<String> {
    use windows_registry::{CURRENT_USER, LOCAL_MACHINE};
    let mut apps = Vec::new();
    for root in [CURRENT_USER, LOCAL_MACHINE] {
        for key in [
            r"Software\Microsoft\Windows\CurrentVersion\Uninstall",
            r"Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall",
        ] {
            let Ok(dir) = root.open(key) else { continue };
            let Ok(keys) = dir.keys() else { continue };
            for sub in keys {
                if let Ok(name) = dir.open(sub).and_then(|k| k.get_string("DisplayName")) {
                    apps.push(name);
                }
            }
        }
    }
    apps
}

fn locations(window: &WebviewWindow, profile: &Path, _discover: bool) -> Result<Locations> {
    if std::env::var_os("DOTMORN_PROFILE").is_some() {
        return Ok(Locations::isolated(profile));
    }
    let paths = window.path();
    Ok(Locations {
        home: paths.home_dir()?,
        config: paths.config_dir()?,
        codex: std::env::var_os("CODEX_HOME")
            .map(PathBuf::from)
            .filter(|p| p.is_absolute()),
        #[cfg(windows)]
        programs: ["ProgramData", "ProgramFiles", "ProgramFiles(x86)"]
            .into_iter()
            .filter_map(std::env::var_os)
            .map(PathBuf::from)
            .chain(
                std::env::var_os("ProgramData")
                    .map(|d| PathBuf::from(d).join("Microsoft/Windows/Start Menu/Programs")),
            )
            .chain(std::env::var_os("LOCALAPPDATA").map(|d| PathBuf::from(d).join("Programs")))
            .collect(),
        #[cfg(not(windows))]
        programs: vec![
            "/usr/share/applications".into(),
            "/usr/local/share/applications".into(),
        ],
        #[cfg(windows)]
        registered: if _discover { registered_apps() } else { vec![] },
        #[cfg(not(windows))]
        registered: vec![],
        search: std::env::var_os("PATH")
            .map(|s| std::env::split_paths(&s).collect())
            .unwrap_or_default(),
    })
}

fn valid(file: &Path) -> bool {
    !COMPANION.is_empty()
        && mcp::regular(file).is_ok()
        && fs::metadata(file).is_ok_and(|m| m.len() == COMPANION.len() as u64)
        && fs::read(file).is_ok_and(|b| b == COMPANION)
}
fn install(profile: &Path) -> Result<()> {
    ensure!(
        !COMPANION.is_empty(),
        "本次构建未包含独立 MCP 服务，请先构建 dotmorn-mcp"
    );
    mcp::dir(profile)?;
    for legacy in [false, true] {
        let path = clients::binary(profile, legacy);
        if legacy && !path.try_exists()? {
            continue;
        }
        if !valid(&path) {
            if path.try_exists()? {
                mcp::regular(&path)?;
            }
            vault::atomic(&path, COMPANION).context("无法更新 MCP 服务，请先退出已连接的客户端")?;
        }
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            fs::set_permissions(&path, fs::Permissions::from_mode(0o700))?;
        }
        ensure!(valid(&path), "服务程序写入校验失败");
    }
    Ok(())
}
pub fn prepare(profile: &Path) -> Result<()> {
    if !profile.join("MCP/policy.json").is_file() {
        return Ok(());
    }
    let _lock = mcp::lock(profile)?;
    if Policy::load(profile)?.enabled {
        install(profile)?
    }
    Ok(())
}
fn test(profile: &Path) -> Result<String> {
    let file = clients::binary(profile, false);
    ensure!(valid(&file), "服务文件已变化");
    let mut cmd = Command::new(file);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000);
    }
    let mut child = cmd
        .arg("--stdio")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()?;
    {
        let mut input = child.stdin.take().context("无法启动自检")?;
        for msg in [
            json!({"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-11-25","clientInfo":{"name":"DotMorn One self-test","version":"1"},"capabilities":{}}}),
            json!({"jsonrpc":"2.0","method":"notifications/initialized"}),
            json!({"jsonrpc":"2.0","id":2,"method":"tools/list"}),
        ] {
            writeln!(input, "{msg}")?;
        }
    }
    let mut reader = child.stdout.take().context("服务输出不可用")?;
    let results = std::thread::spawn(move || {
        use std::io::Read;
        let mut text = String::new();
        reader.read_to_string(&mut text).map(|_| text)
    });
    let start = Instant::now();
    while child.try_wait()?.is_none() {
        if start.elapsed() > Duration::from_secs(8) {
            let _ = child.kill();
            let _ = child.wait();
            bail!("服务自检超时")
        }
        std::thread::sleep(Duration::from_millis(30))
    }
    let text = results.join().map_err(|_| anyhow::anyhow!("服务异常"))??;
    let response = text
        .lines()
        .filter_map(|s| serde_json::from_str::<V>(s).ok())
        .find(|v| v["id"] == 2)
        .context("服务未响应")?;
    let count = response["result"]["tools"]
        .as_array()
        .context("服务授权读取失败")?
        .len();
    Ok(format!("服务可用，已授权 {count} 个工具"))
}
pub fn manage(window: &WebviewWindow, engine: &Engine, r: &V) -> Result<V> {
    let profile = &engine.profile;
    let _lock = mcp::lock(profile)?;
    let dir = mcp::dir(profile)?;
    let op = r["op"].as_str().context("请求无效")?;
    if op == "save" {
        let p: Policy = serde_json::from_value(r["policy"].clone())?;
        p.check()?;
        if p.enabled {
            engine.session()?.authorize(&p.root)?;
            install(profile)?;
        }
        vault::atomic_json(&dir.join("policy.json"), &json!(p))?;
    }
    let policy = Policy::load(profile)?;
    let mut state = json!({"policy":policy});
    match op {
        "projects" => {
            state["projects"] = if let Ok(s) = engine.session() {
                json!(mcp::projects(profile, s.vault.root_str())?)
            } else {
                json!([])
            }
        }
        "status" | "save" => {
            state["toolCount"] = json!(if policy.enabled {
                policy.list().len()
            } else {
                0
            });
            state["ready"] = json!(valid(&clients::binary(profile, false)));
            let mut sessions = vec![];
            for entry in fs::read_dir(&dir)? {
                let entry = entry?;
                let file = entry.file_name();
                let name = file.to_string_lossy();
                if name
                    .strip_prefix("session-")
                    .and_then(|s| s.strip_suffix(".json"))
                    .is_none_or(|s| s.parse::<u32>().is_err())
                {
                    continue;
                }
                let Ok(info) = vault::strict_json(&entry.path()) else {
                    continue;
                };
                if info["client"] != "DotMorn One self-test"
                    && info["time"]
                        .as_i64()
                        .is_some_and(|t| vault::now().abs_diff(t) < 20_000)
                {
                    sessions.push(info["client"].clone())
                }
            }
            state["sessions"] = json!(sessions);
            state["logs"] = mcp::read_or(&dir.join("audit.json"), json!([]))?;
        }
        "test" => {
            ensure!(policy.enabled, "请先启用服务");
            install(profile)?;
            state["message"] = json!(test(profile)?)
        }
        "folder" => {
            let target = locations(window, profile, false)?
                .path(r["client"].as_str().context("客户端无效")?)?;
            let folder = target.parent().context("目录无效")?;
            ensure!(folder.is_dir(), "配置目录尚不存在");
            window
                .opener()
                .open_path(folder.to_string_lossy(), None::<&str>)?;
        }
        "detect" | "preview" | "apply" => {
            if op == "apply" && r["action"] == "install" {
                ensure!(policy.enabled, "请先启用服务");
                install(profile)?;
            }
            let targets = locations(window, profile, op == "detect")?;
            if op == "detect" {
                state["otherTools"] = json!(targets.other_tools());
            }
            state["reports"] = json!(clients::reports(profile, &targets, r, &policy)?)
        }
        _ => bail!("未知 MCP 操作"),
    }
    Ok(state)
}
