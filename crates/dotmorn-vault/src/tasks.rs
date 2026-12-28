//! The serialized task uses JavaScript's UTF-16 offset. Internal edit ranges always
//! refer to bytes of the exact same revision, never to re-encoded or normalized text.
use super::*;
use chrono::{Datelike, Days, NaiveDate};
use pulldown_cmark::{Event, Options, Parser, Tag, TagEnd};
use regex::Regex;
use std::{
    collections::{BTreeMap, HashSet},
    sync::LazyLock,
};
type Pattern = LazyLock<Regex>;
static DUE: Pattern = LazyLock::new(|| Regex::new(r"📅\s*(\d{4}-\d{2}-\d{2})").unwrap());
static COMPLETION: Pattern = LazyLock::new(|| Regex::new(r"✅\s*(\d{4}-\d{2}-\d{2})").unwrap());
static PRIORITY: Pattern = LazyLock::new(|| Regex::new(r"(⏫|🔼|🔽)").unwrap());
static PROJECT: Pattern =
    LazyLock::new(|| Regex::new(r"(?i)#(?:项目|project)/([\p{L}\p{N}_/-]+)").unwrap());
static PROJECT_NAME: Pattern = LazyLock::new(|| Regex::new(r"^[\p{L}\p{N}_/-]+$").unwrap());
static LEGACY_DATE: Pattern =
    LazyLock::new(|| Regex::new(r"<!--\s*dottask:[^>]*?completed=(\d{4}-\d{2}-\d{2})").unwrap());
static EXTERNAL: Pattern =
    LazyLock::new(|| Regex::new(r"<!--\s*dottask:id=([a-zA-Z0-9_-]{1,80})[;\s]").unwrap());
static REPEAT: Pattern = LazyLock::new(|| {
    Regex::new(r" 📅 (\d{4}-\d{2}-\d{2}) <!-- mynode-repeat:v1 (daily|weekly|monthly) ([1-9]|[12][0-9]|3[01]) (pending|generated) -->$").unwrap()
});
static START: Pattern = LazyLock::new(|| {
    Regex::new(r"^(\u{feff}?\s*(?:>\s*)*(?:[-*+]|\d+[.)])\s+)\[[ xX]\]\s+.+$").unwrap()
});
static OWN: Pattern = LazyLock::new(|| Regex::new(r"^(?:  )?- \[[ xX]\] .+$").unwrap());
static EOL: Pattern = LazyLock::new(|| Regex::new(r"\r\n?|\n").unwrap());
static RESERVED: Pattern =
    LazyLock::new(|| Regex::new(r"(?:^|\s)(?:📅|⏫|🔼|🔽|#(?:项目|project)/)").unwrap());
