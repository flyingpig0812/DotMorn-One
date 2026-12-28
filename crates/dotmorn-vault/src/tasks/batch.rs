use super::*;

fn set_field(line: &str, t: &Task, field: &str, value: &str, inbox: bool) -> Result<String> {
    ensure!(
        t.editable && (inbox || t.recurrence.is_none()),
        "该任务包含复杂格式"
    );
    let mut draft = json!(t);
    draft[field] = if value.is_empty() {
        V::Null
    } else {
        json!(value)
    };
    let rendered = format_line(&draft, prefix(line)?, t.completed, Some(t))?;
    if inbox {
        return Ok(rendered);
    }
    let (pattern, present) = match field {
        "dueDate" => (&*DUE, t.due_date.is_some()),
        "priority" => (&*PRIORITY, t.priority.is_some()),
        "project" => (&*PROJECT, t.project.is_some()),
        _ => bail!("未知的任务字段"),
    };
    let existing = markers(pattern, line)
        .map(|v| v.get(0).unwrap().range())
        .collect::<Vec<_>>();
    ensure!(
        existing.len() == usize::from(present),
        "原文标记不唯一或无效"
    );
    let new = if value.is_empty() {
        ""
    } else {
        markers(pattern, &rendered)
            .last()
            .and_then(|c| c.get(0))
            .context("无法定位新标记")?
            .as_str()
    };
    let mut s = line.to_string();
    if let Some(bounds) = existing.first() {
        s.replace_range(bounds.clone(), new)
    } else if !new.is_empty() {
        s.insert_str(line.trim_end().len(), &format!(" {new}"))
    }
    Ok(s)
}
impl Vault {
    pub fn batch_tasks(&self, anchors: &V, op: &V, token: Option<&str>) -> Result<V> {
        let mut groups = BTreeMap::<&str, Vec<&V>>::new();
        let items = anchors.as_array().context("需要任务列表")?;
        ensure!(
            !items.is_empty() && items.len() <= 50000,
            "任务列表为空或过大"
        );
        let field = op["field"].as_str().context("缺少任务字段")?;
        let value = op["value"].as_str().unwrap_or_default().trim();
        ensure!(
            matches!(
                field,
                "completed" | "priority" | "dueDate" | "project" | "delete"
            ),
            "未知批量操作"
        );
        let mut seen = HashSet::new();
        for anchor in items {
            let file = anchor["path"].as_str().context("无效来源")?;
            ensure!(
                ext(file) == "md"
                    && !template(file)
                    && seen.insert((file, anchor["offset"].as_u64().context("任务位置无效")?)),
                "重复或无效的任务来源"
            );
            groups.entry(file).or_default().push(anchor)
        }
        let mut plans = vec![];
        let mut preview = vec![];
        let now = chrono::Local::now().date_naive();
        for (file, mut list) in groups {
            let doc = self.required(file)?;
            ensure!(
                list.iter().all(|a| a["revision"] == doc.revision),
                "{file} 已变化，请重新预览"
            );
            let tasks = extract(&doc.text);
            let mut text = doc.text.clone();
            let inbox = is_inbox(file, &text);
            list.sort_by_key(|a| std::cmp::Reverse(a["offset"].as_u64()));
            for a in list {
                let t = tasks
                    .iter()
                    .find(|t| a["offset"] == t.offset)
                    .context("任务位置已失效")?;
                let original = &doc.text[t.start..t.end];
                let tail = text.len() - t.end;
                let after = match field {
                    "completed" => {
                        status(&mut text, t, &tasks, value == "yes", inbox, now)?;
                        text[t.start..text.len() - tail].to_string()
                    }
                    "delete" => {
                        ensure!(inbox && managed(t, &doc.text), "仅可删除托管收件箱任务");
                        ensure!(
                            tasks
                                .iter()
                                .filter(|c| c.parent == Some(t.offset))
                                .all(|c| seen.contains(&(file, c.offset as u64))),
                            "请明确选中所有子任务"
                        );
                        remove(&mut text, t);
                        "移除".into()
                    }
                    _ => {
                        let s = set_field(original, t, field, value, inbox)?;
                        text.replace_range(t.start..t.end, &s);
                        s
                    }
                };
                preview.push(format!("{file} · {}\n− {original}\n+ {after}", t.line));
            }
            ensure!(text.len() <= NOTE_LIMIT, "{file} 超出大小限制");
            plans.push((file, text, doc.revision))
        }
        let digest = revision(&serde_json::to_vec(&plans)?);
        let mut remaining = plans.iter().map(|a| a.0).collect::<Vec<_>>();
        let mut done = vec![];
        let mut failed = String::new();
        if let Some(t) = token {
            ensure!(t == digest, "预览失效，请重新预览");
            self.snapshot("批量任务", &remaining, false)?;
            for (file, text, expected) in plans {
                remaining.remove(0);
                match self.replace(file, &text, &expected) {
                    Ok(_) => done.push(file),
                    Err(e) => {
                        failed = format!("{file} {e}");
                        break;
                    }
                }
            }
        }
        Ok(
            json!({"preview":preview,"token":digest,"done":done,"failed":failed,"remaining":remaining}),
        )
    }
}
