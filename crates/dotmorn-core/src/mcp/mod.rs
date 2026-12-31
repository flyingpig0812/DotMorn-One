//! Stateless API for stdio clients. Re-read the policy on every call, including on an
//! already connected session. The server never trusts a root, grant, or absolute path from a tool.
use super::*;
use dotmorn_index::{fold, Preferences};
use dotmorn_storage::statistics::Statistics;
use serde::Serialize;
use std::{collections::BTreeMap, sync::LazyLock, time::Instant};
use vault::{
    atomic_json, checked_dir, ext, filename, parent, revision, stem, strict_json, tasks, Note,
    Vault,
};
mod client_detection;
mod client_registry;
pub mod clients;
mod tools;
pub static TOOLS: LazyLock<Vec<V>> = LazyLock::new(|| {
    serde_json::from_str(include_str!("tools.json")).expect("embedded tool schema")
});
#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(deny_unknown_fields)]
pub struct Policy {
    pub enabled: bool,
    pub root: String,
    pub rights: Vec<String>,
    pub allow: Vec<String>,
    pub deny: Vec<String>,
}
impl Default for Policy {
    fn default() -> Self {
        Self {
            enabled: false,
            root: String::new(),
            rights: vec!["notes".into(), "tasks".into()],
            allow: vec![],
            deny: vec![],
        }
    }
}
pub fn dir(profile: &Path) -> Result<PathBuf> {
    checked_dir(profile, "MCP")
}
pub fn lock(profile: &Path) -> Result<fs::File> {
    let path = dir(profile)?.join("service.lock");
    if path.try_exists()? {
        regular(&path)?
    }
    let f = fs::OpenOptions::new()
        .write(true)
        .read(true)
        .create(true)
        .truncate(false)
        .open(path)?;
    f.lock()?;
    Ok(f)
}
pub use vault::regular;
pub fn read_or(path: &Path, fallback: V) -> Result<V> {
    if !path.try_exists()? {
        return Ok(fallback);
    }
    regular(path)?;
    strict_json(path)
}
fn safe(p: &str) -> bool {
    p.encode_utf16().count() <= 1024
        && p.split('/').all(|s| vault::segment(s).is_ok())
        && !p
            .as_bytes()
            .windows(2)
            .any(|w| w[0] == b'~' && w[1].is_ascii_digit())
}
impl Policy {
    pub fn check(&self) -> Result<()> {
        ensure!(
            !self.enabled || !self.rights.is_empty() && Path::new(&self.root).is_absolute(),
            "请授权当前笔记库和权限"
        );
        ensure!(
            self.rights
                .iter()
                .all(|r| TOOLS.iter().any(|t| t["right"] == *r)),
            "无效的权限"
        );
        ensure!(
            self.allow.iter().chain(&self.deny).all(|s| safe(s)),
            "无效目录"
        );
        ensure!(
            !self
                .allow
                .iter()
                .any(|a| self.deny.iter().any(|d| fold(a) == fold(d))),
            "同一目录不能同时允许和排除"
        );
        Ok(())
    }
    pub fn load(profile: &Path) -> Result<Self> {
        let p: Self = serde_json::from_value(read_or(
            &dir(profile)?.join("policy.json"),
            json!(Self::default()),
        )?)?;
        p.check()?;
        Ok(p)
    }
    pub fn allowed(&self, f: &str) -> bool {
        let path = fold(f);
        let matches = |p: &String| vault::under(&path, &fold(p));
        safe(f)
            && !self.deny.iter().any(matches)
            && (self.allow.is_empty() || self.allow.iter().any(matches))
    }
    fn has(&self, r: &str) -> bool {
        self.enabled && self.rights.iter().any(|x| x == r)
    }
    pub fn list(&self) -> Vec<V> {
        TOOLS
            .iter()
            .filter(|t| self.has(t["right"].as_str().unwrap()))
            .cloned()
            .map(|mut t| {
                t.as_object_mut().unwrap().remove("right");
                t
            })
            .collect()
    }
}

fn matches_type(v: &V, s: &V) -> bool {
    if let Some(types) = s["anyOf"].as_array() {
        return types.iter().any(|t| matches_type(v, t));
    }
    let integer = |name: &str, default: u64| s[name].as_u64().unwrap_or(default);
    match s["type"].as_str().unwrap_or("") {
        "integer" => v
            .as_u64()
            .is_some_and(|i| (integer("minimum", 0)..=integer("maximum", u64::MAX)).contains(&i)),
        "boolean" => v.is_boolean(),
        "null" => v.is_null(),
        "string" => v.as_str().is_some_and(|text| {
            let len = text.encode_utf16().count() as u64;
            (integer("minLength", 0)..=integer("maxLength", 4_000_000)).contains(&len)
                && s["enum"].as_array().is_none_or(|items| items.contains(v))
                && s["pattern"]
                    .as_str()
                    .is_none_or(|p| regex::Regex::new(p).is_ok_and(|re| re.is_match(text)))
                && (s["format"] != "date" || tasks::date(text).is_some())
        }),
        _ => false,
    }
}
fn validate(args: &V, schema: &V) -> bool {
    let Some(map) = args.as_object() else {
        return false;
    };
    map.iter()
        .all(|(k, v)| matches_type(v, &schema["properties"][k]))
        && schema["required"]
            .as_array()
            .into_iter()
            .flatten()
            .all(|key| map.contains_key(key.as_str().unwrap()))
}