#[derive(Serialize, Deserialize, Debug, Clone, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Rule {
    pub frequency: String,
    pub anchor_day: u32,
    pub generated: bool,
}
impl Rule {
    fn suffix(&self, date: &str, generated: bool) -> String {
        format!(
            " 📅 {date} <!-- mynode-repeat:v1 {} {} {} -->",
            self.frequency,
            self.anchor_day,
            if generated { "generated" } else { "pending" }
        )
    }
    pub fn next(&self, day: NaiveDate, today: NaiveDate) -> Result<String> {
        let cut = day.max(today);
        let next = match self.frequency.as_str() {
            "monthly" => {
                let pick =
                    |date: NaiveDate| (1..=self.anchor_day).rev().find_map(|d| date.with_day(d));
                pick(cut).filter(|d| *d > cut).or_else(|| {
                    let base = cut
                        .with_day(1)?
                        .checked_add_months(chrono::Months::new(1))?;
                    pick(base)
                })
            }
            "weekly" | "daily" => {
                let length = if self.frequency == "weekly" { 7 } else { 1 };
                day.checked_add_days(Days::new(
                    ((cut - day).num_days() as u64 / length + 1) * length,
                ))
            }
            _ => None,
        }
        .filter(|d| d.year() <= 9999)
        .context("下一次任务日期超出范围")?;
        Ok(next.to_string())
    }
}
pub fn date(s: &str) -> Option<NaiveDate> {
    if s.len() != 10 || !s.is_ascii() {
        return None;
    }
    NaiveDate::parse_from_str(s, "%Y-%m-%d")
        .ok()
        .filter(|d| d.to_string() == s)
}
#[derive(Serialize, Deserialize, Debug, Clone, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Task {
    pub text: String,
    pub offset: usize,
    pub line: usize,
    pub completed: bool,
    pub editable: bool,
    pub due_date: Option<String>,
    pub priority: Option<String>,
    pub project: Option<String>,
    pub recurrence: Option<Rule>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub completed_date: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub external_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub parent: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub depth: Option<usize>,
    #[serde(skip)]
    pub byte: usize,
    #[serde(skip)]
    pub start: usize,
    #[serde(skip)]
    pub end: usize,
    #[serde(skip)]
    pub after: usize,
}
fn markers<'a>(pattern: &'a Regex, s: &'a str) -> impl Iterator<Item = regex::Captures<'a>> + 'a {
    pattern.captures_iter(s).filter(move |c| {
        let span = c.get(0).unwrap();
        (span.start() == 0 || s[..span.start()].ends_with(char::is_whitespace))
            && (span.end() == s.len() || s[span.end()..].starts_with(char::is_whitespace))
    })
}
fn find(pattern: &Regex, text: &str) -> Option<String> {
    markers(pattern, text).next().map(|c| c[1].to_owned())
}
fn without(pattern: &Regex, text: &str) -> String {
    let mut result = String::new();
    let mut pos = 0;
    for c in markers(pattern, text) {
        let m = c.get(0).unwrap();
        result.push_str(&text[pos..m.start()]);
        result.push(' ');
        pos = m.end()
    }
    result.push_str(&text[pos..]);
    result
}
pub fn compact(text: &str) -> String {
    text.split_whitespace().collect::<Vec<_>>().join(" ")
}
struct Pending {
    t: Task,
    inline: String,
    simple: bool,
    html: usize,
    multiple: bool,
}
fn finish(input: &str, pending: &mut Option<Pending>, out: &mut Vec<Task>) {
    let Some(Pending {
        mut t,
        inline,
        simple,
        html,
        multiple,
    }) = pending.take()
    else {
        return;
    };
    let raw = &input[t.start..t.end];
    let text = compact(&inline);
    t.priority = find(&PRIORITY, &text).map(|m| {
        match m.as_str() {
            "⏫" => "high",
            "🔼" => "medium",
            _ => "low",
        }
        .into()
    });
    t.project = find(&PROJECT, &text);
    t.due_date = find(&DUE, &text).filter(|s| date(s).is_some());
    t.text = compact(&without(
        &PROJECT,
        &without(&PRIORITY, &without(&DUE, &text)),
    ));
    if !multiple {
        if let Some(c) = REPEAT.captures(raw).filter(|c| date(&c[1]).is_some()) {
            t.recurrence = Some(Rule {
                frequency: c[2].to_string(),
                anchor_day: c[3].parse().unwrap(),
                generated: &c[4] == "generated",
            });
            t.due_date = Some(c[1].to_string());
        }
    }
    t.completed_date = find(&COMPLETION, &t.text)
        .or_else(|| LEGACY_DATE.captures(raw).map(|c| c[1].to_owned()))
        .filter(|d| date(d).is_some());
    t.external_id = EXTERNAL.captures(raw).map(|c| c[1].to_owned());
    t.editable = simple
        && !multiple
        && (html == 0 || html == 1 && t.recurrence.is_some())
        && START.is_match(raw);
    out.push(t)
}
pub fn extract(source: &str) -> Vec<Task> {
    if !source.contains("[ ]") && !source.contains("[x]") && !source.contains("[X]") {
        return vec![];
    }
    let masked = markdown::mask(source);
    let shift = if masked.starts_with('\u{feff}') { 3 } else { 0 };
    let mut out = vec![];
    let mut pending: Option<Pending> = None;
    let mut parents: Vec<Option<usize>> = vec![];
    let mut breaks = EOL.find_iter(source).peekable();
    let (mut start, mut line, mut units, mut consumed) = (0, 1, 0, 0);
    for (ev, range) in Parser::new_ext(
        &masked[shift..],
        Options::ENABLE_TASKLISTS | Options::ENABLE_STRIKETHROUGH | Options::ENABLE_TABLES,
    )
    .into_offset_iter()
    {
        match ev {
            Event::Start(Tag::Item) => {
                finish(source, &mut pending, &mut out);
                parents.push(None)
            }
            Event::End(TagEnd::Item) => {
                finish(source, &mut pending, &mut out);
                parents.pop();
            }
            Event::Start(
                Tag::List(_) | Tag::CodeBlock(_) | Tag::BlockQuote(_) | Tag::Heading { .. },
            )
            | Event::End(TagEnd::Paragraph) => finish(source, &mut pending, &mut out),
            Event::TaskListMarker(done) => {
                finish(source, &mut pending, &mut out);
                let byte = range.start + shift + 1;
                if !matches!(source.as_bytes().get(byte), Some(b' ' | b'x' | b'X'))
                    || byte < consumed
                {
                    continue;
                }
                while breaks.peek().is_some_and(|m| m.end() <= byte) {
                    start = breaks.next().unwrap().end();
                    line += 1
                }
                let (end, after) = breaks
                    .peek()
                    .map(|m| (m.start(), m.end()))
                    .unwrap_or((source.len(), source.len()));
                units += source[consumed..byte].encode_utf16().count();
                consumed = byte;
                let depth = parents.iter().flatten().count();
                let t = Task {
                    completed: done,
                    line,
                    start,
                    end,
                    after,
                    byte,
                    offset: units,
                    parent: parents.iter().rev().flatten().next().copied(),
                    depth: (depth > 0).then_some(depth),
                    ..Default::default()
                };
                if let Some(last) = parents.last_mut() {
                    *last = Some(units)
                }
                pending = Some(Pending {
                    t,
                    inline: String::new(),
                    simple: true,
                    html: 0,
                    multiple: false,
                });
            }
            event => {
                if let Some(p) = &mut pending {
                    match event {
                        Event::Text(s) => p.inline.push_str(&s),
                        Event::Code(s) => {
                            p.inline.push_str(&s);
                            p.simple = false
                        }
                        Event::InlineHtml(_) | Event::Html(_) => p.html += 1,
                        Event::HardBreak | Event::SoftBreak => {
                            p.inline.push(' ');
                            p.multiple = true
                        }
                        Event::Start(Tag::Paragraph) | Event::End(_) => {}
                        Event::Start(_) => p.simple = false,
                        Event::Rule => finish(source, &mut pending, &mut out),
                        _ => {}
                    }
                }
            }
        }
    }
    finish(source, &mut pending, &mut out);
    out
}

