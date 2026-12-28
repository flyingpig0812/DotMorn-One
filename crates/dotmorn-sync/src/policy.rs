use super::*;
use regex::Regex;
use std::sync::LazyLock;
use unicode_normalization::UnicodeNormalization;
use url::Url;
#[derive(Clone, Serialize, Deserialize, PartialEq, Debug)]
#[serde(rename_all = "camelCase", default, deny_unknown_fields)]
pub struct Config {
    pub provider: String,
    pub endpoint: String,
    pub prefix: String,
    pub username: String,
    pub bucket: String,
    pub region: String,
    pub path_style: bool,
    pub auto: bool,
    pub minutes: u16,
    pub startup: bool,
    pub on_save: bool,
    pub on_exit: bool,
    pub auto_commit: bool,
    pub message: String,
    pub paused: bool,
    pub ignore: String,
    pub notes: bool,
    pub tasks: bool,
    pub canvas: bool,
    pub bases: bool,
    pub assets: bool,
    pub extended_assets: bool,
}
impl Default for Config {
    fn default() -> Self {
        Self {
            provider: "local".into(),
            endpoint: String::new(),
            prefix: "DotMorn-One".into(),
            username: String::new(),
            bucket: String::new(),
            region: "us-east-1".into(),
            path_style: true,
            auto: false,
            minutes: 5,
            startup: true,
            on_save: false,
            on_exit: false,
            auto_commit: false,
            message: "DotMorn One 同步 {date} {time}".into(),
            paused: false,
            ignore: String::new(),
            notes: true,
            tasks: true,
            canvas: true,
            bases: true,
            assets: true,
            extended_assets: false,
        }
    }
}
#[derive(Clone, Serialize, Deserialize, Default)]
#[serde(default, deny_unknown_fields)]
pub struct Keys {
    pub password: String,
    pub access: String,
}
pub fn fold(s: &str) -> String {
    s.nfc().collect::<String>().to_lowercase()
}
pub fn safe(name: &str) -> Result<()> {
    ensure!(
        name.encode_utf16().count() <= 1600 && name.split('/').count() <= 60,
        "路径过长"
    );
    for s in name.split('/') {
        vault::segment(s)?
    }
    Ok(())
}
pub fn skip(s: &str) -> bool {
    s.starts_with('.')
        || matches!(
            s.to_ascii_lowercase().as_str(),
            "node_modules"
                | "__macosx"
                | "thumbs.db"
                | "desktop.ini"
                | "backup"
                | "backups"
                | "cache"
                | "drafts"
                | "local-history"
                | "credentials"
                | "secrets"
                | "备份"
                | "回收站"
        )
}
pub fn check_names<'a>(files: impl IntoIterator<Item = &'a String>) -> Result<()> {
    let mut seen = HashMap::new();
    for f in files {
        safe(f)?;
        let mut path = String::new();
        for s in f.split('/') {
            if !path.is_empty() {
                path.push('/')
            }
            path.push_str(s);
            let item = (path.clone(), path == *f);
            if let Some(previous) = seen.insert(fold(&path), item.clone()) {
                ensure!(previous == item, "存在同名文件、大小写或目录冲突")
            }
        }
    }
    Ok(())
}
pub fn is_text(f: &str) -> bool {
    matches!(
        ext(f).as_str(),
        "md" | "base" | "canvas" | "txt" | "csv" | "json"
    )
}
pub fn limit(f: &str) -> usize {
    match ext(f).as_str() {
        "base" => 256 * 1024,
        "md" | "canvas" => vault::NOTE_LIMIT,
        _ => 128 * 1024 * 1024,
    }
}
pub fn valid_body(f: &str, b: &[u8], managed: bool) -> Result<bool> {
    ensure!(b.len() <= limit(f), "文件超出上限");
    if !matches!(ext(f).as_str(), "md" | "canvas" | "base") {
        return Ok(false);
    }
    let text = std::str::from_utf8(b)
        .context("文档编码无效")?
        .trim_start_matches('\u{feff}');
    ensure!(!text.contains('\0'), "文件格式异常");
    match ext(f).as_str() {
        "canvas" => {
            let data: V = serde_json::from_str(text).context("白板无效")?;
            let nodes = data["nodes"].as_array().context("白板节点无效")?;
            let edges = data["edges"].as_array().context("白板连线无效")?;
            let ids: HashSet<_> = nodes.iter().filter_map(|n| n["id"].as_str()).collect();
            ensure!(
                ids.len() == nodes.len()
                    && nodes.iter().all(|n| matches!(
                        n["type"].as_str(),
                        Some("file" | "text" | "link" | "group")
                    ))
                    && edges.iter().all(|e| ["fromNode", "toNode"]
                        .iter()
                        .all(|k| e[*k].as_str().is_some_and(|id| ids.contains(id)))),
                "白板格式无效"
            );
        }
        "base" => {
            let val = serde_yaml_ng::from_str::<V>(text).context("数据库视图格式无效")?;
            ensure!(
                val.is_object() && val.get("views").is_none_or(V::is_array),
                "数据库视图格式无效"
            );
        }
        _ => {}
    }
    let inbox = vault::is_inbox(f, text);
    ensure!(!managed || inbox, "任务收件箱标记异常，已停止同步");
    Ok(inbox)
}
fn digest(data: V) -> String {
    revision(data.to_string().as_bytes())
}
impl Config {
    pub fn remote(&self) -> bool {
        matches!(self.provider.as_str(), "webdav" | "s3")
    }
    pub fn clean(mut self) -> Result<Self> {
        ensure!(
            matches!(
                self.provider.as_str(),
                "webdav" | "s3" | "git" | "local" | "external"
            ),
            "请选择同步方式"
        );
        for s in [
            &mut self.endpoint,
            &mut self.prefix,
            &mut self.username,
            &mut self.bucket,
            &mut self.region,
            &mut self.message,
            &mut self.ignore,
        ] {
            ensure!(
                s.encode_utf16().count() <= 2048 && !s.contains('\0'),
                "设置内容太长或包含无效字符"
            );
            *s = s.trim().to_owned()
        }
        ensure!(
            (1..=1440).contains(&self.minutes) && self.ignore.lines().count() <= 100,
            "同步间隔或排除规则无效"
        );
        ensure!(
            self.notes || self.tasks || self.canvas || self.bases || self.assets,
            "请至少选择一类文件"
        );
        if !self.remote() {
            self.endpoint.clear();
            self.username.clear();
            self.bucket.clear();
            self.prefix = Self::default().prefix;
            if self.provider == "git" {
                ensure!(
                    !self.message.is_empty() && self.message.encode_utf16().count() <= 200,
                    "提交说明无效"
                )
            }
        } else {
            let url = Url::parse(&self.endpoint).context("请填写完整的服务地址")?;
            ensure!(
                url.scheme() == "https"
                    || url.scheme() == "http"
                        && matches!(url.host_str(), Some("localhost" | "127.0.0.1" | "[::1]")),
                "请使用 HTTPS，本机测试可使用回环地址"
            );
            ensure!(
                url.host().is_some()
                    && url.username().is_empty()
                    && url.password().is_none()
                    && url.query().is_none()
                    && url.fragment().is_none()
                    && !self.endpoint.contains(['?', '#', '\\', '\r', '\n']),
                "服务地址不能包含凭据、查询或片段"
            );
            self.endpoint = url.as_str().trim_end_matches('/').into();
            self.prefix = self.prefix.trim_matches('/').into();
            if !self.prefix.is_empty() {
                safe(&self.prefix)?;
            }
            if self.provider == "s3" {
                self.username.clear();
                ensure!(
                    Regex::new("^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$")?.is_match(&self.bucket)
                        && !self.bucket.contains("..")
                        && Regex::new("^[A-Za-z0-9_-]{1,64}$")?.is_match(&self.region),
                    "请检查存储桶名和区域"
                )
            } else {
                self.bucket.clear();
                ensure!(
                    !self.username.is_empty() && !self.username.contains([':', '\r', '\n']),
                    "请填写有效的 WebDAV 用户名"
                )
            }
        }
        Ok(self)
    }
    pub fn identity(&self) -> String {
        digest(json!([
            self.provider,
            self.endpoint,
            self.bucket,
            self.region,
            self.username,
            self.prefix
        ]))
    }
    pub fn target(&self, keys: &Keys) -> String {
        let mut a = json!([
            self.identity(),
            self.notes,
            self.tasks,
            self.assets,
            self.canvas,
            self.bases,
            self.ignore
        ]);
        if self.extended_assets {
            a.as_array_mut().unwrap().push(true.into())
        }
        let key = digest(a);
        if self.provider == "s3" {
            revision(format!("{key}|{}", keys.access).as_bytes())
        } else {
            key
        }
    }
    pub fn accepts(&self, file: &str, managed: Option<bool>) -> bool {
        static SENSITIVE: LazyLock<Regex> = LazyLock::new(|| {
            Regex::new(r"(?i)(?:^|/)(?:credentials?|secrets?|tokens?|auth|service[-_]account|config|settings|passwords?)(?:[. -]|$)|\.(?:bak|tmp|old)\.").unwrap()
        });
        if file.split('/').any(skip) || SENSITIVE.is_match(file) {
            return false;
        }
        let e = ext(file);
        let ok = match e.as_str() {
            "md" if managed == Some(true) => self.tasks,
            "md" if managed.is_none()
                && vault::INBOXES.iter().any(|i| file.eq_ignore_ascii_case(i)) =>
            {
                self.notes || self.tasks
            }
            "md" => self.notes,
            "base" => self.bases,
            "canvas" => self.canvas,
            "png" | "jpg" | "jpeg" | "gif" | "webp" | "avif" | "pdf" | "txt" | "csv" | "json"
            | "zip" => self.assets,
            "js" | "mjs" | "cjs" | "jsx" | "ts" | "tsx" | "ps1" | "sh" | "cmd" | "bat" | "py"
            | "rb" | "php" | "lua" | "html" | "htm" | "svg" | "xlsm" | "eml" | "msg" | "jar" => {
                false
            }
            _ => {
                self.extended_assets
                    && self.assets
                    && self.provider != "git"
                    && vault::assets::supported(&e)
            }
        };
        if !ok {
            return false;
        }
        if self.ignore.is_empty() {
            return true;
        }
        let p = fold(file);
        !self.ignore.lines().any(|rule| {
            let rule = fold(rule.trim()).replace('\\', "/");
            let rule = rule.trim_matches('/').trim_end_matches("/**");
            if rule.is_empty() {
                return false;
            }
            if rule.starts_with("*.") {
                return p.ends_with(&rule[1..]);
            }
            vault::under(&p, rule) || !rule.contains('/') && p.split('/').any(|s| s == rule)
        })
    }
}
