use super::*;
use dotmorn_index::{cache, Preferences};
impl Engine {
    pub fn indexing(&self, domain: &str, r: &Request) -> Result<V> {
        if domain == "work" && r.op == "orphanCaches" {
            let active = self
                .recent()?
                .into_iter()
                .map(|s| {
                    vault::revision(if cfg!(windows) { s.to_lowercase() } else { s }.as_bytes())
                })
                .collect();
            return Ok(json!(cache::orphans(&self.profile, &active)?));
        }
        let session = if domain == "library" && r.op == "jobs" {
            let current = self
                .workspace
                .current
                .read()
                .map_err(|_| anyhow!("工作区状态异常"))?
                .clone();
            let Some(s) = current else { return Ok(V::Null) };
            if r.value(0) != "" && r.value(0) != s.id.as_str() {
                return Ok(V::Null);
            }
            s
        } else {
            self.session()?
        };
        let jobs = &session.jobs;
        if domain == "work" && matches!(r.op.as_str(), "clearIndex" | "indexPrefs") {
            ensure!(r.string(0)? == jobs.id, "笔记库已变化")
        }
        match (domain, r.op.as_str()) {
            ("work", "indexPrefs") => {
                if !r.value(1).is_null() {
                    jobs.update(r.decode::<Preferences>(1)?)?
                }
                Ok(json!(jobs.prefs()))
            }
            ("work", "clearIndex") => {
                jobs.clear()?;
                Ok(V::Null)
            }
            ("work", "query") => jobs.query(&r.args, true),
            ("library", "cancel") => {
                jobs.cancel_query();
                Ok(V::Null)
            }
            ("library", "prioritize") => {
                jobs.prioritize(r.string(0)?);
                Ok(V::Null)
            }
            ("library", "jobs") => {
                if let Some(action) = r.value(2).as_str() {
                    jobs.action(action)?
                }
                Ok(jobs.snapshot(r.value(1).as_u64().unwrap_or_default(), r.value(3) == true))
            }
            ("knowledge", "state") => Ok(jobs.state()),
            ("knowledge", "search") => Ok(jobs.query(&r.args, false)?["items"].take()),
            _ => bail!("未知索引操作"),
        }
    }
}
