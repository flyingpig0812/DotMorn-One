use super::*;

pub(super) fn nested(items: &[Task], task: &Task) -> bool {
    task.parent.is_some() || items.iter().any(|t| t.parent == Some(task.offset))
}
pub(super) fn managed(t: &Task, s: &str) -> bool {
    t.depth.unwrap_or_default() <= 1 && OWN.is_match(&s[t.start..t.end])
}
pub(super) fn remove(text: &mut String, t: &Task) {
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
pub(super) fn reorder(
    input: &str,
    tasks: &[Task],
    current: &Task,
    d: &V,
) -> Result<Option<String>> {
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
