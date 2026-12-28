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
mod comparison;
mod execution;
mod planning;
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

#[cfg(test)]
mod tests {
    use super::risk;

    #[test]
    fn deletion_guard_covers_empty_absolute_and_proportional_limits() {
        assert!(risk(true, 0, 0));
        assert!(!risk(false, 0, 0));
        assert!(risk(false, 10, 500));
        assert!(risk(false, 1, 10));
        assert!(!risk(false, 1, 11));
    }
}
