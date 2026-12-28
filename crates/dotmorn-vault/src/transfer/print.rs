//! Self-contained print document. Do not pass Markdown HTML, scripts, remote
//! images, file URLs or unchecked style values through to a webview.
use super::*;
use pulldown_cmark::{Event, Options, Parser, Tag, TagEnd};
use std::sync::LazyLock;

fn escaped(input: &str) -> String {
    static LOCAL: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(r#"(?i)(?:file:///|[A-Za-z]:[\\/]|\\\\|/(?:home|Users|private|var|etc|mnt|Volumes|opt|tmp)/)[^\s"'<>]+"#).unwrap()
    });
    LOCAL
        .replace_all(input, "[已省略本机路径]")
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}
pub(super) fn page(file: &str, text: &str, images: &HashMap<String, String>, paper: &V) -> String {
    let size = paper["size"].as_str().unwrap_or("A4");
    let margin = paper["margin"].as_u64().unwrap_or(16);
    let numbers = if paper["pages"] == true {
        "@bottom-center {content:counter(page) ' / ' counter(pages);font:9pt sans-serif;color:#777}"
    } else {
        ""
    };
    let wrap = if paper["wrap"] == true {
        "pre-wrap"
    } else {
        "pre"
    };
    let mut output = format!(
        r#"<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"><title>DotMorn One</title><style>
@page{{size:{size};margin:{margin}mm;{numbers}}}
body{{background:white;color:#222;font:11pt/1.65 "Microsoft YaHei",sans-serif;overflow-wrap:anywhere;margin:0}}
@media screen{{body{{max-width:180mm;margin:auto;padding:7mm}}}}pre,code{{font:10pt/1.65 Consolas,monospace;background:#f4f4f5}}
pre{{padding:10px;white-space:{wrap};overflow:auto}}img{{max-width:100%;max-height:235mm}}h1,h2,h3,h4{{break-after:avoid}}
table{{border-collapse:collapse;table-layout:fixed;width:100%}}thead{{font-weight:bold}}tr,img{{break-inside:avoid}}td{{border:1px solid #aaa;padding:5px}}li>p{{display:inline}}blockquote{{border-left:3px solid #bbb;padding-left:12px}}
</style><body>"#
    );
    let mut image = 0;
    for event in Parser::new_ext(
        text,
        Options::ENABLE_TABLES | Options::ENABLE_STRIKETHROUGH | Options::ENABLE_TASKLISTS,
    ) {
        if image != 0 {
            match event {
                Event::Start(Tag::Image { .. }) => image += 1,
                Event::End(TagEnd::Image) => image -= 1,
                _ => {}
            }
            continue;
        }
        let snippet = match event {
            Event::Start(Tag::Image { dest_url, .. }) => {
                image += 1;
                if let Some(data) = files::resolve_link(file, &dest_url)
                    .ok()
                    .and_then(|p| images.get(&p))
                {
                    output.push_str("<img alt=\"\" src=\"");
                    output.push_str(data);
                    output.push_str("\">");
                    continue;
                }
                "[图片未包含]"
            }
            Event::Start(tag) => match tag {
                Tag::Heading { level, .. } => {
                    output.push_str(&format!("<{level}>"));
                    continue;
                }
                Tag::BlockQuote(_) => "<blockquote>",
                Tag::Paragraph => "<p>",
                Tag::CodeBlock(_) => "<pre><code>",
                Tag::List(Some(_)) => "<ol>",
                Tag::List(None) => "<ul>",
                Tag::Item => "<li>",
                Tag::Strong => "<strong>",
                Tag::Emphasis => "<em>",
                Tag::Strikethrough => "<del>",
                Tag::Table(_) => "<table>",
                Tag::TableHead => "<thead><tr>",
                Tag::TableRow => "<tr>",
                Tag::TableCell => "<td>",
                _ => "",
            },
            Event::End(tag) => match tag {
                TagEnd::Heading(level) => {
                    output.push_str(&format!("</{level}>"));
                    continue;
                }
                TagEnd::BlockQuote(_) => "</blockquote>",
                TagEnd::Paragraph => "</p>",
                TagEnd::CodeBlock => "</code></pre>",
                TagEnd::List(true) => "</ol>",
                TagEnd::List(false) => "</ul>",
                TagEnd::Item => "</li>",
                TagEnd::Strong => "</strong>",
                TagEnd::Emphasis => "</em>",
                TagEnd::Strikethrough => "</del>",
                TagEnd::Table => "</table>",
                TagEnd::TableHead => "</tr></thead>",
                TagEnd::TableRow => "</tr>",
                TagEnd::TableCell => "</td>",
                _ => "",
            },
            Event::Code(s) => {
                output.push_str(&format!("<code>{}</code>", escaped(&s)));
                continue;
            }
            Event::InlineHtml(s) | Event::Html(s) if s.trim_start().starts_with("<!--") => "",
            Event::InlineHtml(s) | Event::Html(s) | Event::Text(s) => {
                output.push_str(&escaped(&s));
                continue;
            }
            Event::TaskListMarker(true) => "☑ ",
            Event::TaskListMarker(false) => "☐ ",
            Event::Rule => "<hr>",
            Event::HardBreak => "<br>",
            Event::SoftBreak => "\n",
            _ => "",
        };
        output.push_str(snippet);
    }
    output.push_str("</body></html>");
    output
}
