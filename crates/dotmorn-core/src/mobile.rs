//! On phones the active vault is an app-owned directory. A system document
//! picker grants access to a separate folder. Imports and exports create
//! independent copies; a provider never receives a live vault path.
use super::*;
use std::collections::HashSet;
use unicode_normalization::UnicodeNormalization;

const LOCAL: &str = "Local";
const SELECTED: &str = "mobile-library.json";
const MAX: u64 = 256 * 1024 * 1024;
const SINGLE: u64 = 24 * 1024 * 1024;
const COUNT: usize = 4096;
const DEPTH: usize = 16;
pub const TYPES:&str="md canvas base jpg jpeg png gif webp heic heif avif bmp tiff mp3 wav ogg m4a mp4 mov webm pdf txt csv";

pub struct Libraries {
    base: PathBuf,
    changing: Mutex<()>,
}
#[derive(Default)]
struct Manifest {
    count: usize,
    skipped: usize,
    bytes: u64,
    paths: HashSet<String>,
}
impl Manifest {
    fn inspect(
        &mut self,
        root: &Path,
        path: &Path,
        dest: Option<&Path>,
        depth: usize,
    ) -> Result<()> {
        ensure!(depth <= DEPTH, "目录超过 16 层，请选择较小的子目录");
        for item in fs::read_dir(path)? {
            let item = item?;
            let file = item.path();
            let name = item
                .file_name()
                .into_string()
                .map_err(|_| anyhow!("目录包含无效文件名"))?;
            ensure!(!item.file_type()?.is_symlink(), "不允许导入或导出符号链接");
            if name.starts_with('.') && dest.is_some() {
                self.skipped += 1;
                continue;
            }
            vault::segment(&name)?;
            let rel = file.strip_prefix(root)?;
            let key = rel
                .to_string_lossy()
                .replace('\\', "/")
                .nfc()
                .collect::<String>()
                .to_lowercase();
            ensure!(
                key.len() <= 1024 && self.paths.insert(key),
                "存在过长或重复的跨平台路径"
            );
            ensure!(
                self.paths.len() <= COUNT,
                "超过 4096 个目录或文件，请分批操作"
            );
            let m = fs::symlink_metadata(&file)?;
            ensure!(vault::plain(&m), "不允许链接或重解析点");
            if m.is_dir() {
                if let Some(parent) = dest {
                    fs::create_dir(parent.join(rel))?;
                }
                self.inspect(root, &file, dest, depth + 1)?;
                continue;
            }
            vault::regular(&file)?;
            let ext = vault::ext(&name);
            if !TYPES.split_ascii_whitespace().any(|allowed| allowed == ext) && dest.is_some() {
                self.skipped += 1;
                continue;
            }
            ensure!(
                TYPES.split_ascii_whitespace().any(|allowed| allowed == ext),
                "导入包含不支持的文件"
            );
            let text = matches!(ext.as_str(), "md" | "base" | "canvas");
            let limit = if text {
                vault::NOTE_LIMIT as u64
            } else {
                SINGLE
            };
            ensure!(
                m.len() <= limit && self.bytes + m.len() <= MAX,
                "目录或单个文件超过移动端传输上限"
            );
            let data = vault::limited(&file, limit as usize)?;
            ensure!(data.len() as u64 == m.len(), "文件在传输中变化");
            if text {
                std::str::from_utf8(&data).context("仅支持 UTF-8 笔记")?;
            }
            self.count += 1;
            self.bytes += m.len();
            if let Some(parent) = dest {
                use std::io::Write;
                let mut output = fs::OpenOptions::new()
                    .write(true)
                    .create_new(true)
                    .open(parent.join(rel))?;
                output.write_all(&data)?;
                output.sync_all()?;
            }
        }
        Ok(())
    }
}

fn valid_id(id: &str) -> bool {
    id == LOCAL || uuid::Uuid::parse_str(id).is_ok_and(|u| u.to_string() == id)
}