fn eol(s: &str) -> &str {
    EOL.find(s).map(|v| v.as_str()).unwrap_or("\n")
}
fn prefix(line: &str) -> Result<&str> {
    START
        .captures(line)
        .and_then(|c| c.get(1))
        .map(|m| m.as_str())
        .context("请在原文中编辑此任务")
}
fn optional<'a>(value: &'a V, k: &str) -> Result<Option<&'a str>> {
    let v = &value[k];
    if v.is_null() {
        Ok(None)
    } else {
        Ok(Some(v.as_str().context("属性类型无效")?))
    }
}
fn priority(value: &str) -> Result<&'static str> {
    Ok(match value {
        "high" => "⏫",
        "medium" => "🔼",
        "low" => "🔽",
        _ => bail!("任务优先级不正确"),
    })
}
pub fn format_line(d: &V, head: &str, done: bool, prior: Option<&Task>) -> Result<String> {
    let text = d["text"].as_str().context("缺少任务内容")?.trim();
    ensure!(
        !text.is_empty()
            && text.encode_utf16().count() <= 500
            && !text.chars().any(|c| c < ' ' && c != '\t')
            && !RESERVED.is_match(text)
            && !text.contains("<!-- mynode-repeat:"),
        "请填写 1 到 500 个字符的单行任务，属性通过对应字段填写"
    );
    let due = optional(d, "dueDate")?;
    if let Some(s) = due {
        ensure!(date(s).is_some(), "无效截止日期")
    }
    let prev = prior.and_then(|t| t.recurrence.as_ref());
    let frequency = if d.get("repeat").is_none() {
        prev.map(|r| r.frequency.as_str())
    } else {
        optional(d, "repeat")?
    };
    if let Some(r) = prev.filter(|r| r.generated) {
        ensure!(
            Some(r.frequency.as_str()) == frequency,
            "请在下一次任务调整重复规则"
        )
    }
    let mut line = format!("{head}[{}] {text}", if done { 'x' } else { ' ' });
    if let Some(date) = due.filter(|_| frequency.is_none()) {
        line.push_str(&format!(" 📅 {date}"))
    }
    if let Some(p) = optional(d, "priority")? {
        line.push(' ');
        line.push_str(priority(p)?)
    }
    if let Some(p) = optional(d, "project")? {
        let p = p.trim();
        ensure!(
            p.encode_utf16().count() <= 80 && PROJECT_NAME.is_match(p),
            "项目名称无效"
        );
        line.push_str(&format!(" #项目/{p}"))
    }
    if let Some(f) = frequency {
        ensure!(matches!(f, "daily" | "weekly" | "monthly"), "重复规则无效");
        let when = due.context("重复任务需要截止日期")?;
        let monthly = prev.filter(|r| {
            r.frequency == f && (r.generated || prior.is_some_and(|p| p.due_date.as_deref() == due))
        });
        let rule = Rule {
            frequency: f.into(),
            anchor_day: monthly
                .map(|r| r.anchor_day)
                .unwrap_or_else(|| date(when).unwrap().day()),
            generated: prev.is_some_and(|r| r.generated),
        };
        line += &rule.suffix(when, rule.generated)
    }
    Ok(line)
}
fn status(
    input: &mut String,
    task: &Task,
    tasks: &[Task],
    done: bool,
    inbox: bool,
    today: NaiveDate,
) -> Result<()> {
    ensure!(
        task.recurrence.is_none() || !nested(tasks, task),
        "嵌套重复任务请检查来源"
    );
    if task.completed == done {
        return Ok(());
    }
    let line = &input[task.start..task.end];
    if let Some(rule) = task
        .recurrence
        .as_ref()
        .filter(|r| !r.generated && inbox && done && line.starts_with("- [ ] "))
    {
        let suffix = REPEAT.captures(line).context("重复任务原文已变化")?;
        let date_str = &suffix[1];
        let next = rule.next(date(date_str).context("无效截止日期")?, today)?;
        let body = &line[6..suffix.get(0).unwrap().start()];
        let newline = if task.end < task.after {
            &input[task.end..task.after]
        } else {
            eol(input)
        };
        let replacement = format!(
            "- [x] {body}{}{newline}- [ ] {body}{}",
            rule.suffix(date_str, true),
            rule.suffix(&next, false)
        );
        input.replace_range(task.start..task.end, &replacement);
    } else {
        ensure!(
            matches!(input.as_bytes().get(task.byte), Some(b' ' | b'x' | b'X')),
            "找不到任务复选框"
        );
        input.replace_range(task.byte..task.byte + 1, if done { "x" } else { " " });
    }
    Ok(())
}
fn nested(items: &[Task], task: &Task) -> bool {
    task.parent.is_some() || items.iter().any(|t| t.parent == Some(task.offset))
}
fn managed(t: &Task, s: &str) -> bool {
    t.depth.unwrap_or_default() <= 1 && OWN.is_match(&s[t.start..t.end])
}
fn remove(text: &mut String, t: &Task) {
    let after = t.after.min(text.len());
    if after > t.end {
        text.replace_range(t.start..after, "")
    } else {
        let end = &text[..t.start];
        let len = if end.ends_with("\r\n") {
            2
        } else {
            usize::from(end.ends_with(['\n', '\r']))
        };
        text.truncate(t.start - len);
    }
}
fn reorder(input: &str, tasks: &[Task], current: &Task, d: &V) -> Result<Option<String>> {
    ensure!(
        tasks.iter().all(|t| t.depth.unwrap_or(0) <= 1),
        "复杂层级请在来源整理"
    );
    let same: Vec<_> = tasks
        .iter()
        .filter(|t| t.parent == current.parent && managed(t, input))
        .collect();
    let index = same
        .iter()
        .position(|t| t.offset == current.offset)
        .context("任务排序位置无效")?;
    let dest = match d["direction"].as_str() {
        Some("up") => index.saturating_sub(1),
        Some("down") => (index + 1).min(same.len() - 1),
        Some(dir @ ("before" | "after")) => {
            let Some(at) = same.iter().position(|t| d["targetOffset"] == t.offset) else {
                return Ok(None);
            };
            if index == at {
                return Ok(Some(input.to_string()));
            }
            at - usize::from(at > index) + usize::from(dir == "after")
        }
        _ => bail!("排序方向无效"),
    };
    let mut rows = vec![];
    let mut values = vec![];
    for t in same {
        let mut end = t.end;
        for (i, c) in tasks
            .iter()
            .filter(|u| u.parent == Some(t.offset))
            .enumerate()
        {
            ensure!(
                c.line == t.line + i + 1 && managed(c, input),
                "子任务之间存在说明或嵌套，无法安全移动"
            );
            end = c.end;
        }
        rows.push(t.start..end);
        values.push(&input[t.start..end]);
    }
    let value = values.remove(index);
    values.insert(dest, value);
    let mut result = input.to_string();
    for (range, line) in rows.into_iter().zip(values).rev() {
        result.replace_range(range, line)
    }
    Ok(Some(result))
}
pub struct Update {
    pub file: String,
    pub note: Option<Note>,
    pub response: V,
}
fn change(file: &str, n: Option<Note>, ok: bool) -> Update {
    Update {
        file: file.into(),
        note: n,
        response: json!(ok),
    }
}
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
    fn ensure_inbox(&self, file: &str) -> Result<Note> {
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
