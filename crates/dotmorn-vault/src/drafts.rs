use super::*;
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DraftKey {
    document_id: String,
    sequence: u64,
}
impl DraftKey {
    fn file(&self, v: &Vault) -> Result<PathBuf> {
        let uuid = Uuid::parse_str(&self.document_id)?;
        ensure!(
            uuid.to_string() == self.document_id && self.sequence > 0,
            "无效草稿标识"
        );
        Ok(v.area("drafts")?.join(format!("{}.json", self.document_id)))
    }
}
impl Vault {
    fn draft_info(&self, d: &V) -> Result<(String, V)> {
        let path = d["path"].as_str().context("草稿路径无效")?;
        let key: DraftKey = serde_json::from_value(d.clone())?;
        ensure!(
            d["vaultId"] == self.key
                && d["version"] == 1
                && d["content"].is_string()
                && key.file(self)?.is_file(),
            "草稿信息不完整"
        );
        let disk = self.read(path);
        let mut state = match &disk {
            Err(_) => "unreadable",
            Ok(None) => "missing",
            Ok(Some(n)) if d["content"] == n.text => "same",
            Ok(Some(n)) if d["baseRevision"] == n.revision => "ready",
            _ => "changed",
        };
        if !d["trash"].is_null() {
            state = "trash"
        }
        if let Some(target) = d["receipt"]["target"].as_str() {
            state =
                if self.read(target).ok().flatten().is_some_and(|n| {
                    n.revision == revision(d["content"].as_str().unwrap().as_bytes())
                }) {
                    "cleanup"
                } else {
                    "review"
                };
        }
        let unreadable = disk.is_err();
        Ok((
            state.into(),
            json!({"draft":d,"unreadable":unreadable,"disk":disk.ok().flatten()}),
        ))
    }
    pub fn draft_list(&self) -> Result<V> {
        let mut items = Vec::new();
        let mut damaged = 0;
        let mut size = 0;
        let mut latest = 0;
        for e in fs::read_dir(self.area("drafts")?)? {
            let p = e?.path();
            if p.extension().is_none_or(|x| x != "json") {
                continue;
            }
            let result = (|| -> Result<V> {
                let d = strict_json(&p)?;
                let key: DraftKey = serde_json::from_value(d.clone())?;
                ensure!(key.file(self)? == p, "草稿名称变化");
                let (state, _) = self.draft_info(&d)?;
                let bytes = d["content"].as_str().unwrap().len();
                size += bytes;
                latest = latest.max(d["updatedAt"].as_i64().unwrap_or(0));
                Ok(
                    json!({"path":d["path"],"windowId":d["windowId"],"documentId":d["documentId"],"sequence":d["sequence"],"updatedAt":d["updatedAt"],"bytes":bytes,"state":state,"target":d["receipt"]["target"]}),
                )
            })();
            match result {
                Ok(item) => items.push(item),
                Err(_) => damaged += 1,
            }
        }
        items.sort_by_key(|a| std::cmp::Reverse(a["updatedAt"].as_i64()));
        Ok(
            json!({"items":items,"damaged":damaged,"notice":"","usage":{"bytes":size,"latest":latest,"count":items.len()}}),
        )
    }
    pub fn drafts(&self, op: &str, a: &V, action: &str) -> Result<V> {
        if op == "list" {
            return self.draft_list();
        }
        if op == "info" {
            let p = self.resolve(a.as_str().context("需要文档路径")?)?;
            let modified = p
                .metadata()
                .and_then(|m| m.modified())
                .map(millis)
                .unwrap_or_default();
            let h = self.history_settings()?;
            return Ok(
                json!({"modified":modified,"backup":h["last"],"backupError":h["failure"],"git":""}),
            );
        }
        let key: DraftKey = serde_json::from_value(a.clone())?;
        let p = key.file(self)?;
        let mut current = if p.try_exists()? {
            strict_json(&p)?
        } else {
            V::Null
        };
        if current.is_object() {
            ensure!(
                current["documentId"] == key.document_id && current["vaultId"] == self.key,
                "草稿来源错误"
            );
        }
        let seq = current["sequence"].as_u64().unwrap_or_default();
        let special = !current["receipt"].is_null() || !current["trash"].is_null();
        match op {
            "write" => {
                ensure!(!special, "请先处理上次恢复");
                if seq >= key.sequence {
                    return Ok(V::Null);
                }
                let path = a["path"].as_str().context("无效草稿路径")?;
                self.resolve(path)?;
                ensure!(
                    matches!(ext(path).as_str(), "md" | "canvas")
                        && a["content"].as_str().context("无效草稿内容")?.len() <= NOTE_LIMIT * 2,
                    "草稿过大或类型错误"
                );
                let mut d = a.clone();
                d["vaultId"] = json!(self.key);
                d["version"] = json!(1);
                d["updatedAt"] = json!(now());
                ensure!(
                    d["receipt"].is_null() && d["trash"].is_null(),
                    "无效草稿参数"
                );
                atomic_json(&p, &d)?;
            }
            "clear" => {
                if p.exists() && seq <= key.sequence && !special {
                    fs::remove_file(p)?
                }
            }
            "preview" | "resolve" => {
                ensure!(seq == key.sequence, "草稿已变化");
                let (state, preview) = self.draft_info(&current)?;
                if op == "preview" {
                    return Ok(preview);
                }
                let file = current["path"].as_str().context("路径无效")?.to_owned();
                let mut target = current["receipt"]["target"]
                    .as_str()
                    .unwrap_or(&file)
                    .to_owned();
                match action {
                    "reset" => {
                        ensure!(state == "review", "不支持重置");
                        current.as_object_mut().unwrap().remove("receipt");
                        atomic_json(&p, &current)?;
                        return Ok(json!({"target":target,"status":"done"}));
                    }
                    "cleanup" => ensure!(state == "cleanup", "尚未确认恢复结果"),
                    "discard" => {}
                    "restore" | "copy" => {
                        ensure!(state != "review" && state != "cleanup", "上次恢复未完成");
                        if action == "copy" {
                            target = self.unique(&file, "恢复副本")?
                        } else {
                            ensure!(state == "ready", "原文已变化，请恢复为副本")
                        }
                        self.protect(&target)?;
                        let text = current["content"].as_str().unwrap().to_owned();
                        current["receipt"] = json!({"target":target,"revision":revision(text.as_bytes()),"action":action,"phase":"writing"});
                        atomic_json(&p, &current)?;
                        if action == "copy" {
                            self.create(&target, &text)?;
                        } else {
                            self.replace(
                                &file,
                                &text,
                                current["baseRevision"].as_str().context("无效修订")?,
                            )?;
                        }
                        current["receipt"]["phase"] = json!("written");
                        atomic_json(&p, &current)?;
                    }
                    _ => bail!("未知草稿操作"),
                }
                if fs::remove_file(&p).is_err() {
                    return Ok(json!({"target":target,"status":"cleanup","reason":"草稿未清理"}));
                }
                return Ok(json!({"target":target,"status":"done"}));
            }
            _ => bail!("未知草稿请求"),
        }
        Ok(V::Null)
    }
    pub fn relocate_drafts(
        &self,
        from: &str,
        to: &str,
        trash: Option<&str>,
        restoring: bool,
    ) -> Result<()> {
        for item in self.draft_list()?["items"].as_array().unwrap() {
            let path = item["path"].as_str().unwrap();
            if !under(path, from) {
                continue;
            }
            let key: DraftKey = serde_json::from_value(item.clone())?;
            let f = key.file(self)?;
            let mut v = strict_json(&f)?;
            if restoring && v["trash"]["id"].as_str() != trash
                || !restoring && !v["trash"].is_null()
            {
                continue;
            }
            v["path"] = json!(format!("{}{}", to, &path[from.len()..]));
            if restoring {
                v.as_object_mut().unwrap().remove("trash");
            } else if let Some(id) = trash {
                v["trash"] = json!({"id":id,"from":from})
            }
            atomic_json(&f, &v)?;
        }
        Ok(())
    }
}
