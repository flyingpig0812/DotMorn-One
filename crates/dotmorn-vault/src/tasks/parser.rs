use super::*;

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
