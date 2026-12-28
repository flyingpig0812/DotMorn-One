use super::*;

pub(super) fn eol(s: &str) -> &str {
    EOL.find(s).map(|v| v.as_str()).unwrap_or("\n")
}
pub(super) fn prefix(line: &str) -> Result<&str> {
    START
        .captures(line)
        .and_then(|c| c.get(1))
        .map(|m| m.as_str())
        .context("请在原文中编辑此任务")
}
pub(super) fn optional<'a>(value: &'a V, k: &str) -> Result<Option<&'a str>> {
    let v = &value[k];
    if v.is_null() {
        Ok(None)
    } else {
        Ok(Some(v.as_str().context("属性类型无效")?))
    }
}
pub(super) fn priority(value: &str) -> Result<&'static str> {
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
pub(super) fn status(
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
