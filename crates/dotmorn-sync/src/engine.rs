//! Three-way reconciliation. A preview never creates a remote object. Only a
//! completed conditional write advances the journal, one path at a time.
use super::*;
use base64::{engine::general_purpose::STANDARD, Engine as _};
use remote::{strong, Remote, STALE};
use std::io::Write;

// Direction and hash map to the possible source indices and destinations.
type MoveCandidates<'a> = HashMap<(&'a str, &'a str), (Vec<usize>, Vec<&'a str>)>;

pub(super) struct Transfer {
    base: Baseline,
    local: Index,
    remote: Index,
    settled: Index,
    skipped: BTreeSet<String>,
    oversize: BTreeSet<String>,
    plan: V,
    ignored: usize,
    retained_deletes: usize,
}
fn risk(empty: bool, n: usize, count: usize) -> bool {
    empty || n >= 10 || (n > 0 && n * 10 >= count)
}
fn disk(v: &Vault, file: &str) -> Result<Option<Vec<u8>>> {
    let result = v.resolve(file).and_then(|p| {
        vault::regular(&p)?;
        vault::limited(&p, policy::limit(file))
    });
    match result {
        Ok(b) => Ok(Some(b)),
        Err(e)
            if e.downcast_ref::<std::io::Error>()
                .is_some_and(|e| e.kind() == std::io::ErrorKind::NotFound) =>
        {
            Ok(None)
        }
        Err(e) => Err(e),
    }
}
fn local(v: &Vault, name: &str, expected: Option<&Stamp>) -> Result<Option<Vec<u8>>> {
    let body = disk(v, name)?;
    ensure!(
        body.as_ref().map(|b| revision(b)).as_ref() == expected.map(|s| &s.hash),
        STALE
    );
    Ok(body)
}
pub(super) fn drafts(v: &Vault) -> Result<HashSet<String>> {
    let r = v.draft_list()?;
    ensure!(r["damaged"] == 0, "发现无法读取的草稿，请先核对。");
    Ok(r["items"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|d| !matches!(d["state"].as_str(), Some("same" | "cleanup" | "trash")))
        .filter_map(|d| d["path"].as_str().map(policy::fold))
        .collect())
}
impl Transfer {
    fn preview(s: &Service, c: &Config, k: &Keys, r: &mut Remote) -> Result<Self> {
        let base = Baseline::load(s.base_dir(c, k)?)?;
        let mut t = Self {
            base,
            local: Index::new(),
            remote: Index::new(),
            settled: Index::new(),
            skipped: BTreeSet::new(),
            oversize: BTreeSet::new(),
            plan: V::Null,
            ignored: 0,
            retained_deletes: 0,
        };
        t.walk(s, c, "")?;
        s.progress("正在读取远端目录…");
        let all = r.list()?;
        for (name, meta) in all {
            s.check(None)?;
            policy::safe(&name)?;
            if !c.accepts(&name, None) {
                t.ignored += 1;
                continue;
            }
            if t.oversize.contains(&name) || t.too_large(&name, meta.size)? {
                continue;
            }
            strong(&meta.tag)?;
            let old = t.base.data.get(&name);
            let stamp = if let Some(prev) = old.filter(|v| v.tag == meta.tag && v.size == meta.size)
            {
                prev.clone()
            } else {
                let mut stamp = Stamp::data(
                    &name,
                    &r.read(&name, &meta)?,
                    old.is_some_and(|p| p.managed),
                )?;
                stamp.tag = meta.tag;
                stamp
            };
            ensure!(
                t.local
                    .get(&name)
                    .is_none_or(|v| v.managed == stamp.managed),
                "同名收件箱的任务标记不一致"
            );
            if !c.accepts(&name, Some(stamp.managed)) {
                t.skipped.insert(name);
                continue;
            }
            t.remote.insert(name, stamp);
            if t.remote.len().is_multiple_of(100) {
                s.progress(format!("已检查远端 {} 项", t.remote.len()))
            }
        }
        for (name, meta) in &t.base.data {
            if !c.accepts(name, Some(meta.managed)) {
                t.skipped.insert(name.clone());
            }
            // Missing list entries are not evidence of deletion.
            if !t.remote.contains_key(name) && !t.skipped.contains(name) {
                r.fresh(name, None)?
            }
        }
        for f in &t.skipped {
            t.local.remove(f);
            t.remote.remove(f);
        }
        t.diff()?;
        Ok(t)
    }
    fn too_large(&mut self, f: &str, n: u64) -> Result<bool> {
        if n <= policy::limit(f) as u64 {
            return Ok(false);
        }
        ensure!(
            !matches!(ext(f).as_str(), "md" | "canvas" | "base"),
            "文档超过大小上限"
        );
        self.skipped.insert(f.into());
        self.oversize.insert(f.into());
        Ok(true)
    }
    fn walk(&mut self, s: &Service, c: &Config, dir: &str) -> Result<()> {
        let root = if dir.is_empty() {
            s.v.root.clone()
        } else {
            s.v.resolve(dir)?
        };
        for entry in fs::read_dir(&root)? {
            s.check(None)?;
            let e = entry?;
            let name = e
                .file_name()
                .into_string()
                .map_err(|_| anyhow!("文件名编码异常"))?;
            if policy::skip(&name) {
                self.ignored += 1;
                continue;
            }
            let path = vault::child(dir, &name)?;
            policy::safe(&path)?;
            let before = fs::symlink_metadata(e.path())?;
            ensure!(vault::plain(&before), "笔记库含链接或特殊文件，已停止同步");
            if before.is_dir() {
                self.walk(s, c, &path)?;
                continue;
            }
            if !c.accepts(&path, None) {
                self.ignored += 1;
                continue;
            }
            if self.too_large(&path, before.len())? {
                continue;
            }
            let data = disk(&s.v, &path)?.context(STALE)?;
            let stamp = Stamp::data(
                &path,
                &data,
                self.base.data.get(&path).is_some_and(|i| i.managed),
            )?;
            let after = fs::symlink_metadata(e.path())?;
            ensure!(
                before.len() == after.len() && before.modified()? == after.modified()?,
                STALE
            );
            if !c.accepts(&path, Some(stamp.managed)) {
                self.skipped.insert(path);
                continue;
            }
            self.local.insert(path, stamp);
            if self.local.len().is_multiple_of(120) {
                s.progress(format!("已检查本地 {} 项", self.local.len()))
            }
        }
        Ok(())
    }
    fn diff(&mut self) -> Result<()> {
        let files: BTreeSet<_> = self
            .local
            .keys()
            .chain(self.remote.keys())
            .chain(self.base.data.keys())
            .filter(|n| !self.skipped.contains(*n))
            .collect();
        policy::check_names(files.iter().copied())?;
        let mut changes = Vec::new();
        let mut deletes = 0;
        let mut moves: MoveCandidates<'_> = HashMap::new();
        for f in files {
            let l = self.local.get(f);
            let r = self.remote.get(f);
            let b = self.base.data.get(f);
            if l.map(|v| &v.hash) == r.map(|v| &v.hash) {
                if let (Some(l), Some(r)) = (l, r) {
                    self.settled.insert(
                        f.clone(),
                        Stamp {
                            tag: r.tag.clone(),
                            ..l.clone()
                        },
                    );
                }
                continue;
            }
            let kind = match b {
                None if l.is_some() && r.is_some() => "conflict",
                None => {
                    if l.is_some() {
                        "upload"
                    } else {
                        "download"
                    }
                }
                Some(b) if l.is_some_and(|a| a.hash == b.hash) => {
                    if r.is_some() {
                        "download"
                    } else {
                        "removeLocal"
                    }
                }
                Some(b) if r.is_some_and(|a| a.hash == b.hash) => {
                    if l.is_some() {
                        "upload"
                    } else {
                        "removeRemote"
                    }
                }
                _ => "conflict",
            };
            if kind.starts_with("remove") {
                deletes += 1;
                let side = if kind == "removeLocal" {
                    "download"
                } else {
                    "upload"
                };
                moves
                    .entry((side, &b.context(STALE)?.hash))
                    .or_default()
                    .0
                    .push(changes.len());
            } else if b.is_none() && kind != "conflict" {
                moves
                    .entry((kind, &l.or(r).context(STALE)?.hash))
                    .or_default()
                    .1
                    .push(f);
            }
            changes.push(json!({"kind":kind,"path":f,"size":l.map_or(0,|v|v.size).max(r.map_or(0,|v|v.size)),"local":l.is_some(),"remote":r.is_some()}));
        }
        for (old, new) in moves.values() {
            if let ([i], [name]) = (old.as_slice(), new.as_slice()) {
                changes[*i]["renamed"] = json!(name);
            }
        }
        let count = self
            .base
            .data
            .keys()
            .filter(|f| !self.skipped.contains(*f))
            .count();
        let empty = count != 0 && (self.local.is_empty() || self.remote.is_empty());
        self.plan = json!({"id":vault::id(),"changes":changes,"first":self.base.first,"empty":empty,"danger":risk(empty,deletes,count),
            "deletes":deletes,"unchanged":self.settled.len(),"ignored":self.ignored+self.skipped.len(),"oversize":self.oversize});
        Ok(())
    }
    fn compare(&self, s: &Service, remote: &Remote, name: &str) -> Result<V> {
        ensure!(
            self.plan["changes"]
                .as_array()
                .context(STALE)?
                .iter()
                .any(|v| v["path"] == name),
            STALE
        );
        let l = self.local.get(name);
        let r = self.remote.get(name);
        let size = l.map_or(0, |s| s.size).max(r.map_or(0, |s| s.size));
        let text = policy::is_text(name) && size <= vault::NOTE_LIMIT as u64;
        let image = matches!(
            ext(name).as_str(),
            "png" | "jpg" | "jpeg" | "gif" | "webp" | "avif"
        ) && size <= 12 * 1024 * 1024;
        let mut out = json!({"text":text,"image":image});
        if text || image {
            let render = |bytes: Vec<u8>| -> Result<V> {
                if text {
                    return Ok(json!(
                        String::from_utf8(bytes).context("文件不是有效的 UTF-8 文本")?
                    ));
                }
                let mut e = ext(name);
                if e == "jpg" {
                    e = "jpeg".to_owned()
                }
                Ok(json!(format!(
                    "data:image/{e};base64,{}",
                    STANDARD.encode(bytes)
                )))
            };
            if let Some(b) = local(&s.v, name, l)? {
                out["local"] = render(b)?;
            }
            if let Some(r) = r {
                out["remote"] = render(remote.read(name, r)?)?;
            }
            if text {
                if let Some(b) = self.base.previous(name) {
                    out["base"] = b.into();
                }
            }
        }
        Ok(out)
    }
    fn authorize_write(s: &Service, name: &str) -> Result<()> {
        s.check(Some(name))?;
        ensure!(
            !drafts(&s.v)?.contains(&policy::fold(name)),
            "请先处理未保存编辑或待恢复的草稿"
        );
        Ok(())
    }
    fn replace(
        s: &Service,
        name: &str,
        expected: Option<&Stamp>,
        incoming: Option<&[u8]>,
    ) -> Result<()> {
        let _lock = s.v.write_lock().context("写锁")?;
        Self::authorize_write(s, name).context("核对编辑状态")?;
        local(&s.v, name, expected).context("同步前重新读取")?;
        let dir = s.v.mkdirs(vault::parent(name)).context("新建同步目录")?;
        let path = s.v.resolve(name).context("定位同步文件")?;
        if expected.is_some() {
            s.v.snapshot("同步前 · 本地版本", &[name], false)?;
        }
        let temp = if let Some(bytes) = incoming {
            let mut tmp = tempfile::NamedTempFile::new_in(vault::native_dir(&dir)?)
                .context("临时同步文件")?;
            tmp.write_all(bytes)?;
            tmp.as_file().sync_all()?;
            if expected.is_some() {
                let perms = path.metadata()?.permissions();
                ensure!(!perms.readonly(), "目标文件是只读的");
                tmp.as_file().set_permissions(perms)?;
            }
            Some(tmp)
        } else {
            None
        };
        Self::authorize_write(s, name)?;
        ensure!(s.v.resolve(name)? == path, STALE);
        local(&s.v, name, expected).context("同步前重新读取")?;
        if let Some(tmp) = temp {
            if expected.is_some() {
                tmp.persist(vault::native_file(&path)?)
                    .map_err(|e| e.error)?;
            } else {
                tmp.persist_noclobber(vault::native_file(&path)?)
                    .map_err(|e| e.error)
                    .context("保存新同步文件")?;
            }
        } else if expected.is_some() {
            fs::remove_file(path)?;
        }
        lock(&s.state).changed = true;
        Ok(())
    }
    fn record(&mut self, s: &Service, name: &str, entry: Option<Stamp>) -> Result<()> {
        s.check(Some(name))?;
        if let Some(data) = local(&s.v, name, entry.as_ref())? {
            self.base
                .remember(name, entry.as_ref().context(STALE)?, &data)
                .context("保存公共版本")?;
        }
        self.base.checkpoint(name, entry).context("同步检查点")
    }
    fn upload(
        &mut self,
        s: &Service,
        r: &mut Remote,
        name: &str,
        v: &Stamp,
        old: Option<&Stamp>,
    ) -> Result<()> {
        Self::authorize_write(s, name)?;
        let bytes = local(&s.v, name, Some(v))?.context(STALE)?;
        let tag = r.write(name, &bytes, old.map(|v| v.tag.as_str()))?;
        let uploaded = Stamp { tag, ..v.clone() };
        r.fresh(name, Some(&uploaded))?;
        self.record(s, name, Some(uploaded))
    }
    fn keep(
        &mut self,
        s: &Service,
        c: &Config,
        r: &mut Remote,
        name: &str,
        meta: &Stamp,
        bytes: &[u8],
    ) -> Result<()> {
        let (stem, suffix) = name.rsplit_once('.').context(STALE)?;
        let copy = format!("{} (远端副本 {}).{}", stem, &meta.hash[..10], suffix);
        ensure!(
            !meta.managed && c.accepts(&copy, Some(false)),
            "请手动合并，副本路径受限"
        );
        let l = self.local.get(&copy).cloned();
        let remote = self.remote.get(&copy).cloned();
        ensure!(
            l.iter().chain(&remote).all(|v| v.hash == meta.hash),
            "同名冲突副本已存在且内容不同"
        );
        policy::safe(&copy)?;
        Self::authorize_write(s, &copy)?;
        local(&s.v, &copy, l.as_ref())?;
        r.fresh(&copy, remote.as_ref())?;
        if l.is_none() {
            Self::replace(s, &copy, None, Some(bytes))?;
        }
        if let Some(e) = remote {
            self.record(s, &copy, Some(e))
        } else {
            self.upload(s, r, &copy, meta, None)
        }
    }
    fn perform(
        &mut self,
        s: &Service,
        c: &Config,
        r: &mut Remote,
        name: &str,
        choice: &str,
        decision: &V,
    ) -> Result<()> {
        let l = self.local.get(name).cloned();
        let other = self.remote.get(name).cloned();
        Self::authorize_write(s, name)?;
        local(&s.v, name, l.as_ref())?;
        r.fresh(name, other.as_ref())?;
        let incoming = other.as_ref().map(|e| r.read(name, e)).transpose()?;
        if choice == "remote" {
            r.fresh(name, other.as_ref())?;
            Self::replace(s, name, l.as_ref(), incoming.as_deref())?;
            self.record(s, name, other)?;
        } else {
            if let (Some(meta), Some(data)) = (&other, &incoming) {
                s.v.archive_bytes("同步前 · 远端版本", name, data)?;
                if choice == "both" {
                    self.keep(s, c, r, name, meta, data)?;
                }
            }
            if choice == "merge" {
                let bytes = decision["text"].as_str().context(STALE)?.as_bytes();
                let meta = Stamp::data(name, bytes, l.iter().chain(&other).any(|v| v.managed))?;
                r.fresh(name, other.as_ref())?;
                Self::replace(s, name, l.as_ref(), Some(bytes))?;
                self.upload(s, r, name, &meta, other.as_ref())?;
            } else if let Some(v) = l {
                self.upload(s, r, name, &v, other.as_ref())?;
            } else if let Some(e) = other {
                Self::authorize_write(s, name)?;
                local(&s.v, name, None)?;
                r.remove(name, &e.tag)?;
                r.fresh(name, None)?;
                self.record(s, name, None)?;
            }
        }
        lock(&s.state).count += 1;
        Ok(())
    }
    fn apply(&mut self, s: &Service, c: &Config, r: &mut Remote, req: &V) -> Result<()> {
        let mut queue = vec![];
        let mut deletes = 0;
        let old_drafts = drafts(&s.v)?;
        for item in self.plan["changes"].as_array().context(STALE)? {
            let path = item["path"].as_str().context(STALE)?;
            s.check(Some(path))?;
            ensure!(
                !old_drafts.contains(&policy::fold(path)),
                "请先处理待恢复的草稿"
            );
            let decision = &req["decisions"][path];
            let choice = match item["kind"].as_str() {
                Some("removeRemote" | "upload") => "local",
                Some("removeLocal" | "download") => "remote",
                Some("conflict") => decision["choice"].as_str().context("请逐项处理冲突")?,
                _ => bail!(STALE),
            };
            let delete = match choice {
                "local" => item["local"] == false,
                "remote" => item["remote"] == false,
                "both" => {
                    ensure!(
                        item["local"] == true
                            && item["remote"] == true
                            && !vault::INBOXES.iter().any(|n| path.eq_ignore_ascii_case(n)),
                        "收件箱或删除冲突请手动合并"
                    );
                    false
                }
                "merge" => {
                    ensure!(policy::is_text(path), "仅支持合并文本");
                    Stamp::data(
                        path,
                        decision["text"].as_str().context(STALE)?.as_bytes(),
                        self.local
                            .get(path)
                            .into_iter()
                            .chain(self.remote.get(path))
                            .any(|m| m.managed),
                    )?;
                    false
                }
                _ => bail!("请逐项处理冲突"),
            };
            if delete {
                deletes += 1;
            }
            queue.push((delete, path.to_string(), choice, decision));
        }
        ensure!(
            deletes == 0 || req["approveDeletes"] == true,
            "尚未确认删除，已保留两端文件。"
        );
        ensure!(
            req["approveRisk"] == true
                || !(self.plan["danger"] == true || risk(false, deletes, self.base.data.len())),
            "高风险变更需要再次确认。"
        );
        let reloaded = Baseline::load(self.base.dir.clone())?;
        ensure!(
            self.base.data == reloaded.data && self.base.first == reloaded.first,
            "基线已变化，请重新预览。"
        );
        // Re-probe the actual destination of each destructive batch. A
        // configuration or server upgrade may have changed its capabilities.
        let deleting_remote = queue
            .iter()
            .any(|(delete, _, choice, _)| *delete && *choice == "local");
        if self.base.first || !lock(&s.state).ready || deleting_remote {
            let conditional_delete = r.probe()?;
            if !conditional_delete && deleting_remote {
                // Keep the previous baseline so the next preview can still
                // report these deletions. Never substitute unconditional DELETE.
                let before = queue.len();
                queue.retain(|(delete, _, choice, _)| !*delete || *choice != "local");
                self.retained_deletes = before - queue.len();
            }
        }
        for (name, m) in &self.settled {
            if self
                .base
                .data
                .get(name)
                .is_none_or(|old| old.hash != m.hash)
                && policy::is_text(name)
            {
                self.base
                    .remember(name, m, &local(&s.v, name, Some(m))?.context(STALE)?)?;
            }
            self.base.data.insert(name.clone(), m.clone());
        }
        self.base.data.retain(|n, _| {
            self.skipped.contains(n) || self.local.contains_key(n) || self.remote.contains_key(n)
        });
        s.check(None)?;
        if queue.is_empty() && !reloaded.first && self.base.data == reloaded.data {
            return Ok(());
        }
        self.base.save()?;
        queue.sort_by_key(|row| row.0);
        for (i, (_, path, choice, decision)) in queue.iter().enumerate() {
            s.progress(format!("正在同步 {} / {}", i + 1, queue.len()));
            self.perform(s, c, r, path, choice, decision)?;
        }
        self.base.save()?;
        self.base.prune()
    }
}
impl Service {
    fn finished(&self, c: &Config, message: String) -> Result<V> {
        self.check(None)?;
        let mut st = lock(&self.state);
        let time = now();
        self.persist(c, st.secret.as_ref(), true, time)?;
        st.last = time;
        st.ready = true;
        st.retry_at = 0;
        st.attempts = 0;
        st.blocked = false;
        st.plan = V::Null;
        st.transfer = None;
        Ok(json!({"message":message}))
    }
    pub(super) fn transfer(&self, kind: &str, req: &V, c: &Config, k: &Keys) -> Result<V> {
        if matches!(kind, "test" | "browse" | "mkdir") {
            let config: Config = serde_json::from_value::<Config>(req["config"].clone())
                .context("同步设置无效")?
                .clean()?;
            let keys = self.input(&config, &req["keys"])?;
            let mut r = Remote::new(self, &config, &keys)?;
            ensure!(
                kind == "browse" || !config.prefix.is_empty(),
                "请选择专用的远端子目录或前缀。"
            );
            if kind == "mkdir" {
                r.mkdir(&config.prefix)?;
                return Ok(json!({"message":"目标目录已创建或已存在。"}));
            }
            let folders = r.browse()?;
            if kind == "test" {
                let can_delete = r.probe()?;
                let message = if can_delete {
                    "测试通过 · 可列出目录、读写及条件删除。"
                } else {
                    "可列出目录及读写。服务不校验删除时的文件版本，将保留远端文件。"
                };
                return Ok(json!({"message":message,"conditionalDelete":can_delete}));
            }
            return Ok(
                json!({"folders":folders,"message":if folders.is_empty(){"未发现子目录。"}else{"请选择子目录。"}}),
            );
        }
        ensure!(
            matches!(kind, "preview" | "auto" | "compare" | "apply"),
            "无效的同步操作。"
        );
        if c.provider == "git" {
            #[cfg(not(any(target_os = "android", target_os = "ios")))]
            {
                ensure!(matches!(kind, "preview" | "auto"), "无效 Git 操作");
                let count = self.run_git(c)?;
                lock(&self.state).count = count;
                return self.finished(c, format!("Git 同步完成 · 自动提交 {count} 个文件。"));
            }
            #[cfg(any(target_os = "android", target_os = "ios"))]
            bail!("移动端请使用 WebDAV 或 S3 同步。")
        }
        ensure!(!c.prefix.is_empty(), "请选择专用的远端子目录或前缀。");
        let mut r = Remote::new(self, c, k)?;
        let mut task = if matches!(kind, "compare" | "apply") {
            let t = lock(&self.state).transfer.take().context(STALE)?;
            ensure!(req["id"] == t.plan["id"], STALE);
            t
        } else {
            Transfer::preview(self, c, k, &mut r)?
        };
        if kind == "compare" {
            let result = task.compare(self, &r, req["path"].as_str().context(STALE)?);
            lock(&self.state).transfer = Some(task);
            return Ok(json!({"comparison":result?}));
        }
        let plan = &task.plan;
        if kind == "preview"
            || kind == "auto"
                && (plan["first"] == true
                    || plan["danger"] == true
                    || plan["deletes"] != 0
                    || plan["changes"]
                        .as_array()
                        .context(STALE)?
                        .iter()
                        .any(|v| v["kind"] == "conflict"))
        {
            let msg = if plan["first"] == true {
                "首次同步，请核对两端文件。"
            } else if plan["danger"] == true {
                "检测到空目录或批量删除，已暂停。"
            } else {
                "预览完成，请核对变更。"
            };
            let out = json!({"message":msg,"plan":plan});
            lock(&self.state).transfer = Some(task);
            return Ok(out);
        }
        task.apply(self, c, &mut r, req)?;
        let msg = if task.retained_deletes > 0 {
            format!(
                "部分同步 · 服务不校验删除版本，已保留 {} 个远端文件。完成 {} 项，跳过超限文件 {} 个。",
                task.retained_deletes, lock(&self.state).count, task.oversize.len()
            )
        } else if task.oversize.is_empty() {
            format!(
                "同步完成 · {} 项变更，{} 项未变化。",
                lock(&self.state).count,
                task.settled.len()
            )
        } else {
            format!(
                "部分同步 · 附件超过大小限制，已跳过 {} 项。",
                task.oversize.len()
            )
        };
        self.finished(c, msg)
    }
}
