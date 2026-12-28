use super::*;

impl Vault {
    pub fn inboxes(&self) -> Result<Vec<&'static str>> {
        let mut paths = vec![];
        for p in INBOXES {
            if self.read(p)?.is_some_and(|n| is_inbox(p, &n.text)) {
                paths.push(p)
            }
        }
        Ok(paths)
    }
    pub fn inbox_path(&self, selection: Option<&str>) -> Result<String> {
        let paths = self.inboxes()?;
        Ok(match paths.as_slice() {
            [] => INBOX,
            [only] => only,
            _ => selection
                .filter(|v| paths.contains(v))
                .context("多个收件箱，请先选择目标")?,
        }
        .to_string())
    }
    pub(super) fn ensure_inbox(&self, file: &str) -> Result<Note> {
        ensure!(INBOXES.contains(&file), "收件箱无效");
        if let Some(n) = self.read(file)? {
            ensure!(is_inbox(file, &n.text), "收件箱已有普通笔记，未覆盖");
            return Ok(n);
        }
        ensure!(file == INBOX, "原收件箱已变化");
        self.mkdirs(parent(file))?;
        self.create(file, &format!("{MARKER}\n# 任务收件箱\n"))
    }
    pub fn append_tasks(&self, draft: &V, import: bool, selection: Option<&str>) -> Result<Update> {
        let inputs = if import {
            draft.as_array().context("任务清单格式无效")?.as_slice()
        } else {
            std::slice::from_ref(draft)
        };
        ensure!(inputs.len() <= 500, "单次最多导入 500 条");
        let mut lines = vec![];
        let mut invalid = vec![];
        for (i, d) in inputs.iter().enumerate() {
            let done = import && d["completed"] == true;
            let value = (|| -> Result<_> {
                if import {
                    ensure!(
                        (d.get("completed").is_none() || d["completed"].is_boolean())
                            && !d["text"]
                                .as_str()
                                .unwrap_or_default()
                                .contains(['\r', '\n']),
                        "状态或内容无效"
                    );
                    ensure!(
                        d["completedDate"].is_null()
                            || d["completedDate"].as_str().and_then(date).is_some(),
                        "完成日期无效"
                    )
                }
                let mut line = format_line(d, "- ", done, None)?;
                if let Some(s) = d["completedDate"]
                    .as_str()
                    .filter(|_| done && !line.contains('✅'))
                {
                    line += &format!(" ✅ {s}")
                }
                Ok(line)
            })();
            match value {
                Ok(line) => lines.push(line),
                Err(e) if !import => return Err(e),
                Err(_) => invalid.push((i + 1).to_string()),
            }
        }
        ensure!(
            invalid.is_empty(),
            "第 {} 条任务无效，整批未写入",
            invalid.join("、")
        );
        if !import && !draft["parentTask"].is_null() {
            let anchor = &draft["parentTask"];
            let file = anchor["path"].as_str().context("父任务来源无效")?;
            let Some(n) = self.read(file)? else {
                return Ok(change(file, None, false));
            };
            ensure!(is_inbox(file, &n.text), "只能为手动任务添加子任务");
            if anchor["revision"] != n.revision {
                return Ok(change(file, Some(n), false));
            }
            let tasks = extract(&n.text);
            let Some(t) = tasks.iter().find(|t| anchor["offset"] == t.offset) else {
                return Ok(change(file, Some(n), false));
            };
            ensure!(
                managed(t, &n.text)
                    && t.recurrence.is_none()
                    && t.parent.is_none()
                    && draft["repeat"].is_null()
                    && tasks.iter().all(|t| t.depth.unwrap_or_default() <= 1),
                "仅支持非重复独立任务下的一级子任务"
            );
            let last = tasks
                .iter()
                .rev()
                .find(|i| i.parent == Some(t.offset))
                .unwrap_or(t);
            let mut text = n.text.clone();
            text.insert_str(last.end, &format!("{}  {}", eol(&n.text), lines[0]));
            return Ok(change(
                file,
                Some(self.replace(file, &text, &n.revision)?),
                true,
            ));
        }
        let file = self.inbox_path(selection)?;
        if lines.is_empty() {
            return Ok(Update {
                file,
                note: None,
                response: json!({"ok":true,"added":0,"skipped":0}),
            });
        }
        let n = self.ensure_inbox(&file)?;
        let mut previous: HashSet<String> = EOL.split(&n.text).map(str::to_string).collect();
        if import {
            lines.retain(|s| {
                !s.starts_with("- [x] ") || !s.contains('✅') || previous.insert(s.clone())
            })
        }
        let mut text = n.text.clone();
        if !lines.is_empty() {
            let sep = eol(&n.text);
            if !text.ends_with(['\r', '\n']) {
                text += sep
            }
            if extract(&n.text).is_empty() {
                text += sep
            }
            text += &lines.join(sep);
            text += sep
        }
        let note = self.replace(&file, &text, &n.revision)?;
        let mut output = change(&file, Some(note), true);
        if import {
            output.response =
                json!({"ok":true,"added":lines.len(),"skipped":inputs.len()-lines.len()})
        }
        Ok(output)
    }
    pub fn modify_task(&self, op: &str, d: &V, when: NaiveDate) -> Result<Update> {
        let path = d["path"].as_str().context("缺少任务来源")?;
        ensure!(ext(path) == "md" && !template(path), "任务来源无效");
        let clear = op == "clear-inbox-completed";
        let stale = |n| {
            let mut u = change(path, n, false);
            if clear {
                u.response = json!({"ok":false,"removed":0})
            }
            u
        };
        let Some(n) = self.read(path)? else {
            return Ok(stale(None));
        };
        if d["revision"] != n.revision {
            return Ok(stale(Some(n)));
        }
        let inbox = is_inbox(path, &n.text);
        ensure!(
            inbox || matches!(op, "edit-task" | "set-task"),
            "收件箱来源不匹配"
        );
        let tasks = extract(&n.text);
        let mut text = n.text.clone();
        if clear {
            let eligible = |i: &Task| i.completed && managed(i, &n.text);
            let mut count = 0;
            for t in tasks.iter().rev() {
                if eligible(t)
                    && !tasks.iter().any(|c| {
                        c.parent == Some(t.offset)
                            && (!eligible(c) || tasks.iter().any(|u| u.parent == Some(c.offset)))
                    })
                {
                    remove(&mut text, t);
                    count += 1;
                }
            }
            return Ok(Update {
                file: path.into(),
                note: Some(self.replace(path, &text, &n.revision)?),
                response: json!({"ok":true,"removed":count}),
            });
        }
        let Some(t) = tasks.iter().find(|t| d["offset"] == t.offset) else {
            return Ok(stale(Some(n)));
        };
        if inbox && op != "set-task" {
            ensure!(managed(t, &n.text), "只支持独立任务行")
        }
        match op {
            "set-task" => status(
                &mut text,
                t,
                &tasks,
                d["completed"].as_bool().context("请指定状态")?,
                inbox,
                when,
            )?,
            "edit-task" | "edit-inbox-task" => {
                ensure!(inbox || t.editable, "笔记任务包含复杂格式，请打开原文编辑");
                ensure!(
                    !nested(&tasks, t) || d["repeat"].is_null() && t.recurrence.is_none(),
                    "重复规则仅支持独立任务"
                );
                let head = prefix(&n.text[t.start..t.end])?;
                let line = format_line(d, head, t.completed, Some(t))?;
                text.replace_range(t.start..t.end, &line);
            }
            "delete-inbox-task" => {
                for c in tasks.iter().rev().filter(|c| c.parent == Some(t.offset)) {
                    ensure!(
                        managed(c, &n.text) && !tasks.iter().any(|i| i.parent == Some(c.offset)),
                        "不能移除复杂嵌套任务"
                    );
                    remove(&mut text, c);
                }
                remove(&mut text, t)
            }
            "move-inbox-task" => {
                let Some(next) = reorder(&n.text, &tasks, t, d)? else {
                    return Ok(stale(Some(n)));
                };
                text = next
            }
            _ => bail!("无效任务操作"),
        }
        Ok(change(
            path,
            Some(self.replace(path, &text, &n.revision)?),
            true,
        ))
    }
}
