//! Extract a read-only property projection. Never serialize parsed YAML back to a note.
//! The shared document editor patches only the value range in the original source.
use super::*;
use serde_yaml_ng::Value as Y;

pub fn region(text: &str) -> Result<(&str, &str)> {
    let s = text.strip_prefix('\u{feff}').unwrap_or(text);
    let header = s
        .split('\n')
        .next()
        .unwrap_or_default()
        .trim_end_matches([' ', '\t', '\r']);
    if header != "---" {
        return Ok(("", s));
    }
    let start = s.find('\n').context("属性区块没有闭合")? + 1;
    let mut offset = start;
    for line in s[start..].split_inclusive('\n') {
        if line.trim_end_matches([' ', '\t', '\r', '\n']) == "---" {
            return Ok((&s[start..offset], &s[offset + line.len()..]));
        }
        offset += line.len();
        ensure!(offset - start <= 256 * 1024, "属性区块太大");
    }
    bail!("属性区块没有闭合")
}
fn single_line(s: &str) -> bool {
    !s.chars().any(char::is_control) && s.encode_utf16().count() <= 4096
}
pub fn extract(text: &str) -> V {
    let Ok((raw, _)) = region(text) else {
        return json!({"invalidProperties":true});
    };
    if raw.is_empty() {
        return V::Null;
    }
    if raw.encode_utf16().count() > 64 * 1024 {
        return json!({"invalidProperties":true});
    }
    let mut out = json!({});
    let map = match serde_yaml_ng::from_str::<Y>(raw) {
        Ok(Y::Null) => return V::Null,
        Ok(Y::Mapping(m)) => m,
        _ => return json!({"invalidProperties":true}),
    };
    if raw.trim_start().starts_with('{')
        || raw
            .lines()
            .any(|line| line.trim_start().starts_with(['&', '!']))
    {
        out["readOnlyProperties"] = true.into()
    }
    let mut props = serde_json::Map::new();
    let (mut null_fields, mut locked, mut unsupported) = (vec![], vec![], vec![]);
    for (k, val) in &map {
        let Some(k) = k.as_str().filter(|&s| s != "<<") else {
            out["invalidProperties"] = true.into();
            continue;
        };
        let scalar = match val {
            Y::Null => {
                null_fields.push(k);
                json!("")
            }
            Y::String(s) => {
                if !single_line(s) {
                    locked.push(k)
                };
                json!(s)
            }
            Y::Bool(b) => json!(b),
            Y::Number(n)
                if n.as_f64()
                    .is_some_and(|x| x.is_finite() && x.abs() <= 9007199254740991.0) =>
            {
                json!(n)
            }
            Y::Number(n) => {
                locked.push(k);
                unsupported.push(k);
                json!(n.to_string())
            }
            Y::Sequence(a) if a.iter().all(Y::is_string) => {
                if a.len() > 100
                    || a.iter()
                        .any(|t| t.as_str().is_none_or(|x| x.is_empty() || !single_line(x)))
                {
                    locked.push(k)
                }
                json!(a)
            }
            _ => {
                locked.push(k);
                unsupported.push(k);
                json!("复杂属性（只读）")
            }
        };
        props.insert(k.into(), scalar);
    }
    if !locked.is_empty() {
        out["readOnlyFields"] = json!(locked)
    }
    if !unsupported.is_empty() {
        out["unsupportedFields"] = json!(unsupported)
    }
    if !null_fields.is_empty() {
        out["nullFields"] = json!(null_fields)
    }
    out["properties"] = V::Object(props);
    out
}

pub fn check_patch(before: &str, after: &str, field: &str) -> Result<()> {
    ensure!(
        !field.is_empty()
            && field != "<<"
            && field.encode_utf16().count() <= 120
            && !field.chars().any(char::is_control),
        "无效的属性名"
    );
    let (old, old_body) = region(before)?;
    let (updated, new_body) = region(after)?;
    ensure!(
        old_body == new_body && before.starts_with('\u{feff}') == after.starts_with('\u{feff}'),
        "正文不应更改"
    );
    let mut src = serde_yaml_ng::from_str::<Y>(old)?;
    let mut dest = serde_yaml_ng::from_str::<Y>(updated)?;
    if src.is_null() {
        src = Y::Mapping(Default::default())
    }
    let key = Y::String(field.into());
    let from = src.as_mapping_mut().context("属性无法安全修改")?;
    let to = dest.as_mapping_mut().context("属性无法安全修改")?;
    from.remove(&key);
    let value = to.remove(&key).context("缺少属性值")?;
    ensure!(from == to, "检测到额外字段发生变化");
    ensure!(
        match value {
            Y::String(s) => single_line(&s),
            Y::Bool(_) => true,
            Y::Number(n) => n
                .as_f64()
                .is_some_and(|x| x.is_finite() && x.abs() <= 9007199254740991.0),
            Y::Sequence(items) =>
                items.len() <= 100
                    && items.iter().all(|item| item
                        .as_str()
                        .is_some_and(|s| !s.is_empty() && single_line(s))),
            _ => false,
        },
        "属性值类型无效"
    );
    Ok(())
}
