use super::*;

impl Transfer {
    pub(super) fn diff(&mut self) -> Result<()> {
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
    pub(super) fn compare(&self, s: &Service, remote: &Remote, name: &str) -> Result<V> {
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
}
