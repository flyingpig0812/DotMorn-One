use super::*;
use percent_encoding::{percent_decode_str, utf8_percent_encode, AsciiSet, CONTROLS};
const URL_ESC: &AsciiSet = &CONTROLS
    .add(b' ')
    .add(b'(')
    .add(b')')
    .add(b'#')
    .add(b'%')
    .add(b'?')
    .add(b'[')
    .add(b']');
pub fn encode(s: &str) -> String {
    utf8_percent_encode(s, URL_ESC).to_string()
}
pub fn relative(note: &str, to: &str) -> String {
    let from: Vec<_> = parent(note).split('/').filter(|p| !p.is_empty()).collect();
    let target: Vec<_> = to.split('/').collect();
    let n = from.iter().zip(&target).take_while(|(a, b)| a == b).count();
    format!("{}{}", "../".repeat(from.len() - n), target[n..].join("/"))
}
pub fn resolve_link(note: &str, href: &str) -> Result<String> {
    let decoded = percent_decode_str(href.split(['#', '?']).next().unwrap_or("")).decode_utf8()?;
    ensure!(
        !decoded.starts_with('/') && !decoded.is_empty(),
        "无效本地链接"
    );
    let mut parts: Vec<_> = parent(note).split('/').filter(|p| !p.is_empty()).collect();
    for s in decoded.split('/') {
        match s {
            "." => {}
            ".." => {
                parts.pop().context("链接超出笔记库")?;
            }
            _ => {
                segment(s)?;
                parts.push(s)
            }
        }
    }
    Ok(parts.join("/"))
}
fn mapped(path: &str, from: &str, to: &str) -> String {
    if under(path, from) {
        format!("{to}{}", &path[from.len()..])
    } else {
        path.into()
    }
}
fn inspect(p: &Path) -> Result<()> {
    let m = fs::symlink_metadata(p)?;
    ensure!(plain(&m), "存在不受支持的链接或文件");
    if m.is_dir() {
        for item in fs::read_dir(p)? {
            let item = item?;
            segment(item.file_name().to_str().context("文件名无效")?)?;
            inspect(&item.path())?;
        }
    }
    Ok(())
}
pub fn copy_exclusive(src: &Path, dst: &Path) -> Result<()> {
    let mut f = File::open(src)?;
    ensure!(f.metadata()?.is_file(), "源不是文件");
    let mut temp = NamedTempFile::new_in(native_dir(dst.parent().context("没有父目录")?)?)?;
    std::io::copy(&mut f, &mut temp)?;
    temp.as_file().sync_all()?;
    temp.persist_noclobber(native_file(dst)?)?;
    Ok(())
}
fn relocate(src: &Path, dst: &Path) -> Result<()> {
    ensure!(!dst.try_exists()?, "目标已有同名文件");
    match fs::rename(src, dst) {
        Err(e) if e.kind() == std::io::ErrorKind::CrossesDevices && src.is_file() => {
            let stamp = src.metadata()?;
            copy_exclusive(src, dst)?;
            ensure!(
                stamp.modified()? == src.metadata()?.modified()?
                    && stamp.len() == dst.metadata()?.len(),
                "跨盘移动时文件已变化，原文件已保留"
            );
            fs::remove_file(src)?;
        }
        Err(e) => return Err(e.into()),
        _ => {}
    }
    Ok(())
}
impl Vault {
    pub fn unique(&self, file: &str, suffix: &str) -> Result<String> {
        let extension = ext(file);
        for i in 1..=500 {
            let tag = if i == 1 {
                String::new()
            } else {
                format!(" {i}")
            };
            let target = child(
                parent(file),
                &format!("{}（{suffix}{tag}）.{extension}", stem(file)),
            )?;
            if !self.resolve(&target)?.try_exists()? {
                return Ok(target);
            }
        }
        bail!("同名文件太多")
    }
    pub fn duplicate(&self, file: &str) -> Result<String> {
        self.protect(file)?;
        let new = self.unique(file, "副本")?;
        copy_exclusive(&self.resolve(file)?, &self.resolve(&new)?)?;
        Ok(new)
    }
    pub fn trash(&self, path: &str) -> Result<String> {
        self.protect(path)?;
        let p = self.resolve(path)?;
        inspect(&p)?;
        let files = if p.is_dir() {
            self.files()?
                .into_iter()
                .filter(|f| under(f, path))
                .collect()
        } else {
            vec![path.to_owned()]
        };
        self.snapshot(
            "回收",
            &files.iter().map(String::as_str).collect::<Vec<_>>(),
            false,
        )?;
        let uid = id();
        let dir = self.area("file-trash")?.join(&uid);
        fs::create_dir(&dir)?;
        atomic_json(
            &dir.join("item.json"),
            &json!({"id":uid,"path":path,"deletedAt":chrono::Utc::now().to_rfc3339(),"folder":p.is_dir()}),
        )?;
        relocate(&p, &dir.join("payload"))?;
        self.relocate_drafts(path, path, Some(&uid), false)
            .context("文件已回收，请检查草稿")?;
        Ok(uid)
    }
    fn trash_entry(&self, uid: &str) -> Result<(PathBuf, V)> {
        ensure!(Uuid::parse_str(uid)?.to_string() == uid, "无效回收条目");
        let p = self.area("file-trash")?.join(uid);
        ensure!(
            plain(&fs::symlink_metadata(&p)?) && dunce::canonicalize(&p)? == p,
            "回收条目已变化"
        );
        let v = strict_json(&p.join("item.json"))?;
        let m = fs::symlink_metadata(p.join("payload"))?;
        ensure!(
            plain(&m) && v["id"] == uid && v["folder"] == m.is_dir() && v["path"].is_string(),
            "回收记录不一致"
        );
        Ok((p, v))
    }
    pub fn list_trash(&self) -> Result<V> {
        let mut rows = Vec::new();
        for item in fs::read_dir(self.area("file-trash")?)? {
            if let Ok((_, v)) = self.trash_entry(&item?.file_name().to_string_lossy()) {
                rows.push(v)
            }
        }
        rows.sort_by(|a, b| b["deletedAt"].as_str().cmp(&a["deletedAt"].as_str()));
        Ok(json!(rows))
    }
    pub fn restore_trash(&self, uid: &str, alternate: &str) -> Result<String> {
        let (dir, record) = self.trash_entry(uid)?;
        let source = dir.join("payload");
        inspect(&source)?;
        let from = record["path"].as_str().unwrap();
        let to = if alternate.trim().is_empty() {
            from
        } else {
            alternate.trim()
        };
        ensure!(
            record["folder"] == true || ext(from) == ext(to),
            "请保留扩展名"
        );
        for n in to.split('/') {
            segment(n)?
        }
        self.mkdirs(parent(to))?;
        let dest = self.resolve(to)?;
        relocate(&source, &dest)?;
        fs::remove_file(dir.join("item.json"))?;
        fs::remove_dir(dir)?;
        self.relocate_drafts(from, to, Some(uid), true)?;
        Ok(to.into())
    }
    pub fn purge(&self, expected: &V) -> Result<()> {
        let (dir, item) = self.trash_entry(expected["id"].as_str().context("缺少回收标识")?)?;
        ensure!(
            &item == expected && fs::read_dir(&dir)?.count() == 2,
            "条目发生变化，拒绝删除"
        );
        let payload = dir.join("payload");
        inspect(&payload)?;
        ensure!(
            dir.parent() == Some(self.area("file-trash")?.as_path()),
            "无效目录"
        );
        if payload.is_dir() {
            fs::remove_dir_all(payload)?
        } else {
            fs::remove_file(payload)?
        }
        fs::remove_file(dir.join("item.json"))?;
        fs::remove_dir(dir)?;
        Ok(())
    }
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct Move {
    pub from: String,
    pub folder: String,
    pub name: String,
}
#[derive(Debug)]
pub struct Plan {
    pub input: Move,
    pub preview: V,
    pub edits: Vec<(String, Note, String)>,
}
impl Vault {
    pub fn preview_move(&self, input: Move) -> Result<Plan> {
        let from = input.from.as_str();
        self.protect(from)?;
        let p = self.resolve(from)?;
        inspect(&p)?;
        let mut name = input.name.trim().to_string();
        if p.is_file() && ext(from) != ext(&name) {
            name.push('.');
            name.push_str(&ext(from))
        }
        let to = child(&input.folder, &name)?;
        let dest = self.resolve(&to)?;
        ensure!(
            !under(&to.to_lowercase(), &from.to_lowercase()) && !dest.try_exists()?,
            "目标已存在或位于原目录中"
        );
        let mut edits = Vec::new();
        let mut changes = vec![];
        let mut warnings = vec![];
        let files = self.files()?;
        let mut versions = std::collections::BTreeMap::new();
        let targets = crate::references::Targets::new(&files);
        for f in &files {
            if under(f, from) {
                let m = self.resolve(f)?.metadata()?;
                versions.insert(f.clone(), json!([m.len(), millis(m.modified()?)]));
            }
            if !matches!(ext(f).as_str(), "md" | "canvas") {
                continue;
            }
            let Some(note) = self.read(f)? else { continue };
            if is_inbox(f, &note.text) {
                continue;
            }
            let new_file = mapped(f, from, &to);
            let mut text = note.text.clone();
            let mut count = 0;
            if ext(f) == "canvas" {
                let bom = if text.starts_with('\u{feff}') {
                    "\u{feff}"
                } else {
                    ""
                };
                let Ok(mut doc) = serde_json::from_str::<V>(&text[bom.len()..]) else {
                    warnings.push(json!({"path":f,"message":"白板格式异常，已保留原文"}));
                    continue;
                };
                for card in doc["nodes"].as_array_mut().into_iter().flatten() {
                    for key in ["file", "background"] {
                        if let Some(old) = card[key].as_str().filter(|old| under(old, from)) {
                            card[key] = json!(mapped(old, from, &to));
                            count += 1
                        }
                    }
                }
                if count > 0 {
                    text = format!("{bom}{}\n", serde_json::to_string_pretty(&doc)?)
                }
            } else {
                for link in markdown::file_references(&note.text).into_iter().rev() {
                    let (s, suffix) = crate::references::split(&link.target);
                    let paths = targets.resolve(f, s, link.wiki);
                    if paths.len() != 1 {
                        if paths.iter().any(|x| under(x, from)) {
                            warnings.push(json!({"path":f,"message":"同名链接无法确定，保留原文"}))
                        }
                        continue;
                    }
                    let resolved = paths[0];
                    let target = mapped(resolved, from, &to);
                    if target == resolved && (link.wiki || parent(&new_file) == parent(f)) {
                        continue;
                    }
                    let updated = if link.wiki {
                        let root = if !target.contains('/')
                            && targets
                                .resolve(f, &target, true)
                                .iter()
                                .any(|s| *s != resolved)
                        {
                            "./"
                        } else {
                            ""
                        };
                        let name = if ext(s) != "md" && ext(&target) == "md" {
                            &target[..target.len() - 3]
                        } else {
                            &target
                        };
                        format!("{root}{name}")
                    } else {
                        encode(&relative(&new_file, &target))
                    };
                    if updated == s {
                        continue;
                    }
                    text.replace_range(link.span, &format!("{updated}{suffix}"));
                    count += 1;
                }
            }
            if count > 0 {
                changes.push(json!({"path":f,"count":count}));
                versions.insert(f.clone(), json!([note.revision, revision(text.as_bytes())]));
                edits.push((f.clone(), note, text));
            }
        }
        let token = revision(&serde_json::to_vec(&(&input, &to, versions))?);
        let preview =
            json!({"from":from,"to":to,"changes":changes,"warnings":warnings,"token":token});
        Ok(Plan {
            input,
            preview,
            edits,
        })
    }
    pub fn apply_move(&self, plan: Plan, token: &str) -> Result<V> {
        ensure!(plan.preview["token"] == token, "预览已失效");
        let next = self.preview_move(plan.input)?;
        ensure!(next.preview["token"] == token, "预览后文件已变化，请重试");
        let from = &next.input.from;
        let to = next.preview["to"].as_str().unwrap();
        let src = self.resolve(from)?;
        let dst = self.resolve(to)?;
        let scope = self
            .files()?
            .into_iter()
            .filter(|f| under(f, from) || next.edits.iter().any(|(name, _, _)| name == f))
            .collect::<Vec<_>>();
        self.snapshot(
            "移动前",
            &scope.iter().map(String::as_str).collect::<Vec<_>>(),
            false,
        )?;
        ensure!(!dst.try_exists()?, "已存在同名目标");
        fs::rename(&src, &dst)?;
        let mut rewrites: Vec<(String, String, String)> = vec![];
        for (path, old, text) in next.edits {
            let name = mapped(&path, from, to);
            match self.replace(&name, &text, &old.revision) {
                Ok(saved) => rewrites.push((name, old.text, saved.revision)),
                Err(e) => {
                    for (p, original, rev) in rewrites.iter().rev() {
                        self.replace(p, original, rev)
                            .context("部分移动失败，请检查移动前快照")?;
                    }
                    ensure!(!src.exists(), "回退目标被占用，请检查移动前快照");
                    fs::rename(&dst, &src)?;
                    return Err(e);
                }
            }
        }
        self.relocate_drafts(from, to, None, false)
            .context("移动已完成，请检查草稿")?;
        Ok(
            json!({"from":from,"to":to,"affected":rewrites.iter().map(|r|&r.0).collect::<Vec<_>>() }),
        )
    }
}
