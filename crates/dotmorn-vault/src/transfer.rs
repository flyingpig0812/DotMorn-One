//! One-shot import/export plans. Only the desktop picker can supply external
//! folders. All selected hashes are checked before creating the output folder.
use super::*;
use regex::Regex;
use std::{
    collections::{HashMap, HashSet, VecDeque},
    sync::LazyLock,
};
use unicode_normalization::UnicodeNormalization;
mod print;

#[derive(Default, Serialize)]
pub struct Row {
    path: String,
    size: u64,
    hash: String,
    attachment: bool,
    warnings: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    skip: Option<String>,
}
pub struct Plan {
    source: Vault,
    root: PathBuf,
    rows: Vec<Row>,
    token: String,
    scope: String,
    pub kind: String,
    pub paper: V,
    pub html: Option<String>,
    pub text: Option<String>,
}
fn disjoint(a: &Path, b: &Path) -> bool {
    !a.starts_with(b) && !b.starts_with(a)
}
fn fold(f: &str) -> String {
    f.nfc().collect::<String>().to_lowercase()
}
fn valid(f: &str) -> bool {
    f.encode_utf16().count() < 400
        && f.split('/')
            .all(|s| segment(s).is_ok() && !s.eq_ignore_ascii_case("node_modules") && s != "回收站")
        && !INBOXES.iter().any(|name| name.eq_ignore_ascii_case(f))
}
fn warnings(s: &str) -> Vec<String> {
    static PRIVATE: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(r"(?i)(password|secret|api[-_ ]?key|token|密码|密钥|authorization)\s*[:=：]|BEGIN .*PRIVATE KEY").unwrap()
    });
    static LOCAL: LazyLock<Regex> =
        LazyLock::new(|| Regex::new(r"(?i)file://|[a-z]:[\\/]|/(Users|home)/").unwrap());
    let mut found = vec![];
    for (line, s) in s.lines().enumerate() {
        if found.len() > 40 {
            break;
        }
        if PRIVATE.is_match(s) {
            found.push(format!("第 {} 行疑似私密字段", line + 1))
        }
        if LOCAL.is_match(s) {
            found.push(format!("第 {} 行含本机路径", line + 1))
        }
    }
    found
}
fn collect(
    v: &Vault,
    dir: &str,
    depth: usize,
    out: &mut Vec<String>,
    check: &impl Fn() -> Result<()>,
) -> Result<()> {
    ensure!(depth <= 32, "目录过深，请缩小范围。");
    let start = if dir.is_empty() {
        v.root.clone()
    } else {
        v.resolve(dir)?
    };
    for entry in fs::read_dir(&start)? {
        check()?;
        let e = entry?;
        let f = e
            .file_name()
            .into_string()
            .map_err(|_| anyhow::anyhow!("文件名编码无效"))?;
        let p = if dir.is_empty() {
            f
        } else {
            format!("{dir}/{f}")
        };
        ensure!(out.len() < 10000, "请分批导入，每次不超过 10000 项。");
        let m = fs::symlink_metadata(e.path())?;
        if valid(&p) && plain(&m) && m.is_dir() {
            collect(v, &p, depth + 1, out, check)?
        } else {
            out.push(p)
        }
    }
    Ok(())
}
fn source_file(v: &Vault, f: &str, limit: u64) -> Result<(PathBuf, u64)> {
    ensure!(valid(f), "源路径无效");
    let p = v.resolve(f)?;
    regular(&p)?;
    let size = p.metadata()?.len();
    ensure!(size <= limit, "文件超过上限");
    Ok((p, size))
}
fn inline(what: &str) -> bool {
    !matches!(what, "import" | "markdown")
}
fn rewrite(f: &str, text: &str, include: &HashSet<&str>, warnings: &mut Vec<String>) -> String {
    let mut s = text.to_string();
    for r in markdown::file_references(text)
        .into_iter()
        .rev()
        .filter(|r| !r.wiki)
    {
        if let Ok(dest) = files::resolve_link(f, &r.target) {
            if include.contains(dest.as_str()) {
                let suffix = r.target.find(['#', '?']).map_or("", |i| &r.target[i..]);
                s.replace_range(
                    r.span,
                    &format!("{}{}", files::encode(&files::relative(f, &dest)), suffix),
                );
            } else if assets::supported(&ext(&dest)) {
                warnings.push(format!("{f} 第 {} 行附件未包含", r.line));
            }
        }
    }
    s
}
impl Plan {
    pub fn new(
        v: &Vault,
        request: &V,
        folder: Option<&Path>,
        check: impl Fn() -> Result<()>,
    ) -> Result<Self> {
        let kind = request["format"].as_str().context("缺少格式")?;
        let scope = request["scope"].as_str().context("请选择导出范围")?;
        let paper = request["paper"].clone();
        ensure!(
            matches!(
                kind,
                "import" | "markdown" | "plain" | "rich" | "print" | "pdf" | "html"
            ) && matches!(paper["size"].as_str(), Some("A4" | "Letter"))
                && paper["margin"]
                    .as_u64()
                    .is_some_and(|n| (8..=35).contains(&n)),
            "格式或页边距无效"
        );
        let copy = kind == "import";
        let single = inline(kind);
        let selection = request["selection"].as_str();
        ensure!(
            request["selection"].is_null()
                || single && selection.is_some_and(|s| s.encode_utf16().count() <= NOTE_LIMIT),
            "选区无效"
        );
        let mut candidates = vec![];
        let source = if copy {
            let src = Vault::open(folder.context("请选择来源目录")?, &v.profile)?;
            ensure!(disjoint(&src.root, &v.root), "导入目录与笔记库不能重叠。");
            collect(&src, "", 0, &mut candidates, &check)?;
            src
        } else {
            if single {
                ensure!(ext(scope) == "md" && valid(scope), "请选择 Markdown 笔记");
                candidates.push(scope.to_string());
            } else {
                for f in v.files()? {
                    if (scope.is_empty() || under(&f, scope)) && !assets::supported(&ext(&f)) {
                        candidates.push(f)
                    }
                }
            }
            v.clone()
        };
        candidates.sort();
        let names: HashSet<_> = if copy {
            fs::read_dir(&v.root)?
                .filter_map(Result::ok)
                .map(|e| fold(&e.file_name().to_string_lossy()))
                .collect()
        } else {
            HashSet::new()
        };
        let mut queue = VecDeque::from(candidates);
        let mut known = queue.iter().cloned().collect::<HashSet<_>>();
        let mut seen = HashSet::new();
        let mut rows = vec![];
        let mut images = HashMap::new();
        let mut text = None;
        let mut total = 0;
        while let Some(f) = queue.pop_front() {
            check()?;
            let e = ext(&f);
            let attachment = assets::supported(&e);
            let mut row = Row {
                path: f.clone(),
                attachment,
                ..Default::default()
            };
            let text_file = matches!(
                e.as_str(),
                "md" | "canvas" | "base" | "csv" | "json" | "txt"
            );
            let result = (|| -> Result<()> {
                ensure!(valid(&f), "隐藏、托管或保留路径");
                ensure!(
                    attachment || matches!(e.as_str(), "md" | "canvas" | "base"),
                    "不支持的格式"
                );
                ensure!(seen.insert(fold(&f)), "重名");
                if names.contains(&fold(f.split('/').next().unwrap())) {
                    row.warnings.push("库内同名，将放入新目录".into());
                }
                ensure!(!(single && attachment && e == "svg"), "单页导出不嵌入 SVG");
                let max = if attachment && !single {
                    1024 * assets::MIB
                } else if text_file {
                    NOTE_LIMIT
                } else {
                    24 * assets::MIB
                };
                let (path, n) =
                    source_file(&source, &f, max as u64).context("链接、超出大小限制或不可读")?;
                row.size = n;
                if attachment && !single && (!text_file || n > NOTE_LIMIT as u64) {
                    if text_file {
                        row.warnings.push("大文本未扫描敏感内容，请自行检查".into());
                    }
                    row.hash = assets::hash_file(&path)?;
                    return Ok(());
                }
                let data = limited(&path, max)?;
                row.hash = revision(&data);
                total += data.len();
                if text_file {
                    let raw = std::str::from_utf8(&data)
                        .context("非 UTF-8 文本")?
                        .trim_start_matches('\u{feff}');
                    ensure!(!raw.contains('\0'), "非 UTF-8 文本");
                    let body = selection.unwrap_or(raw);
                    row.warnings.extend(warnings(body));
                    if !copy && e == "md" {
                        if single {
                            text = Some(body.to_owned());
                        }
                        for r in markdown::file_references(body) {
                            let target = if r.wiki {
                                Some(r.target)
                            } else {
                                files::resolve_link(&f, &r.target).ok()
                            };
                            if let Some(t) =
                                target.as_deref().filter(|s| assets::supported(&ext(s)))
                            {
                                if !single
                                    || (kind != "plain"
                                        && !r.wiki
                                        && assets::image_mime(&ext(t)).is_some())
                                {
                                    if known.insert(t.to_string()) {
                                        queue.push_back(t.to_string());
                                    }
                                } else {
                                    row.warnings.push(format!("第 {} 行附件未嵌入", r.line))
                                }
                            } else if !target.is_some_and(|s| known.contains(&s)) {
                                row.warnings
                                    .push(format!("第 {} 行外部、未选或未解析链接", r.line))
                            }
                        }
                    }
                }
                if single && attachment {
                    ensure!(total <= 20 * assets::MIB, "超出单页内嵌上限");
                    if let Some(mime) = assets::image_mime(&e) {
                        images.insert(
                            f.clone(),
                            format!("data:{mime};base64,{}", assets::as_base64(&data)),
                        );
                    }
                }
                Ok(())
            })();
            ensure!(
                total <= 256 * assets::MIB,
                "本次预检超过 256 MiB，请缩小范围"
            );
            if let Err(e) = result {
                row.skip = Some(if e.is::<std::io::Error>() {
                    "无法读取文件".into()
                } else {
                    e.to_string()
                });
            }
            rows.push(row);
        }
        ensure!(!single || text.is_some(), "请选择可读取的 Markdown 笔记。");
        let html = text
            .as_ref()
            .filter(|_| kind != "plain")
            .map(|s| print::page(scope, s, &images, &paper));
        Ok(Self {
            source,
            root: v.root.clone(),
            rows,
            token: id(),
            kind: kind.to_owned(),
            scope: scope.to_owned(),
            text,
            html,
            paper,
        })
    }
    pub fn preview(&self) -> Result<V> {
        let mut out = json!({"rows":self.rows,"token":self.token});
        if let Some(html) = &self.html {
            out["html"] = html.clone().into()
        }
        if self.kind == "import" {
            let n = partial(&self.root)?;
            if n > 0 {
                out["message"] = json!(format!("检测到未完成目录 {n} 个，请单独核对。"))
            }
        }
        Ok(out)
    }
    pub fn message(&self, message: &str) -> V {
        json!({"rows":self.rows,"message":message})
    }
    pub fn verify<'a>(&'a self, v: &Vault, request: &V) -> Result<Vec<&'a Row>> {
        v.check_root()?;
        ensure!(
            self.root == v.root && request["token"] == self.token && request["format"] == self.kind,
            "预览已过期，请重新预检。"
        );
        let include = request["include"].as_array().context("请选择文件")?;
        let selected = include.iter().filter_map(V::as_str).collect::<HashSet<_>>();
        let mut rows = vec![];
        for r in self.rows.iter().filter(|r| r.skip.is_none()) {
            if selected.contains(r.path.as_str()) {
                let (p, n) = source_file(&self.source, &r.path, r.size)?;
                ensure!(
                    r.size == n && assets::hash_file(&p)? == r.hash,
                    "预览后源文件已经变化，请重试。"
                );
                rows.push(r);
            } else {
                ensure!(self.text.is_none(), "页面资源已变更，请重新预检。");
            }
        }
        ensure!(
            !rows.is_empty() && rows.len() == include.len(),
            "请重新选择有效文件并预检。"
        );
        Ok(rows)
    }
    pub fn deliver(
        &self,
        v: &Vault,
        req: &V,
        dir: &Path,
        pdf: Option<&[u8]>,
        check: impl Fn() -> Result<()>,
    ) -> Result<V> {
        let rows = self.verify(v, req)?;
        let parent = dunce::canonicalize(dir)?;
        let copy = self.kind == "import";
        ensure!(
            if copy {
                parent == self.root
            } else {
                disjoint(&parent, &self.root) && !parent.starts_with(&v.profile)
            },
            "请在库外选择独立输出目录。"
        );
        let incomplete = partial(&parent)?;
        let name = format!(
            "{}{}-{}",
            if copy { "导入-" } else { "DotMorn-One-" },
            now(),
            &id()[..8]
        );
        let folder = format!(".partial-{name}");
        let temp = parent.join(&folder);
        check()?;
        fs::create_dir(&temp)?;
        let mut ok = vec![];
        let mut warnings = vec![];
        let include = rows.iter().map(|r| r.path.as_str()).collect::<HashSet<_>>();
        let mut working = "清单".to_string();
        let result = (|| -> Result<()> {
            for row in &rows {
                check()?;
                working = row.path.clone();
                let single = inline(&self.kind);
                if single && self.scope != row.path {
                    continue;
                }
                let mut target = temp.clone();
                let dest = if single {
                    format!("{}.{}", stem(&self.scope), self.kind.clone())
                } else {
                    row.path.clone()
                };
                for s in dest.split('/').take(dest.split('/').count() - 1) {
                    target = checked_dir(&target, s)?;
                }
                target.push(filename(&dest));
                ensure!(!target.try_exists()?, "重复文件");
                let (source, _) = source_file(&self.source, &row.path, row.size)?;
                if row.attachment {
                    files::copy_exclusive(&source, &target)?;
                    ensure!(assets::hash_file(&target)? == row.hash, "附件核对失败");
                } else {
                    let mut data = limited(&source, NOTE_LIMIT)?;
                    ensure!(revision(&data) == row.hash, "源文件已变化");
                    if self.kind == "markdown" && ext(&row.path) == "md" {
                        data = rewrite(
                            &row.path,
                            std::str::from_utf8(&data)?,
                            &include,
                            &mut warnings,
                        )
                        .into_bytes();
                    } else if self.kind == "html" {
                        data = self.html.as_ref().context("缺少页面")?.as_bytes().to_vec();
                    } else if self.kind == "pdf" {
                        let bytes = pdf
                            .filter(|p| p.starts_with(b"%PDF-"))
                            .context("未生成有效的 PDF")?;
                        data = bytes.to_vec();
                    }
                    create_checked(&target, &data)?;
                }
                ok.push(dest);
            }
            working = "清单及目录".into();
            check()?;
            if !copy {
                let content = ok
                    .iter()
                    .chain(&warnings)
                    .cloned()
                    .collect::<Vec<_>>()
                    .join("\n");
                create_checked(&temp.join("DotMorn-One-manifest.txt"), content.as_bytes())?;
            }
            let dest = parent.join(&name);
            ensure!(
                !dest.try_exists()?
                    && dunce::canonicalize(&parent)? == parent
                    && plain(&fs::symlink_metadata(&temp)?),
                "目录已变化"
            );
            fs::rename(&temp, &dest)?;
            Ok(())
        })();
        if result.is_err() {
            return Ok(
                json!({"rows":self.rows,"ok":ok,"failed":[format!("{working} · 写入中断，请核对源文件、权限和剩余空间。")],"name":folder}),
            );
        }
        if incomplete > 0 {
            warnings.push(format!("另有 {incomplete} 个未完成目录，请单独核对。"));
        }
        Ok(json!({"rows":self.rows,"ok":ok,"failed":[],"name":name,"message":warnings.join(" · ")}))
    }
}
fn create_checked(p: &Path, bytes: &[u8]) -> Result<()> {
    let mut f = File::options().write(true).create_new(true).open(p)?;
    f.write_all(bytes)?;
    f.sync_all()?;
    drop(f);
    ensure!(assets::hash_file(p)? == revision(bytes), "写入校验失败");
    Ok(())
}
fn partial(p: &Path) -> Result<usize> {
    Ok(fs::read_dir(p)?
        .flatten()
        .filter(|e| {
            [
                ".partial-导入-",
                ".partial-DotMorn-One-",
                ".partial-DotTask-",
            ]
            .iter()
            .any(|prefix| e.file_name().to_string_lossy().starts_with(prefix))
        })
        .count())
}