impl Libraries {
    pub fn new(data: &Path) -> Result<Self> {
        let data = dunce::canonicalize(data)?;
        let base = vault::checked_dir(&data, "Libraries")?;
        vault::checked_dir(&base, LOCAL)?;
        Ok(Self {
            base,
            changing: Mutex::new(()),
        })
    }
    fn directory(&self, id: &str) -> Result<PathBuf> {
        ensure!(valid_id(id), "无效的本机笔记库标识");
        let p = self.base.join(id);
        let m = fs::symlink_metadata(&p)?;
        ensure!(
            m.is_dir() && vault::plain(&m) && dunce::canonicalize(&p)? == p,
            "笔记库目录已变化"
        );
        Ok(p)
    }
    fn current(&self, e: &Engine) -> Result<String> {
        let key = e.preference(SELECTED, json!({"id":LOCAL}))?;
        Ok(key["id"]
            .as_str()
            .filter(|k| valid_id(k))
            .unwrap_or(LOCAL)
            .into())
    }
    fn open(&self, e: &Engine, id: &str) -> Result<V> {
        let dir = self.directory(id)?;
        let active = e.session().ok();
        if let Some(s) = active {
            ensure!(!s.sync()?.busy(), "请等同步完成后再切换笔记库");
        }
        let ws = e.open(&dir)?;
        // App containers can move after iOS updates. Only persist the relative id.
        let saved = e.configure(SELECTED, &json!({"id":id})).is_ok();
        Ok(json!({"workspace":ws,"id":id,"remembered":saved}))
    }
    fn list(&self, e: &Engine) -> Result<V> {
        let mut folders = Vec::new();
        for f in fs::read_dir(&self.base)? {
            let f = f?;
            let id = f.file_name().to_string_lossy().into_owned();
            if self.directory(&id).is_err() {
                continue;
            }
            let created = f
                .metadata()?
                .created()
                .or_else(|_| f.metadata()?.modified())?
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap_or_default()
                .as_millis() as u64;
            folders.push(json!({"id":id,"created":created}));
        }
        folders.sort_by_key(|v| (v["id"] != LOCAL, std::cmp::Reverse(v["created"].as_u64())));
        Ok(json!({"current":self.current(e)?,"libraries":folders}))
    }
    pub fn request(
        &self,
        e: &Engine,
        r: &Request,
        provider: impl Fn(&str, V) -> Result<V>,
    ) -> Result<V> {
        let _serial = self
            .changing
            .try_lock()
            .map_err(|_| anyhow!("目录操作进行中"))?;
        match r.op.as_str() {
            "bootstrap" => {
                let id = self.current(e)?;
                if self.directory(&id).is_err() {
                    let mut state = self.open(e, LOCAL)?;
                    state["fallback"] = true.into();
                    return Ok(state);
                }
                self.open(e, &id)
            }
            "libraries" => self.list(e),
            "activate" => self.open(e, r.string(0)?),
            "grant" | "inspect" | "forget" => provider(&r.op, json!({})),
            "import" | "export" => {
                let export = r.op == "export";
                let current = e.session()?;
                current.authorize(r.string(0)?)?;
                ensure!(
                    current.vault.root.parent() == Some(&self.base),
                    "无效的本机笔记库"
                );
                ensure!(!current.sync()?.busy(), "请等同步完成");
                let stage = tempfile::Builder::new()
                    .prefix(".exchange-")
                    .tempdir_in(&self.base)?;
                let mut files = Manifest::default();
                let req = json!({"stage":stage.path(),"types":TYPES,"name":format!("DotMorn-{}-{}",vault::today(),vault::id()),
                    "count":COUNT,"depth":DEPTH,"single":SINGLE,"max":MAX});
                if export {
                    {
                        let _writer = current.writing()?;
                        files.inspect(
                            &current.vault.root,
                            &current.vault.root,
                            Some(stage.path()),
                            0,
                        )?;
                    }
                    ensure!(files.count > 0, "笔记库中没有可导出的内容");
                    let location = provider("publish", req)?;
                    Ok(
                        json!({"files":files.count,"skipped":files.skipped,"bytes":files.bytes,"name":location["name"]}),
                    )
                } else {
                    let info = provider("collect", req)?;
                    ensure!(
                        vault::plain(&fs::symlink_metadata(stage.path())?)
                            && dunce::canonicalize(stage.path())? == stage.path(),
                        "传输目录已变化"
                    );
                    files.inspect(stage.path(), stage.path(), None, 0)?;
                    ensure!(files.count > 0, "授权目录为空或没有支持的笔记和附件");
                    current.check()?;
                    let id = uuid::Uuid::new_v4().to_string();
                    let imported = self.base.join(&id);
                    ensure!(!imported.try_exists()?, "目标笔记库已存在");
                    fs::rename(stage.path(), &imported)?;
                    // The complete new library stays available even if activation fails.
                    let mut result = self.open(e, &id)?;
                    result["files"] = files.count.into();
                    result["skipped"] = info["skipped"].as_u64().unwrap_or(0).into();
                    result["bytes"] = files.bytes.into();
                    Ok(result)
                }
            }
            _ => bail!("未知目录操作"),
        }
    }
}

/// Mobile never accepts arbitrary paths, OS shell operations, MCP or desktop-only IPC.
pub fn allowed(domain: &str, r: &Request) -> bool {
    match (domain, r.op.as_str()) {
        ("mobile", _)
        | ("appearance", "get" | "set")
        | ("about", "notices")
        | ("vault", "read" | "save" | "create" | "image" | "today")
        | ("drafts", "list" | "write" | "clear" | "resolve" | "info" | "preview")
        | ("work", "query")
        | ("library", "jobs")
        | ("knowledge", "state" | "tasks-page" | "set-task" | "create-inbox-task" | "statistics")
        | ("files", "beginAssets" | "assetChunk" | "cancelAssets" | "finishAssets" | "assetView") => {
            true
        }
        ("sync", "run") => {
            let cmd = r.value(1);
            matches!(
                cmd["kind"].as_str(),
                Some(
                    "status"
                        | "preview"
                        | "apply"
                        | "compare"
                        | "stop"
                        | "pause"
                        | "resume"
                        | "forget"
                        | "history"
                )
            ) || (cmd["kind"] == "mkdir" && cmd["config"]["provider"] == "webdav")
                || (matches!(cmd["kind"].as_str(), Some("configure" | "test"))
                    && matches!(cmd["config"]["provider"].as_str(), Some("local" | "webdav")))
        }
        _ => false,
    }
}
