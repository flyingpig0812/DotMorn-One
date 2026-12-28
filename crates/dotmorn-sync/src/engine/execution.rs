use super::*;

impl Transfer {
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
    pub(super) fn apply(&mut self, s: &Service, c: &Config, r: &mut Remote, req: &V) -> Result<()> {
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
