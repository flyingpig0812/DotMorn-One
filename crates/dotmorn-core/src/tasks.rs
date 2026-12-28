use super::*;
use crate::workspace::{lock, Session};

/// A cursor retains Arc references to one immutable catalog snapshot. The next
/// page cannot mix the first revision of a note with tasks from a later save.
pub(crate) struct Cursor {
    token: String,
    docs: Vec<Arc<dotmorn_index::Doc>>,
    doc: usize,
    task: usize,
    total: usize,
}
fn row(d: &dotmorn_index::Doc, data: &V) -> V {
    let mut item = data.clone();
    item["path"] = json!(d.path);
    item["title"] = json!(d.title);
    item["inbox"] = json!(d.facts.inbox);
    item["revision"] = json!(d.facts.revision);
    item
}
impl Session {
    fn tasks_page(&self, token: Option<&str>) -> Result<V> {
        let mut list = lock(&self.task_cursors)?;
        let mut c = if let Some(t) = token {
            let i = list
                .iter()
                .position(|page| page.token == t)
                .context("任务列表已刷新，请重新加载")?;
            list.remove(i).unwrap()
        } else {
            let docs = self
                .jobs
                .catalog
                .all()
                .into_iter()
                .filter(|d| !d.facts.tasks.is_empty())
                .collect::<Vec<_>>();
            let total = docs.iter().map(|d| d.facts.tasks.len()).sum();
            Cursor {
                token: String::new(),
                docs,
                doc: 0,
                task: 0,
                total,
            }
        };
        let mut batch = Vec::new();
        let mut bytes = 0;
        while let Some(doc) = c.docs.get(c.doc) {
            let item = row(doc, &doc.facts.tasks[c.task]);
            bytes += serde_json::to_vec(&item)?.len();
            if !batch.is_empty() && bytes > 384 * 1024 {
                break;
            }
            batch.push(item);
            c.task += 1;
            if c.task == doc.facts.tasks.len() {
                c.doc += 1;
                c.task = 0
            }
            if batch.len() >= 512 {
                break;
            }
        }
        let total = c.total;
        let next = if c.doc < c.docs.len() {
            c.token = vault::id();
            let id = c.token.clone();
            while list.len() >= 3 {
                list.pop_front();
            }
            list.push_back(c);
            Some(id)
        } else {
            None
        };
        self.check()?;
        Ok(json!({"items":batch,"next":next,"total":total}))
    }
}

impl Session {
    /// A partially scanned library must not consume today's reminder.
    pub fn deadlines(&self, date: &str) -> Option<[usize; 2]> {
        let p = self.jobs.progress();
        if !matches!(p.state.as_str(), "已完成" | "部分完成") && p.phase != "自动备份" {
            return None;
        }
        let mut counts = [0, 0];
        for d in self.jobs.catalog.all() {
            for t in &d.facts.tasks {
                if t["completed"] == true {
                    continue;
                }
                if let Some(due) = t["dueDate"].as_str().filter(|s| !s.is_empty()) {
                    if due == date {
                        counts[0] += 1
                    } else if due < date {
                        counts[1] += 1
                    }
                }
            }
        }
        Some(counts)
    }
    pub fn task_list(&self) -> Vec<V> {
        let mut tasks = vec![];
        for d in self.jobs.catalog.all() {
            for data in &d.facts.tasks {
                tasks.push(row(&d, data));
            }
        }
        tasks
    }
    pub fn accept(&self, file: &str, note: &vault::Note) {
        self.jobs.record(file, note);
        (self.jobs.notify)("sync:saved", vec![json!(self.vault.root)]);
    }
    pub fn record_files(&self, files: &V) -> Result<()> {
        for path in files.as_array().into_iter().flatten().filter_map(V::as_str) {
            if let Some(n) = self.vault.read(path)? {
                self.accept(path, &n)
            }
        }
        Ok(())
    }
}
impl Engine {
    pub fn task_request(&self, r: &Request) -> Result<V> {
        let s = self.session()?;
        let a = r.value(0);
        let b = r.value(1);
        let op = r.op.as_str();
        let root = if a.is_object() {
            a["root"].as_str().context("缺少笔记库")?
        } else {
            r.string(0)?
        };
        s.authorize(root)?;
        if op == "tasks-page" {
            return s.tasks_page(b.as_str());
        }
        if op == "tasks" {
            return Ok(json!(s.task_list()));
        }
        let _guard = s.writing()?;
        let v = &s.vault;
        if op == "batchTasks" {
            let res = v.batch_tasks(b, r.value(2), r.value(3).as_str())?;
            s.record_files(&res["done"])?;
            return Ok(res);
        }
        let today = chrono::Local::now().date_naive();
        let out = match op {
            "create-inbox-task" | "import-inbox-tasks" => {
                let preferred = lock(&s.preferred_inbox)?.clone();
                v.append_tasks(b, op == "import-inbox-tasks", preferred.as_deref())?
            }
            "clear-inbox-completed" => {
                v.modify_task(op, &json!({"path":r.string(2)?,"revision":b}), today)?
            }
            _ => v.modify_task(op, a, today)?,
        };
        if let Some(n) = out.note {
            s.accept(&out.file, &n);
        }
        if matches!(op, "create-inbox-task" | "import-inbox-tasks") {
            s.jobs.changed(vec![], true)
        }
        Ok(out.response)
    }
    pub fn inbox_selection(&self) -> Result<Vec<String>> {
        let session = self.session()?;
        let all = session
            .vault
            .inboxes()?
            .into_iter()
            .map(String::from)
            .collect::<Vec<_>>();
        if all.len() <= 1
            || lock(&session.preferred_inbox)?
                .as_ref()
                .is_some_and(|p| all.contains(p))
        {
            return Ok(vec![]);
        }
        Ok(all)
    }
    pub fn choose_inbox(&self, root: &str, selected: &str) -> Result<()> {
        let session = self.session()?;
        session.authorize(root)?;
        ensure!(session.vault.inboxes()?.contains(&selected), "目标已变化");
        *lock(&session.preferred_inbox)? = Some(selected.into());
        Ok(())
    }
}
