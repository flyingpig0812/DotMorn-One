//! Markdown coordinates are byte ranges internally; UI offsets are always UTF-16.
use super::*;
use pulldown_cmark::{Event, LinkType, Options, Parser, Tag};
use regex::Regex;
use std::{borrow::Cow, collections::HashSet, sync::LazyLock};
use unicode_normalization::UnicodeNormalization;
static WIKI: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"!?\[\[([^\[\]\n\r|]+?)(?:\|[^\[\]\n\r|]+)?\]\]").unwrap());
static TAG: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?:^|[^\p{L}\p{N}_#\\])#([\p{L}\p{N}_][\p{L}\p{N}_/-]*)").unwrap()
});
static FRONT: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?ms)^\u{feff}?---[ \t]*\r?\n.*?^(?:---|\.\.\.)[ \t]*\r?$").unwrap()
});
pub fn front(s: &str) -> Option<std::ops::Range<usize>> {
    FRONT.find(s).filter(|m| m.start() == 0).map(|m| m.range())
}
fn blank(buf: &mut [u8]) {
    for b in buf {
        if !matches!(*b, b'\r' | b'\n') {
            *b = b' '
        }
    }
}
/// Keep original byte coordinates for slicing, including CRLF and an optional BOM.
pub fn mask(source: &str) -> Cow<'_, str> {
    let front = front(source);
    if front.is_none() && !source.contains("%%") {
        return Cow::Borrowed(source);
    }
    let mut bytes = source.as_bytes().to_vec();
    if let Some(r) = front {
        blank(&mut bytes[r])
    }
    if source.contains("%%") {
        let mut fences = vec![];
        for (event, range) in Parser::new(source).into_offset_iter() {
            if matches!(event, Event::Code(_) | Event::Start(Tag::CodeBlock(_))) {
                fences.push(range)
            }
        }
        let mut skip = 0;
        let mut start = None;
        let mut it = fences.iter().peekable();
        for (i, _) in source.match_indices("%%") {
            if i < skip {
                continue;
            }
            while it.peek().is_some_and(|r| r.end <= i) {
                it.next();
            }
            if let Some(left) = start.take() {
                blank(&mut bytes[left..i + 2]);
                skip = i + 2;
            } else if !source[..i].ends_with('\\') && !it.peek().is_some_and(|r| r.contains(&i)) {
                start = Some(i)
            }
        }
    }
    Cow::Owned(String::from_utf8(bytes).expect("mask leaves valid UTF-8"))
}
pub fn references(source: &str) -> (Vec<String>, Vec<V>) {
    if !source.contains('#') && !source.contains("[[") {
        return (vec![], vec![]);
    }
    let clean = mask(source);
    let mut bytes = clean.as_bytes().to_vec();
    for (ev, range) in Parser::new_ext(
        &clean,
        Options::ENABLE_TABLES | Options::ENABLE_STRIKETHROUGH,
    )
    .into_offset_iter()
    {
        if matches!(
            ev,
            Event::Code(_)
                | Event::InlineHtml(_)
                | Event::Html(_)
                | Event::Start(Tag::CodeBlock(_) | Tag::Link { .. } | Tag::Image { .. })
        ) {
            blank(&mut bytes[range])
        }
    }
    let plain = String::from_utf8(bytes).unwrap();
    let mut tags = vec![];
    let mut links = vec![];
    let mut seen = HashSet::new();
    let mut visited = HashSet::new();
    for (i, line) in plain.lines().enumerate() {
        for cap in WIKI.captures_iter(line) {
            let n = cap.get(0).unwrap().start();
            let target = cap[1].trim();
            if line[..n].bytes().rev().take_while(|c| *c == b'\\').count() % 2 == 0
                && !target.is_empty()
                && visited.insert(target.to_owned())
            {
                links.push(json!({"target":target,"line":i+1}));
            }
        }
        let visible = WIKI.replace_all(line, " ");
        for cap in TAG.captures_iter(&visible) {
            let tag: String = cap[1].nfc().collect();
            if seen.insert(tag.to_lowercase()) {
                tags.push(tag)
            }
        }
    }
    (tags, links)
}

