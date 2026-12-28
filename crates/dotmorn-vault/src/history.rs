use super::*;
use std::collections::HashSet;

fn valid_id(s: &str) -> bool {
    s.len() == 51
        && (s.starts_with('h') || s.starts_with('b'))
        && s.is_ascii()
        && s[1..14].bytes().all(|b| b.is_ascii_digit())
        && &s[14..15] == "-"
        && Uuid::parse_str(&s[15..]).is_ok()
}
fn blob(store: &Path, hash: &str) -> Result<PathBuf> {
    ensure!(
        hash.len() == 64 && hash.bytes().all(|c| c.is_ascii_hexdigit()),
        "错误的快照标识"
    );
    Ok(store.join(format!("{hash}.blob")))
}
impl Vault {
    pub fn history_settings(&self) -> Result<V> {
        let f = self.area("local-history")?.join("settings.json");
        if f.try_exists()? {
            return strict_json(&f);
        }
        Ok(json!({"directory":"","auto":false,"days":1,"retention":30,"last":0,"failure":""}))
    }
    fn history_dir(&self, external: bool) -> Result<PathBuf> {
        if !external {
            return self.area("local-history");
        }
        let settings = self.history_settings()?;
        let p = Path::new(settings["directory"].as_str().unwrap_or(""));
        ensure!(
            p.is_absolute() && !p.starts_with(&self.root) && dunce::canonicalize(p)? == p,
            "请在笔记库外选择可用备份目录"
        );
        checked_dir(p, &format!("MyNode-{}", self.key))
    }
    pub fn choose_backup(&self, dir: &Path) -> Result<()> {
        let dir = dunce::canonicalize(dir)?;
        ensure!(
            dir.is_dir() && !dir.starts_with(&self.root),
            "备份目录必须位于笔记库外"
        );
        let mut prefs = self.history_settings()?;
        prefs["directory"] = json!(dir);
        prefs["last"] = json!(0);
        prefs["failure"] = json!("");
        atomic_json(&self.area("local-history")?.join("settings.json"), &prefs)
    }
    pub fn snapshot(&self, reason: &str, files: &[&str], external: bool) -> Result<V> {
        self.snapshot_checked(reason, files, external, |_| Ok(()))
    }
    pub fn snapshot_checked(
        &self,
        reason: &str,
        files: &[&str],
        external: bool,
        check: impl Fn(usize) -> Result<()>,
    ) -> Result<V> {
        let store = self.history_dir(external)?;
        let mut records = Vec::new();
        let mut unique = HashSet::new();
        for (i, name) in files.iter().enumerate() {
            check(i)?;
            if !unique.insert(*name) {
                continue;
            }
            let file = self.resolve(name)?;
            let mut stream = File::open(&file)?;
            let before = stream.metadata()?;
            ensure!(before.is_file(), "快照只支持文件");
            let mut digest = Sha256::new();
            let mut tmp = NamedTempFile::new_in(native_dir(&store)?)?;
            let mut buf = [0u8; 65536];
            loop {
                if external {
                    check(i)?;
                }
                let n = stream.read(&mut buf)?;
                if n == 0 {
                    break;
                }
                digest.update(&buf[..n]);
                tmp.write_all(&buf[..n])?;
            }
            let check = file.metadata()?;
            ensure!(
                check.len() == before.len() && check.modified()? == before.modified()?,
                "文件在备份时已改变"
            );
            let hash: String = digest
                .finalize()
                .iter()
                .map(|b| format!("{b:02x}"))
                .collect();
            let target = blob(&store, &hash)?;
            if target.try_exists()? {
                let m = fs::symlink_metadata(&target)?;
                ensure!(
                    plain(&m) && m.is_file() && m.len() == before.len(),
                    "历史记录损坏"
                );
                let mut existing = File::open(&target)?;
                let mut digest = Sha256::new();
                loop {
                    let n = existing.read(&mut buf)?;
                    if n == 0 {
                        break;
                    }
                    digest.update(&buf[..n])
                }
                ensure!(
                    digest
                        .finalize()
                        .iter()
                        .map(|b| format!("{b:02x}"))
                        .collect::<String>()
                        == hash,
                    "历史校验失败"
                );
            } else {
                tmp.as_file().sync_all()?;
                tmp.persist_noclobber(native_file(&target)?)?;
            }
            records.push(json!({"path":name,"hash":hash,"bytes":before.len()}));
        }
        check(files.len())?;
        let time = now();
        let name = format!("{}{}-{}", if external { "b" } else { "h" }, time, id());
        let record = json!({"id":name,"time":time,"reason":reason,"files":records,"excluded":[]});
        atomic_json(&store.join(format!("{name}.json")), &record)?;
        Ok(record)
    }
    /// Keep a remote revision even when the local path was removed or renamed.
    pub fn archive_bytes(&self, reason: &str, path: &str, bytes: &[u8]) -> Result<()> {
        for s in path.split('/') {
            segment(s)?;
        }
        let store = self.history_dir(false)?;
        let hash = revision(bytes);
        let target = blob(&store, &hash)?;
        if target.try_exists()? {
            regular(&target)?;
            ensure!(
                revision(&limited(&target, bytes.len())?) == hash,
                "历史校验失败"
            );
        } else {
            atomic(&target, bytes)?;
        }
        let time = now();
        let name = format!("h{time}-{}", id());
        atomic_json(
            &store.join(format!("{name}.json")),
            &json!({"id":name,"time":time,"reason":reason,
            "files":[{"path":path,"bytes":bytes.len(),"hash":hash}],"excluded":[]}),
        )
    }
    pub fn backup_now(&self) -> Result<()> {
        let mut p = self.history_settings()?;
        let backup = self.files().and_then(|files| {
            self.snapshot(
                "完整备份",
                &files.iter().map(String::as_str).collect::<Vec<_>>(),
                true,
            )
        });
        if let Err(ref e) = backup {
            p["failure"] = json!(e.to_string())
        } else {
            p["last"] = json!(now());
            p["failure"] = json!("")
        }
        atomic_json(&self.area("local-history")?.join("settings.json"), &p)?;
        backup.map(|_| ())
    }
    fn history_info(&self, days: Option<i64>) -> Result<V> {
        let mut p = self.history_settings()?;
        let days = days.unwrap_or(p["retention"].as_i64().unwrap_or(30));
        ensure!([0, 7, 30, 90, 180, 365].contains(&days), "无效保留天数");
        let mut list = Vec::new();
        let mut usage = 0;
        let mut expired = Vec::new();
        let mut old = std::collections::HashMap::new();
        let mut active = HashSet::new();
        for external in [false, true] {
            if external && p["directory"].as_str().unwrap_or("").is_empty() {
                continue;
            }
            let store = match self.history_dir(external) {
                Ok(s) => s,
                Err(e) if external => {
                    p["offline"] = json!(e.to_string());
                    continue;
                }
                Err(e) => return Err(e),
            };
            for e in fs::read_dir(&store)? {
                let e = e?;
                let path = e.path();
                let name = path.file_stem().and_then(|s| s.to_str()).unwrap_or("");
                if !valid_id(name)
                    || path.extension().is_none_or(|x| x != "json")
                    || name.starts_with('b') != external
                {
                    continue;
                }
                let item = strict_json(&path)?;
                ensure!(item["id"] == name, "无效历史记录");
                let aged = days > 0
                    && item["time"].as_i64().context("快照日期无效")? < now() - days * 86400000;
                if aged {
                    expired.push(name.to_string())
                }
                for f in item["files"].as_array().context("历史清单无效")? {
                    let key = (
                        external,
                        f["hash"].as_str().context("历史版本无效")?.to_string(),
                    );
                    let len = f["bytes"].as_u64().unwrap_or(0);
                    if !active.contains(&key) && !old.contains_key(&key) {
                        usage += len;
                    }
                    if aged {
                        old.insert(key, len);
                    } else {
                        active.insert(key);
                    }
                }
                list.push(item);
            }
        }
        let reclaim: u64 = old
            .iter()
            .filter(|(k, _)| !active.contains(k))
            .map(|(_, v)| *v)
            .sum();
        list.sort_by_key(|x| std::cmp::Reverse(x["time"].as_i64()));
        p["list"] = json!(list);
        p["expired"] = json!(expired);
        p["usage"] = json!(usage);
        p["retention"] = json!(days);
        p["reclaim"] = json!(reclaim);
        Ok(p)
    }
    pub fn backups(&self, a: &V) -> Result<V> {
        let mut output = json!({});
        let mut settings = self.history_settings()?;
        let config = self.area("local-history")?.join("settings.json");
        match a["kind"].as_str().unwrap_or("") {
            "list" => {}
            "backup" => self.backup_now()?,
            "preferences" => {
                ensure!(
                    a["days"].as_i64().is_some_and(|d| (1..=365).contains(&d))
                        && a["auto"].is_boolean(),
                    "无效自动备份设置"
                );
                settings["days"] = a["days"].clone();
                settings["auto"] = a["auto"].clone();
                atomic_json(&config, &settings)?;
            }
            "preview-retention" | "retention" => {
                let days = a["days"].as_i64().context("缺少天数")?;
                let info = self.history_info(Some(days))?;
                if a["kind"] == "retention" {
                    settings["retention"] = json!(days);
                    atomic_json(&config, &settings)?
                }
                return Ok(json!({"info":info}));
            }
            "clear" => {
                let state = self.history_info(None)?;
                let ids: HashSet<String> = serde_json::from_value(a["ids"].clone())?;
                ensure!(
                    state["offline"].is_null()
                        && ids == serde_json::from_value(state["expired"].clone())?,
                    "历史清单变化，请刷新"
                );
                let mut keep = HashSet::new();
                let mut remove = HashSet::new();
                for item in state["list"].as_array().unwrap() {
                    let id = item["id"].as_str().unwrap();
                    let folder = self.history_dir(id.starts_with('b'))?;
                    for f in item["files"].as_array().unwrap() {
                        let p = blob(&folder, f["hash"].as_str().unwrap())?;
                        if ids.contains(id) {
                            remove.insert(p);
                        } else {
                            keep.insert(p);
                        }
                    }
                    if ids.contains(id) {
                        fs::remove_file(folder.join(format!("{id}.json")))?
                    }
                }
                for p in remove.difference(&keep) {
                    if p.try_exists()? {
                        fs::remove_file(p)?
                    }
                }
            }
            op @ ("compare" | "copy" | "restore") => {
                let id = a["id"].as_str().context("缺少版本")?;
                ensure!(valid_id(id), "无效版本");
                let dir = self.history_dir(id.starts_with('b'))?;
                let record = strict_json(&dir.join(format!("{id}.json")))?;
                ensure!(record["id"] == id, "快照不匹配");
                let paths: Vec<String> = serde_json::from_value(a["paths"].clone())?;
                let mut plans = Vec::new();
                let mut compare = Vec::new();
                for name in paths {
                    let f = record["files"]
                        .as_array()
                        .context("无效清单")?
                        .iter()
                        .find(|f| f["path"] == name)
                        .context("文件未包含在此快照")?;
                    let hash = f["hash"].as_str().context("缺少版本")?;
                    let bytes = limited(&blob(&dir, hash)?, 512 * 1024 * 1024)?;
                    ensure!(revision(&bytes) == hash, "历史数据校验失败");
                    let p = self.resolve(&name)?;
                    let old = if p.try_exists()? {
                        Some(limited(&p, 512 * 1024 * 1024)?)
                    } else {
                        None
                    };
                    let rev = old.as_ref().map(|b| revision(b));
                    let snippet = |b: &[u8]| {
                        if b.len() <= NOTE_LIMIT {
                            std::str::from_utf8(b).ok().map(str::to_string)
                        } else {
                            None
                        }
                    };
                    compare.push(json!({"path":name,"revision":rev,"before":old.as_deref().and_then(snippet),"after":snippet(&bytes),"bytes":bytes.len(),"changed":rev.as_deref()!=Some(hash)}));
                    if op == "restore" {
                        ensure!(
                            a["check"].get(&name) == Some(&json!(rev)),
                            "目标已变化，请重新对比"
                        )
                    }
                    plans.push((name, rev, bytes));
                }
                if op == "compare" {
                    output["comparison"] = json!(compare)
                } else {
                    let mut restored = Vec::new();
                    for (file, rev, data) in plans {
                        self.protect(&file)?;
                        let target = if op == "copy" {
                            self.unique(&file, "恢复副本")?
                        } else {
                            file
                        };
                        let p = self.resolve(&target)?;
                        if op == "restore" && rev.is_some() {
                            self.snapshot("恢复前", &[&target], false)?;
                            ensure!(
                                Some(revision(&limited(&p, 512 * 1024 * 1024)?)) == rev,
                                "目标已变化"
                            );
                            atomic(&p, &data)?;
                        } else {
                            prepare(&p, &data)?.persist_noclobber(native_file(&p)?)?;
                        }
                        restored.push(target);
                    }
                    output["restored"] = json!(restored);
                }
            }
            _ => bail!("无效历史操作"),
        }
        output["info"] = self.history_info(None)?;
        Ok(output)
    }
}
