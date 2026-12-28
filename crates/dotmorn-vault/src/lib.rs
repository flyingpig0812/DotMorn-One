//! The vault owns relative path validation and versioned writes. No webview or database handle.
use anyhow::{bail, ensure, Context, Result};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value as V};
use sha2::{Digest, Sha256};
use std::{
    fs::{self, File, Metadata},
    io::{Read, Write},
    path::{Path, PathBuf},
    sync::Arc,
};
use tempfile::NamedTempFile;
use uuid::Uuid;
pub mod assets;
pub mod drafts;
pub mod files;
pub mod history;
pub mod markdown;
pub mod properties;
pub mod references;
mod replace;
pub mod tasks;
pub mod transfer;

pub const NOTE_LIMIT: usize = 4 * 1024 * 1024;
pub const INBOX: &str = "DotMorn One 任务/收件箱.md";
pub const INBOXES: [&str; 3] = [INBOX, "DotTask 任务/收件箱.md", "MyNode 任务/收件箱.md"];
pub const MARKER: &str = "<!-- mynode-task-inbox:v1 -->";
pub fn is_inbox(path: &str, text: &str) -> bool {
    INBOXES.iter().any(|p| p.eq_ignore_ascii_case(path))
        && text
            .trim_start_matches('\u{feff}')
            .lines()
            .take(5)
            .any(|l| l == MARKER)
}
pub fn template(p: &str) -> bool {
    let p = p.to_lowercase();
    p.starts_with("templates/") && p.ends_with(".md")
}
pub fn id() -> String {
    Uuid::new_v4().to_string()
}
pub fn now() -> i64 {
    chrono::Utc::now().timestamp_millis()
}
pub fn today() -> String {
    chrono::Local::now().date_naive().to_string()
}
pub fn revision(bytes: &[u8]) -> String {
    use std::fmt::Write;
    Sha256::digest(bytes)
        .iter()
        .fold(String::with_capacity(64), |mut s, b| {
            write!(s, "{b:02x}").unwrap();
            s
        })
}
pub fn strict_json(path: &Path) -> Result<V> {
    ensure!(
        plain(&fs::symlink_metadata(path)?) && path.is_file(),
        "记录文件不安全"
    );
    Ok(serde_json::from_slice(&limited(path, 32 * 1024 * 1024)?)?)
}
pub fn atomic_json(path: &Path, value: &V) -> Result<()> {
    atomic(path, &serde_json::to_vec(value)?)
}
fn same_location(left: &Path, right: &Path) -> bool {
    #[cfg(windows)]
    {
        // dunce intentionally keeps the verbatim prefix for long paths.
        // Compare the full canonical names while allowing only that prefix to differ.
        fn normalized(path: &Path) -> Option<String> {
            let s = path.to_str()?;
            Some(if let Some(unc) = s.strip_prefix(r"\\?\UNC\") {
                format!(r"\\{unc}")
            } else {
                s.strip_prefix(r"\\?\").unwrap_or(s).to_owned()
            })
        }
        normalized(left).is_some_and(|s| normalized(right).as_ref() == Some(&s))
    }
    #[cfg(not(windows))]
    {
        left == right
    }
}
/// tempfile uses MoveFileExW directly. Use the canonical extended path on
/// Windows so both the temporary and final name can exceed MAX_PATH.
pub fn native_dir(dir: &Path) -> Result<PathBuf> {
    #[cfg(windows)]
    {
        let full = fs::canonicalize(dir)?;
        ensure!(same_location(&full, dir), "目录已变化");
        Ok(full)
    }
    #[cfg(not(windows))]
    {
        Ok(dir.to_path_buf())
    }
}
pub fn native_file(path: &Path) -> Result<PathBuf> {
    Ok(native_dir(path.parent().context("缺少文件目录")?)?
        .join(path.file_name().context("无效文件名")?))
}
fn prepare(path: &Path, bytes: &[u8]) -> Result<NamedTempFile> {
    let mut tmp = NamedTempFile::new_in(native_dir(path.parent().context("缺少目录")?)?)?;
    tmp.write_all(bytes)?;
    tmp.as_file().sync_all()?;
    Ok(tmp)
}
pub fn atomic(path: &Path, bytes: &[u8]) -> Result<()> {
    prepare(path, bytes)?
        .persist(native_file(path)?)
        .map_err(|e| e.error)?;
    Ok(())
}
pub fn plain(meta: &Metadata) -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        if meta.file_attributes() & 0x400 != 0 {
            return false;
        }
    }
    !meta.is_symlink() && (meta.is_file() || meta.is_dir())
}
pub fn segment(s: &str) -> Result<()> {
    let base = s.split('.').next().unwrap_or("").to_ascii_lowercase();
    let device = matches!(base.as_str(), "nul" | "con" | "aux" | "prn")
        || base
            .strip_prefix("com")
            .or_else(|| base.strip_prefix("lpt"))
            .is_some_and(|v| v.chars().count() == 1 && "0123456789¹²³".contains(v));
    ensure!(
        !s.is_empty()
            && !s.starts_with('.')
            && !s.ends_with(['.', ' '])
            && !s.chars().any(|c| c < ' ' || r#"<>:"/\|?*"#.contains(c))
            && !device,
        "文件名包含特殊字符、隐藏路径或保留名称"
    );
    ensure!(
        !s.split('.')
            .next()
            .unwrap()
            .rsplit_once('~')
            .is_some_and(|(_, n)| !n.is_empty() && n.chars().all(|c| c.is_ascii_digit())),
        "不允许短路径别名"
    );
    Ok(())
}
pub fn regular(path: &Path) -> Result<()> {
    let meta = fs::symlink_metadata(path)?;
    ensure!(plain(&meta) && meta.is_file(), "拒绝：不是普通文件");
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        ensure!(meta.nlink() == 1, "拒绝：不接受硬链接")
    }
    #[cfg(windows)]
    {
        use std::os::windows::io::AsRawHandle;
        use windows_sys::Win32::Storage::FileSystem::{
            GetFileInformationByHandle, BY_HANDLE_FILE_INFORMATION,
        };
        let f = fs::File::open(path)?;
        let mut info = BY_HANDLE_FILE_INFORMATION::default();
        // The descriptor is borrowed from f for the duration of this query only.
        ensure!(
            unsafe { GetFileInformationByHandle(f.as_raw_handle(), &mut info) } != 0
                && info.nNumberOfLinks == 1,
            "拒绝：不接受硬链接"
        )
    }
    Ok(())
}
pub fn path_text(path: &Path) -> Result<&str> {
    path.to_str().context("无法表示文件路径")
}
pub fn child(parent: &str, name: &str) -> Result<String> {
    segment(name)?;
    Ok(if parent.is_empty() {
        name.into()
    } else {
        format!("{parent}/{name}")
    })
}
pub fn ext(file: &str) -> String {
    Path::new(file)
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_ascii_lowercase()
}
pub fn filename(file: &str) -> &str {
    file.rsplit('/').next().unwrap_or("")
}
pub fn stem(file: &str) -> &str {
    filename(file)
        .rsplit_once('.')
        .map(|(s, _)| s)
        .unwrap_or(filename(file))
}
pub fn parent(file: &str) -> &str {
    file.rsplit_once('/').map(|(s, _)| s).unwrap_or("")
}
pub fn under(file: &str, p: &str) -> bool {
    file == p || file.strip_prefix(p).is_some_and(|s| s.starts_with('/'))
}
pub fn limited(path: &Path, limit: usize) -> Result<Vec<u8>> {
    let file = File::open(path)?;
    let m = file.metadata()?;
    ensure!(
        plain(&m) && m.is_file() && m.len() <= limit as u64,
        "文件过大或类型不支持"
    );
    let mut bytes = Vec::with_capacity(m.len() as usize);
    file.take(limit as u64 + 1).read_to_end(&mut bytes)?;
    ensure!(bytes.len() <= limit, "文件过大");
    Ok(bytes)
}
pub fn checked_dir(base: &Path, name: &str) -> Result<PathBuf> {
    segment(name)?;
    let p = base.join(name);
    match fs::create_dir(&p) {
        Ok(_) => {}
        Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {}
        Err(e) => return Err(e.into()),
    }
    let meta = fs::symlink_metadata(&p)?;
    ensure!(
        plain(&meta) && meta.is_dir() && same_location(&fs::canonicalize(&p)?, &p),
        "目录已变化"
    );
    Ok(p)
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct Note {
    pub revision: String,
    pub text: String,
}
impl Note {
    pub fn new(text: String) -> Self {
        Self {
            revision: revision(text.as_bytes()),
            text,
        }
    }
}
#[derive(Serialize, Deserialize, Clone, Debug, Default)]
pub struct Entry {
    pub name: String,
    pub path: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub children: Option<Vec<Entry>>,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub managed: bool,
    /// Directory enumeration hint for bounded index batches, never a trust
    /// decision. The reader validates the current path and actual length.
    #[serde(skip)]
    pub scan_bytes: u64,
}
pub type Confirm = Box<dyn FnOnce(bool) + Send>;
pub type Hook = Arc<dyn Fn(&str, &str, &str) -> Confirm + Send + Sync>;
#[derive(Clone)]
pub struct Vault {
    pub root: PathBuf,
    pub profile: PathBuf,
    pub key: String,
    pub hook: Option<Hook>,
}
impl Vault {
    pub fn open(root: &Path, profile: &Path) -> Result<Self> {
        let root = dunce::canonicalize(root)?;
        let profile = dunce::canonicalize(profile)?;
        ensure!(
            root.parent().is_some()
                && root.is_dir()
                && !profile.starts_with(&root)
                && !root.starts_with(&profile),
            "笔记库必须与应用配置目录分开"
        );
        fs::read_dir(&root)?;
        let s = path_text(&root)?;
        let key = revision(
            if cfg!(windows) {
                s.to_lowercase()
            } else {
                s.to_owned()
            }
            .as_bytes(),
        );
        Ok(Self {
            root,
            profile,
            key,
            hook: None,
        })
    }
    pub fn area(&self, name: &str) -> Result<PathBuf> {
        checked_dir(&checked_dir(&self.profile, name)?, &self.key)
    }
    /// Serialize desktop and stdio edits in the same profile without a global database lock.
    pub fn write_lock(&self) -> Result<File> {
        let p = self.area("workspace-locks")?.join("write.lock");
        if let Ok(meta) = fs::symlink_metadata(&p) {
            ensure!(plain(&meta) && meta.is_file(), "写锁路径错误")
        }
        let f = File::options()
            .read(true)
            .write(true)
            .create(true)
            .truncate(false)
            .open(p)?;
        f.lock()?;
        Ok(f)
    }
    pub fn root_str(&self) -> &str {
        self.root.to_str().expect("validated root")
    }
    pub fn check(&self, expected: &str) -> Result<()> {
        ensure!(self.root_str() == expected, "笔记库已切换");
        Ok(())
    }
    pub fn check_root(&self) -> Result<()> {
        ensure!(
            dunce::canonicalize(&self.root)? == self.root,
            "笔记库路径已变化"
        );
        Ok(())
    }
    /// Check every component, including NTFS junctions. Missing leaf is allowed, missing parents are not.
    pub fn resolve(&self, relative: &str) -> Result<PathBuf> {
        self.check_root()?;
        ensure!(relative.len() <= 4096, "相对路径过长");
        let mut full = self.root.clone();
        let mut iter = relative.split('/').peekable();
        while let Some(name) = iter.next() {
            segment(name)?;
            full.push(name);
            match fs::symlink_metadata(&full) {
                Ok(m) => ensure!(
                    plain(&m) && (iter.peek().is_none() || m.is_dir()),
                    "不支持链接或特殊文件"
                ),
                Err(e) if e.kind() == std::io::ErrorKind::NotFound && iter.peek().is_none() => {}
                Err(e) => return Err(e.into()),
            }
        }
        Ok(full)
    }
    pub fn mkdirs(&self, dir: &str) -> Result<PathBuf> {
        self.check_root()?;
        let mut p = self.root.clone();
        if !dir.is_empty() {
            for piece in dir.split('/') {
                p = checked_dir(&p, piece)?;
            }
        }
        Ok(p)
    }
    pub fn read(&self, relative: &str) -> Result<Option<Note>> {
        ensure!(
            matches!(ext(relative).as_str(), "md" | "canvas" | "base"),
            "不支持的笔记类型"
        );
        let result = self.resolve(relative).and_then(|p| limited(&p, NOTE_LIMIT));
        match result {
            Ok(bytes) => Ok(Some(Note::new(
                String::from_utf8(bytes).context("文件并非有效 UTF-8，原文未修改")?,
            ))),
            Err(e)
                if e.downcast_ref::<std::io::Error>()
                    .is_some_and(|e| e.kind() == std::io::ErrorKind::NotFound) =>
            {
                Ok(None)
            }
            Err(e) => Err(e),
        }
    }
    pub fn required(&self, file: &str) -> Result<Note> {
        self.read(file)?.context("找不到笔记")
    }
    pub fn protect(&self, file: &str) -> Result<()> {
        for path in INBOXES {
            if under(&path.to_lowercase(), &file.to_lowercase())
                && self.read(path)?.is_some_and(|n| is_inbox(path, &n.text))
            {
                bail!("请在任务清单管理收件箱")
            }
        }
        Ok(())
    }
    pub fn create(&self, file: &str, text: &str) -> Result<Note> {
        ensure!(
            matches!(ext(file).as_str(), "md" | "canvas" | "base") && text.len() <= NOTE_LIMIT,
            "无效笔记或文件过大"
        );
        if ext(file) == "canvas" {
            let doc: V = serde_json::from_str(text)?;
            ensure!(
                doc["nodes"].is_array() && doc["edges"].is_array(),
                "白板内容无效"
            )
        }
        let p = self.resolve(file)?;
        let tmp = prepare(&p, text.as_bytes())?;
        ensure!(self.resolve(file)? == p, "目录已变化");
        tmp.persist_noclobber(native_file(&p)?)
            .map_err(|e| e.error)
            .context("新建失败，请检查文件是否同名")?;
        Ok(Note::new(text.to_string()))
    }
    pub fn replace(&self, file: &str, text: &str, expected: &str) -> Result<Note> {
        let current = self.required(file)?;
        ensure!(
            current.revision == expected,
            "文件已被外部修改，请刷新后重试"
        );
        if current.text == text {
            return Ok(current);
        }
        ensure!(text.len() <= NOTE_LIMIT, "内容超过大小限制");
        let p = self.resolve(file)?;
        let perms = p.metadata()?.permissions();
        ensure!(!perms.readonly(), "文件为只读");
        self.snapshot("保存", &[file], false)
            .context("无法写入保存前快照")?;
        let tmp = prepare(&p, text.as_bytes()).context("无法准备临时文件")?;
        tmp.as_file().set_permissions(perms)?;
        let finish = self
            .hook
            .as_ref()
            .map(|hook| hook(file, &current.text, text));
        let saved = (|| -> Result<()> {
            // A Windows indexer may have opened the note without FILE_SHARE_DELETE.
            // Keep the original snapshot and hook while waiting, and repeat path
            // and revision checks *before each* atomic rename. Never unlink first.
            let mut pending = tmp;
            let mut delays = [15, 35, 75, 135, 230].into_iter();
            loop {
                ensure!(
                    self.resolve(file)? == p && self.required(file)?.revision == expected,
                    "文件保存期间内容已变化"
                );
                match pending.persist(native_file(&p)?) {
                    Ok(_) => return Ok(()),
                    Err(failure) => {
                        if cfg!(windows)
                            && matches!(failure.error.raw_os_error(), Some(5 | 32 | 33))
                        {
                            if let Some(ms) = delays.next() {
                                pending = failure.file;
                                std::thread::sleep(std::time::Duration::from_millis(ms));
                                continue;
                            }
                        }
                        return Err(failure.error)
                            .context("无法替换文件，请检查写入权限或占用情况");
                    }
                }
            }
        })();
        if let Some(f) = finish {
            f(saved.is_ok())
        }
        saved?;
        Ok(Note::new(text.to_string()))
    }
    pub fn files(&self) -> Result<Vec<String>> {
        let mut paths = Vec::new();
        self.walk("", &mut paths)?;
        Ok(paths)
    }
    fn walk(&self, dir: &str, paths: &mut Vec<String>) -> Result<()> {
        for e in self.level(dir)? {
            if e.children.is_some() {
                self.walk(&e.path, paths)?
            } else {
                paths.push(e.path)
            }
        }
        Ok(())
    }
    pub fn tree(&self, dir: &str) -> Result<Vec<Entry>> {
        let mut entries = self.level(dir)?;
        for e in &mut entries {
            if e.children.is_some() {
                e.children = Some(self.tree(&e.path)?)
            }
        }
        Ok(entries)
    }
    pub fn level(&self, dir: &str) -> Result<Vec<Entry>> {
        self.scan_level(
            dir,
            |_| Ok(()),
            |s| matches!(filename(s), "node_modules" | "__pycache__"),
        )
    }
    pub fn scan_level(
        &self,
        dir: &str,
        check: impl Fn(usize) -> Result<()>,
        mut excluded: impl FnMut(&str) -> bool,
    ) -> Result<Vec<Entry>> {
        let p = if dir.is_empty() {
            self.check_root()?;
            self.root.clone()
        } else {
            self.resolve(dir)?
        };
        let mut result = Vec::new();
        for (i, item) in fs::read_dir(&p)?.enumerate() {
            if i % 64 == 0 {
                check(i)?;
            }
            let Ok(item) = item else { continue };
            let Ok(name) = item.file_name().into_string() else {
                continue;
            };
            let Ok(path) = child(dir, &name) else {
                continue;
            };
            let Ok(meta) = item.metadata() else { continue };
            if !plain(&meta) || (meta.is_dir() && excluded(&path)) {
                continue;
            }
            let folder = meta.is_dir();
            let extension = ext(&name);
            let document = matches!(extension.as_str(), "md" | "canvas" | "base");
            if !folder && !document && !assets::supported(&extension) {
                continue;
            }
            let managed = !folder
                && INBOXES.iter().any(|p| p.eq_ignore_ascii_case(&path))
                && self
                    .read(&path)
                    .ok()
                    .flatten()
                    .is_some_and(|n| is_inbox(&path, &n.text));
            result.push(Entry {
                name: if !folder && document {
                    stem(&name).into()
                } else {
                    name
                },
                path,
                children: folder.then(Vec::new),
                managed,
                scan_bytes: meta.len(),
            });
        }
        result.sort_by_cached_key(|e| (e.children.is_none(), e.name.to_lowercase()));
        Ok(result)
    }
}

pub fn millis(t: std::time::SystemTime) -> u64 {
    t.duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}
