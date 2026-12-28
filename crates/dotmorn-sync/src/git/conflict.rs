use super::*;
use std::io::Write;
#[derive(Serialize)]
struct Stage {
    file: String,
    mode: String,
    hash: String,
    n: usize,
}
type Side = HashMap<String, Option<String>>;
fn kind(base: Option<&str>, ours: Option<&str>, theirs: Option<&str>) -> &'static str {
    if base.is_none() {
        return "add-add";
    }
    let a = ours.is_some() && ours != base;
    let b = theirs.is_some() && theirs != base;
    match (a, b, ours.is_none() || theirs.is_none()) {
        (true, true, _) if ours != theirs => "rename-rename",
        (true, _, true) | (_, true, true) => "rename-delete",
        (true, _, _) | (_, true, _) => "rename-modify",
        (_, _, true) => "modify-delete",
        _ => "content",
    }
}
impl Git<'_> {
    fn stages(&self) -> Result<Vec<Stage>> {
        let data = self.run(&["ls-files", "-u", "-z"])?;
        let mut out = vec![];
        for item in split_z(&data) {
            let (meta, file) = item.split_once('\t').context(STALE)?;
            let fields: Vec<_> = meta.split(' ').collect();
            ensure!(
                fields.len() == 3 && oid(fields[1]) && matches!(fields[2], "1" | "2" | "3"),
                STALE
            );
            out.push(Stage {
                file: file.into(),
                mode: fields[0].into(),
                hash: fields[1].into(),
                n: fields[2].parse()?,
            });
        }
        Ok(out)
    }
    fn side(&self, base: &str, head: &str) -> Result<Side> {
        let data = self.run(&[
            "diff",
            "--no-ext-diff",
            "--no-textconv",
            "--name-status",
            "--find-renames",
            "-z",
            base,
            head,
        ])?;
        let mut parts = split_z(&data);
        let mut result = Side::new();
        while let Some(status) = parts.next() {
            let before = parts.next().context(STALE)?;
            if status.starts_with('R') {
                result.insert(before.into(), Some(parts.next().context(STALE)?.into()));
            }
            if status == "D" {
                result.insert(before.into(), None);
            }
            if status.starts_with('C') {
                parts.next().context(STALE)?;
            }
        }
        Ok(result)
    }
    fn sides(&self) -> Result<(Side, Side)> {
        let m = self.run(&["rev-parse", "--git-path", "MERGE_HEAD"])?;
        let file = self.v.root.join(m.trim_end());
        vault::regular(&file)?;
        let h = String::from_utf8(vault::limited(&file, 1024)?)?;
        ensure!(oid(h.trim()), STALE);
        let base = self.run(&["merge-base", "--all", "HEAD", h.trim()])?;
        ensure!(oid(base.trim()), STALE);
        Ok((
            self.side(base.trim(), "HEAD")?,
            self.side(base.trim(), h.trim())?,
        ))
    }
    pub(super) fn groups(&self, conflicts: &[&str]) -> Result<Vec<V>> {
        if conflicts.is_empty() {
            return Ok(vec![]);
        }
        let stages = self.stages()?;
        let sides = self.sides().ok();
        let mut groups: Vec<(Option<String>, BTreeSet<String>)> = vec![];
        let mut hits = HashMap::new();
        if let Some((a, b)) = &sides {
            let bases: BTreeSet<_> = a
                .iter()
                .chain(b)
                .filter(|(_, s)| s.is_some())
                .map(|(n, _)| n)
                .collect();
            for base in bases {
                let aliases = BTreeSet::from_iter(
                    [
                        Some(base.clone()),
                        a.get(base).cloned().flatten(),
                        b.get(base).cloned().flatten(),
                    ]
                    .into_iter()
                    .flatten(),
                );
                if !aliases.iter().any(|n| conflicts.contains(&n.as_str())) {
                    continue;
                }
                for n in &aliases {
                    *hits.entry(n.clone()).or_insert(0) += 1;
                }
                groups.push((Some(base.clone()), aliases));
            }
        }
        groups.retain(|(_, files)| files.iter().all(|p| hits[p] == 1));
        for &name in conflicts {
            if !groups.iter().any(|(_, set)| set.contains(name)) {
                groups.push((None, BTreeSet::from([name.to_owned()])))
            }
        }
        let mut out = vec![];
        for (original, files) in groups {
            let path = conflicts
                .iter()
                .find(|&&f| files.contains(f))
                .context(STALE)?;
            let entries = stages
                .iter()
                .filter(|s| files.contains(&s.file))
                .collect::<Vec<_>>();
            let mut stages = HashSet::new();
            let mut valid = sides.is_some()
                && !entries.is_empty()
                && files.len() <= 4
                && entries
                    .iter()
                    .all(|e| valid_stage(&e.mode) && stages.insert(e.n))
                && files.iter().all(|f| {
                    hits.get(f).copied().unwrap_or(0) <= 1
                        && policy::safe(f).is_ok()
                        && supported(f)
                        && ext(f) == ext(path)
                });
            let staged = |n| entries.iter().find(|e| e.n == n).map(|e| e.file.as_str());
            let base = original.as_deref().or_else(|| staged(1));
            let (ours, theirs) = if let (Some(base), Some((a, b))) = (base, &sides) {
                let left = a.get(base).map(|s| s.as_deref()).unwrap_or(Some(base));
                let right = b.get(base).map(|s| s.as_deref()).unwrap_or(Some(base));
                (left, right)
            } else {
                (staged(2), staged(3))
            };
            valid &= ours.into_iter().chain(theirs).all(|n| files.contains(n));
            out.push(json!({"path":path,"paths":files,"basePath":base,"oursPath":ours,"theirsPath":theirs,
                "kind":if valid{kind(base,ours,theirs)}else{"ambiguous"},"resolvable":valid}));
        }
        Ok(out)
    }
    fn working(&self, f: &str) -> Result<V> {
        let p = match self.v.resolve(f) {
            Ok(path) if path.try_exists()? => path,
            Ok(_) => return Ok(V::Null),
            Err(e)
                if e.downcast_ref::<std::io::Error>()
                    .is_some_and(|e| e.kind() == std::io::ErrorKind::NotFound) =>
            {
                return Ok(V::Null)
            }
            Err(e) => return Err(e),
        };
        vault::regular(&p)?;
        if document(f) {
            return Ok(json!(self.v.required(f)?));
        }
        let data = vault::limited(&p, 12 * 1024 * 1024)?;
        Ok(json!({"text":STANDARD.encode(&data),"revision":revision(&data)}))
    }
    pub(super) fn conflict(&self, file: &str) -> Result<V> {
        policy::safe(file)?;
        let state = self.state()?;
        let mut group = state["conflictGroups"]
            .as_array()
            .context(STALE)?
            .iter()
            .find(|g| {
                g["resolvable"] == true
                    && g["paths"]
                        .as_array()
                        .is_some_and(|paths| paths.iter().any(|f| f == file))
            })
            .context("此冲突已变化或需要在本机 Git 中手动解决")?
            .clone();
        let files: Vec<String> = serde_json::from_value(group["paths"].clone())?;
        let entries: Vec<_> = self
            .stages()?
            .into_iter()
            .filter(|e| files.contains(&e.file))
            .collect();
        ensure!(!entries.is_empty(), STALE);
        let hash = revision(&serde_json::to_vec(&json!([
            group,
            self.run(&["rev-parse", "HEAD"])?,
            self.run(&["rev-parse", "--verify", "MERGE_HEAD"])?,
            entries
        ]))?);
        group["fingerprint"] = hash.into();
        let binary = !document(file);
        group["binary"] = binary.into();
        for (i, key) in ["base", "ours", "theirs"].iter().enumerate() {
            let mut found = entries.iter().filter(|v| v.n == i + 1);
            group[*key] = if let Some(v) = found.next() {
                ensure!(found.next().is_none() && valid_stage(&v.mode), STALE);
                self.blob(&v.hash, binary)?.into()
            } else {
                V::Null
            };
        }
        for path in &files {
            group["current"][path] = self.working(path)?;
        }
        Ok(group)
    }
    fn write(&self, file: &str, body: &str, old: &V) -> Result<V> {
        let data = if document(file) {
            let bytes = body.as_bytes();
            policy::valid_body(file, bytes, false)?;
            bytes.to_vec()
        } else {
            STANDARD.decode(body).context("附件编码无效")?
        };
        ensure!(data.len() <= 12 * 1024 * 1024, "版本超过大小限制");
        let dir = self.v.mkdirs(vault::parent(file))?;
        let path = self.v.resolve(file)?;
        let mut tmp = tempfile::NamedTempFile::new_in(vault::native_dir(&dir)?)?;
        tmp.write_all(&data)?;
        tmp.as_file().sync_all()?;
        self.s.check(Some(file))?;
        ensure!(
            self.working(file)?["revision"] == *old && self.v.resolve(file)? == path,
            STALE
        );
        let dest = vault::native_file(&path)?;
        if old.is_null() {
            tmp.persist_noclobber(dest).map_err(|e| e.error)?;
        } else {
            tmp.persist(dest).map_err(|e| e.error)?;
        }
        self.working(file)
    }
    pub(super) fn resolve(&self, input: &V) -> Result<V> {
        let file = text(&input["path"])?;
        let group = self.conflict(file)?;
        ensure!(
            input["fingerprint"] == group["fingerprint"]
                && input.get("text").is_some()
                && input.get("targetPath").is_some(),
            STALE
        );
        let files: Vec<String> = serde_json::from_value(group["paths"].clone())?;
        let expected = input["revisions"].as_object().context(STALE)?;
        ensure!(expected.len() == files.len(), STALE);
        let drafts = engine::drafts(self.v)?;
        let mut capture = vec![];
        for f in &files {
            self.s.check(Some(f))?;
            ensure!(
                !drafts.contains(&policy::fold(f))
                    && expected.get(f) == Some(&group["current"][f]["revision"]),
                STALE
            );
            if !expected[f].is_null() {
                capture.push(f.as_str())
            }
        }
        let target = &input["targetPath"];
        let body = &input["text"];
        if body.is_null() {
            ensure!(
                target.is_null() && input["confirmDelete"] == true,
                "请明确确认删除此冲突组。"
            )
        } else {
            let name = text(target)?;
            ensure!(
                files.iter().any(|p| p == name)
                    && (*target == group["oursPath"]
                        || *target == group["theirsPath"]
                        || group["oursPath"].is_null()
                            && group["theirsPath"].is_null()
                            && *target == group["basePath"]),
                STALE
            );
            if group["binary"] == true {
                ensure!(
                    *body == group["ours"] || *body == group["theirs"],
                    "附件只能选择一个原始版本。"
                )
            } else {
                policy::valid_body(name, text(body)?.as_bytes(), false)?;
            }
        }
        if !capture.is_empty() {
            self.v.snapshot("Git 冲突处理前", &capture, false)?;
        }
        let again = self.conflict(file)?;
        ensure!(again == group, STALE);
        if let Some(copy) = input["bothPath"].as_str().filter(|s| !s.is_empty()) {
            policy::safe(copy)?;
            ensure!(
                !body.is_null()
                    && body == &group["ours"]
                    && group["theirs"].is_string()
                    && group["theirsPath"].is_string()
                    && group["oursPath"].is_string()
                    && ext(file) == ext(copy)
                    && !files.iter().any(|f| policy::fold(f) == policy::fold(copy))
                    && !drafts.contains(&policy::fold(copy)),
                "请选择同类型的新路径保存传入版。"
            );
            self.write(copy, text(&group["theirs"])?, &V::Null)?;
        }
        let mut note = V::Null;
        if let Some(t) = target.as_str() {
            note = self.write(t, text(body)?, &expected[t])?;
            self.run(&["add", "--", t])?;
        }
        // Never remove an unrelated untracked alias or a file modified since review.
        for f in &files {
            if target == f {
                continue;
            }
            self.s.check(Some(f))?;
            ensure!(self.working(f)?["revision"] == expected[f], STALE);
            if !self
                .run(&["ls-files", "--unmerged", "-z", "--", f])?
                .is_empty()
            {
                self.run(&["rm", "--force", "--ignore-unmatch", "--", f])?;
            }
        }
        let state = self.state()?;
        ensure!(
            state["conflicts"]
                .as_array()
                .context(STALE)?
                .iter()
                .all(|c| !files.iter().any(|f| c == f)),
            "Git 尚未接受此合并结果。"
        );
        let mut notes = json!({});
        for f in files {
            notes[&f] = self.working(&f)?;
        }
        Ok(json!({"state":state,"notes":notes,"note":note}))
    }
}