#[derive(Debug)]
pub struct Reference {
    pub target: String,
    pub line: usize,
    pub span: std::ops::Range<usize>,
    pub wiki: bool,
}
/// Source coordinates, ignoring inline examples, code fences and front matter.
pub fn file_references(text: &str) -> Vec<Reference> {
    if !text.contains('[') {
        return vec![];
    }
    let visible = mask(text);
    let mut buf = visible.as_bytes().to_vec();
    let mut refs = vec![];
    let mut events = Parser::new_ext(&visible, Options::ENABLE_TABLES).into_offset_iter();
    let mut definitions = HashSet::new();
    while let Some((ev, range)) = events.next() {
        match ev {
            Event::Code(_)
            | Event::InlineHtml(_)
            | Event::Html(_)
            | Event::Start(Tag::CodeBlock(_)) => blank(&mut buf[range]),
            Event::Start(
                Tag::Link {
                    link_type,
                    dest_url,
                    id,
                    ..
                }
                | Tag::Image {
                    link_type,
                    dest_url,
                    id,
                    ..
                },
            ) => {
                blank(&mut buf[range.clone()]);
                let href = dest_url.as_ref();
                if href.is_empty() || href.starts_with(['#', '?', '/']) || href.contains(':') {
                    continue;
                }
                let from = match link_type {
                    LinkType::Inline => {
                        let raw = &visible[range.clone()];
                        raw.rfind("](")
                            .and_then(|i| raw[i + 2..].find(href).map(|j| range.start + i + j + 2))
                    }
                    LinkType::Reference | LinkType::Collapsed | LinkType::Shortcut => {
                        // All uses share a single editable destination. Never rewrite the
                        // label, an unused definition, or the same byte range twice.
                        let Some(def) = events.reference_definitions().get(&id) else {
                            continue;
                        };
                        if !definitions.insert(def.span.start) {
                            continue;
                        }
                        blank(&mut buf[def.span.clone()]);
                        let raw = &visible[def.span.clone()];
                        raw.split_once("]:").and_then(|(_, rest)| {
                            let value = rest.trim_start();
                            let value = value.strip_prefix('<').unwrap_or(value);
                            value
                                .starts_with(href)
                                .then_some(def.span.end - value.len())
                        })
                    }
                    _ => None,
                };
                if let Some(from) = from {
                    refs.push(Reference {
                        target: href.to_owned(),
                        line: 0,
                        span: from..from + href.len(),
                        wiki: false,
                    });
                }
            }
            _ => {}
        }
    }
    let s = String::from_utf8(buf).unwrap();
    for m in WIKI.captures_iter(&s) {
        if s[..m.get(0).unwrap().start()]
            .bytes()
            .rev()
            .take_while(|c| *c == b'\\')
            .count()
            % 2
            != 0
        {
            continue;
        }
        let span = m.get(1).unwrap().range();
        let name = s[span.clone()].trim();
        if !name.starts_with('#') && !name.is_empty() {
            refs.push(Reference {
                target: name.into(),
                line: 0,
                span,
                wiki: true,
            })
        }
    }
    refs.sort_by_key(|r| r.span.start);
    let mut line = 1;
    let mut offset = 0;
    for r in &mut refs {
        line += text[offset..r.span.start]
            .bytes()
            .filter(|&b| b == b'\n')
            .count();
        offset = r.span.start;
        r.line = line;
    }
    refs
}

pub fn replace_body(text: &str, query: &str, value: &str) -> Result<(String, Vec<String>)> {
    if query == value || query.is_empty() || !text.contains(query) {
        return Ok((text.into(), vec![]));
    }
    let visible = mask(text);
    if text.trim_start_matches('\u{feff}').starts_with("---\n") && front(text).is_none() {
        return Ok((text.into(), vec![]));
    }
    let mut preview = Vec::new();
    let mut output = String::new();
    let mut cursor = 0;
    let mut protected = 0;
    for (ev, range) in Parser::new_ext(
        &visible,
        Options::ENABLE_TABLES | Options::ENABLE_STRIKETHROUGH,
    )
    .into_offset_iter()
    {
        if range.start < protected {
            continue;
        }
        match ev {
            Event::Start(Tag::CodeBlock(_) | Tag::Link { .. } | Tag::Image { .. }) => {
                protected = range.end
            }
            Event::Text(t) if text[range.clone()] == *t => {
                let line = &text[text[..range.start].rfind('\n').map_or(0, |n| n + 1)
                    ..range.end
                        + text[range.end..]
                            .find('\n')
                            .unwrap_or(text.len() - range.end)];
                if line.contains("[[") || line.contains("]]") || line.contains("<!--") {
                    continue;
                }
                for (at, _) in t.match_indices(query) {
                    ensure!(
                        preview.len() < 10000 && (preview.len() + 1) * value.len() <= NOTE_LIMIT,
                        "替换内容过多，请缩小范围"
                    );
                    let pos = range.start + at;
                    output.push_str(&text[cursor..pos]);
                    output.push_str(value);
                    cursor = pos + query.len();
                    let pre = t[..at]
                        .chars()
                        .rev()
                        .take(23)
                        .collect::<Vec<_>>()
                        .into_iter()
                        .rev()
                        .collect::<String>();
                    let post = t[at + query.len()..].chars().take(23).collect::<String>();
                    preview.push(format!("{pre}{query}{post}  →  {pre}{value}{post}"))
                }
            }
            _ => {}
        }
    }
    output.push_str(&text[cursor..]);
    Ok((output, preview))
}
