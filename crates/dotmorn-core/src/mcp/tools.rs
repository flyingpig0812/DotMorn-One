use super::*;
pub(super) struct Service<'a> {
    pub v: &'a Vault,
    pub p: &'a Policy,
    pub prefs: &'a Preferences,
    pub stats: &'a Statistics,
}
fn inbox(f: &str) -> bool {
    vault::INBOXES.iter().any(|p| fold(p) == fold(f))
}
fn page(list: Vec<V>, a: &V) -> V {
    json!({"total":list.len(),"items":list.into_iter().skip(a["start"].as_u64().unwrap_or(0) as usize)
        .take(a["limit"].as_u64().unwrap_or(50) as usize).collect::<Vec<_>>()})
}
fn saved(update: tasks::Update) -> Result<V> {
    ensure!(update.response == true, "冲突：已变化");
    Ok(json!({"ok":true,"revision":update.note.context("冲突：已变化")?.revision}))
}

impl Service<'_> {
    fn scope(&self, f: &str, folder: bool) -> Result<()> {
        ensure!(
            self.p.allowed(f) && !self.prefs.ignored(if folder { f } else { parent(f) }),
            "拒绝：目录未授权"
        );
        Ok(())
    }
    fn entries(&self) -> Result<(Vec<String>, Vec<String>)> {
        let mut queue = vec![String::new()];
        let mut docs = vec![];
        let mut folders = vec![];
        while let Some(folder) = queue.pop() {
            for item in self
                .v
                .scan_level(&folder, |_| Ok(()), |name| self.prefs.ignored(name))?
            {
                let f = item.path;
                if item.children.is_some() {
                    if self.p.allowed(&f) {
                        folders.push(f.clone());
                        queue.push(f)
                    } else if self
                        .p
                        .allow
                        .iter()
                        .any(|a| vault::under(&fold(a), &fold(&f)))
                        && !self
                            .p
                            .deny
                            .iter()
                            .any(|d| vault::under(&fold(&f), &fold(d)))
                    {
                        queue.push(f)
                    }
                } else if ext(&f) == "md" && self.p.allowed(&f) {
                    docs.push(f)
                }
            }
        }
        docs.sort();
        folders.sort();
        Ok((docs, folders))
    }
    fn accessible(&self, f: &str) -> Result<()> {
        self.scope(f, false)?;
        let path = self.v.resolve(f)?;
        if path.try_exists()? {
            regular(&path)?
        }
        Ok(())
    }
    fn read(&self, f: &str) -> Result<Note> {
        self.accessible(f)?;
        self.v.required(f)
    }
    fn prepare(&self, paths: &[&str]) -> Result<()> {
        for file in paths {
            self.scope(file, false)?;
        }
        let live = read_or(&dir(&self.v.profile)?.join("editing.json"), V::Null)?;
        let blocked = |path: &str| paths.iter().any(|f| fold(f) == fold(path));
        if live["root"] == self.p.root
            && live["paths"]
                .as_array()
                .context("冲突：编辑状态异常")?
                .iter()
                .any(|v| v.as_str().is_some_and(blocked))
        {
            ensure!(
                !live["pid"]
                    .as_u64()
                    .and_then(|id| u32::try_from(id).ok())
                    .is_none_or(active),
                "冲突：存在正在编辑的内容"
            );
        }
        let drafts = self.v.draft_list()?;
        ensure!(
            drafts["damaged"] == 0 && drafts["notice"] == "",
            "冲突：存在异常草稿"
        );
        for d in drafts["items"].as_array().unwrap() {
            ensure!(
                !d["path"].as_str().is_some_and(blocked)
                    || matches!(d["state"].as_str(), Some("trash" | "cleanup" | "same")),
                "冲突：存在草稿"
            )
        }
        Ok(())
    }
    pub fn run(&self, name: &str, a: &V) -> Result<V> {
        let v = self.v;
        let profile = &v.profile;
        let root = v.root_str();
        let strarg = |k: &str| a[k].as_str().unwrap_or_default();
        let allow = |r: &str| -> Result<()> {
            ensure!(self.p.has(r), "拒绝：缺少必要权限");
            Ok(())
        };
        let today = vault::today();
        let date = a["date"].as_str().unwrap_or(&today);
        let daily = format!("Daily/{date}.md");
        let f = if name.starts_with("daily_") {
            daily.as_str()
        } else {
            strarg("path")
        };
        if !f.is_empty() {
            self.scope(f, name == "folders_create")?;
            if name == "folders_create" {
                fs::create_dir(v.resolve(f)?)?;
                return Ok(json!({"path":f}));
            }
            ensure!(
                ext(f) == "md" && (name.starts_with("tasks_") || !inbox(f)),
                "拒绝：仅允许普通 Markdown 笔记，收件箱请使用任务工具"
            );
            if name == "daily_append" && !v.resolve("Daily")?.try_exists()? {
                allow("create")?;
                self.prepare(&[f])?;
                v.mkdirs("Daily")?;
            }
            self.accessible(f)?;
            if name == "notes_create" || name == "daily_append" && v.read(f)?.is_none() {
                allow("create")?;
                self.prepare(&[f])?;
                let content = if name == "daily_append" {
                    format!("# {date}\n\n{}\n", strarg("text"))
                } else {
                    strarg("text").into()
                };
                return Ok(json!({"path":f,"revision":v.create(f,&content)?.revision}));
            }
            let note = self.read(f)?;
            ensure!(
                a.get("revision").is_none() || a["revision"] == note.revision,
                "冲突：版本已变化"
            );
            match name {
                "notes_read" | "daily_get" => {
                    return Ok(json!({"path":f,"text":note.text,"revision":note.revision}))
                }
                "notes_properties" => {
                    let mut out = vault::properties::extract(&note.text);
                    if out.get("properties").is_none() {
                        out["properties"] = json!({})
                    }
                    out["path"] = json!(f);
                    out["title"] = json!(stem(f));
                    return Ok(out);
                }
                "notes_links" => return Ok(page(vault::markdown::references(&note.text).1, a)),
                "notes_backlinks" => {
                    let mut items = vec![];
                    for path in self.entries()?.0.iter().filter(|p| !inbox(p)) {
                        let n = self.read(path)?;
                        for link in vault::markdown::references(&n.text).1 {
                            let target = link["target"]
                                .as_str()
                                .unwrap_or("")
                                .split('#')
                                .next()
                                .unwrap()
                                .trim();
                            let by_path = target.contains('/');
                            let target = fold(target.trim_start_matches("./"));
                            let short = target.strip_suffix(".md").unwrap_or(&target);
                            if short == fold(if by_path { &f[..f.len() - 3] } else { stem(f) }) {
                                items.push(json!({"path":path,"line":link["line"]}))
                            }
                        }
                    }
                    return Ok(page(items, a));
                }
                _ => {}
            }
            if name.starts_with("tasks_") {
                let records = tasks::extract(&note.text);
                let t = records
                    .iter()
                    .find(|t| a["offset"] == t.offset)
                    .context("冲突：任务已变化")?;
                let managed = vault::is_inbox(f, &note.text);
                if name == "tasks_get" {
                    let mut item = json!(t);
                    item["path"] = json!(f);
                    item["revision"] = json!(note.revision);
                    item["inbox"] = managed.into();
                    return Ok(item);
                }
                self.prepare(&[f])?;
                let mut edit = a.clone();
                let op = match name {
                    "tasks_delete" => {
                        ensure!(
                            managed && !records.iter().any(|r| r.parent == Some(t.offset)),
                            "拒绝：仅支持无子任务的独立任务"
                        );
                        "delete-inbox-task"
                    }
                    "tasks_update" => {
                        let src = json!(t);
                        for k in ["text", "project", "priority", "dueDate"] {
                            if a.get(k).is_none() {
                                edit[k] = src[k].clone()
                            }
                        }
                        if let Some(repeat) = &t.recurrence {
                            edit["repeat"] = json!(repeat.frequency)
                        }
                        "edit-task"
                    }
                    "tasks_complete" | "tasks_reopen" => {
                        edit["completed"] = json!(name == "tasks_complete");
                        "set-task"
                    }
                    _ => bail!("拒绝：不支持的操作"),
                };
                return saved(v.modify_task(op, &edit, chrono::Local::now().date_naive())?);
            }
            self.prepare(&[f])?;
            match name {
                "notes_trash" => {
                    ensure!(v.required(f)?.revision == note.revision, "冲突：已变化");
                    v.trash(f)?;
                    return Ok(json!({"trashed":f}));
                }
                "notes_move" | "notes_rename" => {
                    let target = a["name"].as_str().unwrap_or(filename(f));
                    let folder = a["folder"].as_str().unwrap_or(parent(f));
                    ensure!(
                        target.trim() == target && folder.encode_utf16().count() <= 1024,
                        "拒绝：目标无效"
                    );
                    vault::segment(target)?;
                    let path = vault::child(folder, target)?;
                    let to = if ext(target) == "md" {
                        path
                    } else {
                        format!("{path}.md")
                    };
                    self.scope(&to, false)?;
                    ensure!(!inbox(&to), "拒绝：目标为收件箱");
                    let plan = v.preview_move(vault::files::Move {
                        from: f.into(),
                        folder: folder.into(),
                        name: target.into(),
                    })?;
                    ensure!(plan.preview["to"] == to, "拒绝：目标已变化");
                    let mut touched = vec![f, to.as_str()];
                    if !plan.edits.is_empty() {
                        allow("edit")?;
                        for (path, _, _) in &plan.edits {
                            self.accessible(path)?;
                            ensure!(!inbox(path), "拒绝：涉及收件箱");
                            touched.push(path);
                        }
                    }
                    self.prepare(&touched)?;
                    ensure!(v.required(f)?.revision == note.revision, "冲突：版本已变化");
                    let token = plan.preview["token"].as_str().unwrap().to_owned();
                    v.apply_move(plan, &token)?;
                    self.stats.moved(f, &to);
                    return Ok(json!({"path":to}));
                }
                "notes_append" | "notes_update" | "daily_append" => {
                    let content = if name == "notes_update" {
                        strarg("text").into()
                    } else {
                        format!(
                            "{}{}{}\n",
                            note.text,
                            if note.text.ends_with('\n') { "" } else { "\n" },
                            strarg("text")
                        )
                    };
                    return Ok(
                        json!({"ok":true,"revision":v.replace(f,&content,&note.revision)?.revision}),
                    );
                }
                _ => bail!("拒绝：不支持的笔记操作"),
            }
        }
        match name {
            "tasks_create" => {
                let target = v.inbox_path(None)?;
                self.prepare(&[&target])?;
                if v.read(&target)?.is_some() {
                    self.accessible(&target)?;
                }
                let mut res = saved(v.append_tasks(a, false, Some(&target))?)?;
                res["path"] = json!(target);
                return Ok(res);
            }
            "projects_create" => {
                let mut list = projects(profile, root)?;
                let project = strarg("name").to_owned();
                if !list.contains(&project) {
                    list.push(project.clone());
                    atomic_json(&project_file(profile, root)?, &json!(list))?;
                }
                return Ok(json!({"project":project}));
            }
            _ => {}
        }
        let (mut paths, folders) = self.entries()?;
        if name == "folders_list" {
            return Ok(page(folders.into_iter().map(V::from).collect(), a));
        }
        let task_mode = name.starts_with("tasks_") || name == "projects_list";
        paths.retain(|f| {
            if task_mode {
                !vault::template(f)
            } else {
                !inbox(f)
            }
        });
        if name == "vault_info" {
            return Ok(
                json!({"name":v.root.file_name().unwrap_or_default().to_string_lossy(),"notes":paths.len()}),
            );
        }
        if name == "notes_list" {
            let folder = strarg("folder");
            return Ok(page(
                paths
                    .into_iter()
                    .filter(|p| folder.is_empty() || vault::under(p, folder))
                    .map(V::from)
                    .collect(),
                a,
            ));
        }
        let mut counts = BTreeMap::new();
        let mut records = vec![];
        let mut total = 0usize;
        let mut completed = 0usize;
        let mut overdue = 0usize;
        let (start, limit) = (
            a["start"].as_u64().unwrap_or(0) as usize,
            a["limit"].as_u64().unwrap_or(50) as usize,
        );
        let query = fold(strarg("query"));
        for f in paths {
            let Ok(n) = self.read(&f) else { continue };
            if name == "notes_search" {
                let text = fold(&n.text);
                let at = text.find(&query);
                if at.is_none() && !fold(&f).contains(&query) {
                    continue;
                }
                if total >= start && records.len() < limit {
                    let offset = text[..at.unwrap_or(0)].chars().count();
                    records.push(json!({"path":f,"snippet":n.text.chars().skip(offset.saturating_sub(45)).take(170).collect::<String>()}))
                }
                total += 1;
                continue;
            }
            if name == "tags_list" {
                for tag in vault::markdown::references(&n.text).0 {
                    *counts.entry(tag).or_insert(0usize) += 1
                }
                continue;
            }
            let managed = vault::is_inbox(&f, &n.text);
            for task in tasks::extract(&n.text) {
                if !query.is_empty() && !fold(&task.text).contains(&query) {
                    continue;
                }
                if a["source"]
                    .as_str()
                    .is_some_and(|s| s != if managed { "inbox" } else { "note" })
                    || a["completed"]
                        .as_bool()
                        .is_some_and(|v| v != task.completed)
                    || a["project"]
                        .as_str()
                        .is_some_and(|s| Some(s) != task.project.as_deref())
                    || a["priority"]
                        .as_str()
                        .is_some_and(|s| Some(s) != task.priority.as_deref())
                {
                    continue;
                }
                if a["from"]
                    .as_str()
                    .is_some_and(|s| task.due_date.as_deref().is_none_or(|d| d < s))
                    || a["to"]
                        .as_str()
                        .is_some_and(|s| task.due_date.as_deref().is_none_or(|d| d > s))
                {
                    continue;
                }
                if name == "tasks_today"
                    && (task.completed || task.due_date.as_ref().is_none_or(|d| d > &today))
                {
                    continue;
                }
                if let Some(project) = &task.project {
                    *counts.entry(project.clone()).or_insert(0usize) += 1
                }
                if task.completed {
                    completed += 1
                } else if task.due_date.as_ref().is_some_and(|d| d < &today) {
                    overdue += 1
                }
                if total >= start && records.len() < limit {
                    let mut item = json!(task);
                    item["path"] = json!(f);
                    item["revision"] = json!(n.revision);
                    item["title"] = json!(stem(&f));
                    item["inbox"] = managed.into();
                    records.push(item)
                }
                total += 1;
            }
        }
        if name == "projects_list" {
            for project in projects(profile, root)? {
                counts.entry(project).or_insert(0);
            }
        }
        if matches!(name, "projects_list" | "tags_list") {
            return Ok(page(
                counts
                    .into_iter()
                    .map(|(n, c)| json!({"name":n,"count":c}))
                    .collect(),
                a,
            ));
        }
        if name == "tasks_summary" {
            return Ok(
                json!({"total":total,"completed":completed,"open":total-completed,"overdue":overdue}),
            );
        }
        Ok(json!({"total":total,"items":records}))
    }
}
