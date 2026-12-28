use super::*;

impl Transfer {
    pub(super) fn preview(s: &Service, c: &Config, k: &Keys, r: &mut Remote) -> Result<Self> {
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
    pub(super) fn too_large(&mut self, f: &str, n: u64) -> Result<bool> {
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
    pub(super) fn walk(&mut self, s: &Service, c: &Config, dir: &str) -> Result<()> {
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
}
