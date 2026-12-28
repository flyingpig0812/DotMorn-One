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

mod batch;
mod formatting;
mod inbox;
mod ordering;
mod parser;
pub use formatting::format_line;
use formatting::*;
use ordering::*;
pub use parser::extract;

#[cfg(test)]
mod tests;