fn active(pid: u32) -> bool {
    if pid == 0 || pid > i32::MAX as u32 {
        return false;
    }
    #[cfg(windows)]
    {
        use windows_sys::Win32::{
            Foundation::{CloseHandle, GetLastError, ERROR_ACCESS_DENIED},
            System::Threading::{
                GetExitCodeProcess, OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION,
            },
        };
        // Query-only handle, closed on every success path.
        unsafe {
            let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
            if handle.is_null() {
                return GetLastError() == ERROR_ACCESS_DENIED;
            }
            let mut status = 0;
            let result = GetExitCodeProcess(handle, &mut status);
            CloseHandle(handle);
            result == 0 || status == 259
        }
    }
    #[cfg(unix)]
    {
        unsafe {
            libc::kill(pid as i32, 0) == 0
                || std::io::Error::last_os_error().raw_os_error() == Some(libc::EPERM)
        }
    }
}
pub fn project_file(profile: &Path, root: &str) -> Result<PathBuf> {
    Ok(dir(profile)?.join(format!("projects-{}.json", revision(root.as_bytes()))))
}
pub fn projects(profile: &Path, root: &str) -> Result<Vec<String>> {
    Ok(serde_json::from_value(read_or(
        &project_file(profile, root)?,
        json!([]),
    )?)?)
}
pub fn client_name(name: &str) -> String {
    name.chars()
        .filter(|c| c.is_alphanumeric() || " ._-".contains(*c))
        .take(50)
        .collect()
}

pub fn call(profile: &Path, client: &str, name: &str, args: &V) -> Result<V> {
    let start = Instant::now();
    let _lock = lock(profile)?;
    let schema = TOOLS.iter().find(|t| t["name"] == name);
    let result = (|| -> Result<V> {
        let tool = schema.context("拒绝：未知工具")?;
        let p = Policy::load(profile)?;
        ensure!(
            p.has(tool["right"].as_str().unwrap()),
            "拒绝：服务未启用或权限不足"
        );
        ensure!(validate(args, &tool["inputSchema"]), "参数无效");
        let mut v = Vault::open(Path::new(&p.root), profile)?;
        ensure!(v.root_str() == p.root, "拒绝：授权目录已变化");
        let stats = Statistics::attach(&mut v);
        let prefs = Preferences::load(&v)?;
        let writing = tool["annotations"]["readOnlyHint"] != true;
        let _write = if writing { Some(v.write_lock()?) } else { None };
        let service = tools::Service {
            p: &p,
            v: &v,
            prefs: &prefs,
            stats: &stats,
        };
        let res = service.run(name, args)?;
        if writing {
            let _ = stats.flush();
        }
        Ok(res)
    })();
    // Only emit short, safe error categories. Never log the note body or original arguments.
    let (text, status) = match result {
        Ok(v) => (serde_json::to_string(&v)?, "成功"),
        Err(e) => {
            let m = e.to_string();
            if m.starts_with("拒绝") {
                (m, "拒绝")
            } else if m.starts_with("冲突") || m.contains("文件已被外部修改") {
                (
                    "冲突：文件已变化或存在未保存编辑，请刷新后重试。".into(),
                    "冲突",
                )
            } else if m == "参数无效" {
                (m, "失败")
            } else {
                (
                    "操作失败，请检查目录权限、文件名、大小、任务格式或同名冲突。".into(),
                    "失败",
                )
            }
        }
    };
    let mut log = json!({"time":chrono::Utc::now().to_rfc3339(),"tool":if schema.is_some(){name}else{"unknown"},
        "result":status,"client":client_name(client),"ms":start.elapsed().as_millis()});
    if let Some(f) = args["path"].as_str().filter(|_| status == "成功") {
        log["target"] = json!(f.chars().take(200).collect::<String>())
    }
    let audit = dir(profile)?.join("audit.json");
    let _ = (|| -> Result<()> {
        let mut rows = read_or(&audit, json!([]))?;
        let list = rows.as_array_mut().context("审计记录格式损坏")?;
        list.truncate(499);
        list.insert(0, log);
        atomic_json(&audit, &rows)
    })()
    .map_err(|_| eprintln!("MCP 审计记录写入失败"));
    Ok(json!({"isError":status!="成功","content":[{"type":"text","text":text}]}))
}
