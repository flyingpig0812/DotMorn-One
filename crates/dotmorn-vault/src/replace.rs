//! Preview and apply use the same literal Markdown transformation. Undo only restores
//! files that still match the original receipt and aren't currently being edited.
use super::*;
use std::collections::{HashMap, HashSet};
impl Vault {
    pub fn replace_set(
        &self,
        a: &V,
        mut blocked: HashSet<String>,
        check: impl Fn() -> Result<()>,
    ) -> Result<V> {
        let d = self.draft_list()?;
        ensure!(d["damaged"] == 0 && d["notice"] == "", "请先核对异常草稿");
        for item in d["items"].as_array().unwrap() {
            if let Some(p) = item["path"].as_str() {
                blocked.insert(p.into());
            }
        }
        let kind = a["kind"].as_str().context("缺少操作")?;
        let receipt = self.profile.join(format!(
            "replace-{}.json",
            revision(self.root_str().as_bytes())
        ));
        let mut result = json!({"rows":[],"skipped":[],"done":[]});
        let mut skipped = vec![];
        let mut done = vec![];
        if matches!(kind, "last" | "undo") {
            if !receipt.try_exists()? {
                return Ok(result);
            }
            let record = strict_json(&receipt)?;
            let mut matches = json!({});
            for row in record["files"].as_array().context("无效的替换记录")? {
                let file = row["path"].as_str().context("替换记录缺少路径")?;
                let current = self.read(file)?;
                if current
                    .as_ref()
                    .is_some_and(|n| row["before"] == n.revision)
                {
                    continue;
                }
                if blocked.contains(file)
                    || current.as_ref().is_none_or(|n| row["after"] != n.revision)
                {
                    skipped.push(file.to_owned())
                } else {
                    matches[file] = row["after"].clone();
                    done.push(file.to_owned())
                }
            }
            result["history"] = record["id"].clone();
            if kind == "undo" && !done.is_empty() {
                ensure!(skipped.is_empty(), "存在后续修改，请从本地历史逐项比较");
                check()?;
                self.backups(
                    &json!({"kind":"restore","paths":done,"id":record["id"],"check":matches}),
                )?;
                done.clear()
            }
        } else {
            ensure!(matches!(kind, "apply" | "preview"), "替换操作无效");
            let q = a["query"].as_str().context("缺少搜索词")?;
            let value = a["value"].as_str().context("缺少替换文本")?;
            ensure!(
                !q.trim().is_empty()
                    && q.encode_utf16().count() <= 256
                    && value.encode_utf16().count() <= 1024
                    && !q.contains(['\n', '\r'])
                    && !value.contains(['\n', '\r']),
                "请输入单行文字"
            );
            let apply = kind == "apply";
            let selected: HashMap<_, _> = a["selected"]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(|s| Some((s["path"].as_str()?, s["revision"].as_str()?)))
                .collect();
            ensure!(
                !apply || (1..=100).contains(&selected.len()),
                "请选择 1 至 100 个文件"
            );
            let mut updates = vec![];
            let mut rows = vec![];
            let mut bytes = 0;
            for file in self.files()? {
                check()?;
                if ext(&file) != "md" || apply && !selected.contains_key(file.as_str()) {
                    continue;
                }
                if template(&file) || blocked.contains(&file) {
                    skipped.push(file);
                    continue;
                }
                let Ok(note) = self.required(&file) else {
                    skipped.push(file);
                    continue;
                };
                if is_inbox(&file, &note.text) {
                    skipped.push(file);
                    continue;
                }
                ensure!(
                    !apply || selected[file.as_str()] == note.revision,
                    "预览后文件已变化，请重新检查"
                );
                if !note.text.contains(q) {
                    continue;
                }
                let (text, preview) = markdown::replace_body(&note.text, q, value)?;
                if preview.is_empty() {
                    continue;
                }
                if text.len() > NOTE_LIMIT
                    || self.resolve(&file)?.metadata()?.permissions().readonly()
                {
                    skipped.push(file);
                    continue;
                }
                bytes += text.len() + preview.iter().map(String::len).sum::<usize>();
                ensure!(bytes <= 64 * 1024 * 1024, "预览过大，请缩小范围");
                rows.push(json!({"path":file,"count":preview.len(),"revision":note.revision,"preview":preview}));
                if apply {
                    updates.push((file, note.revision, text))
                }
            }
            result["rows"] = V::Array(rows);
            if apply {
                ensure!(
                    selected.len() == updates.len(),
                    "选择中存在不可处理的文件，未开始写入"
                );
                let snapshot = self.snapshot(
                    "全库替换前",
                    &updates.iter().map(|x| x.0.as_str()).collect::<Vec<_>>(),
                    false,
                )?;
                let mut files = vec![];
                for (i, (file, rev, text)) in updates.iter().enumerate() {
                    ensure!(snapshot["files"][i]["hash"] == *rev, "快照校验失败");
                    files.push(json!({"path":file,"before":rev,"after":revision(text.as_bytes())}))
                }
                result["history"] = snapshot["id"].clone();
                atomic_json(&receipt, &json!({"files":files,"id":snapshot["id"]}))?;
                for (file, rev, text) in updates {
                    if let Err(e) = check().and_then(|_| self.replace(&file, &text, &rev)) {
                        result["reason"] = json!(format!("{file} · {e}"));
                        break;
                    }
                    done.push(file)
                }
            }
        }
        result["skipped"] = json!(skipped);
        result["done"] = json!(done);
        Ok(result)
    }
}
