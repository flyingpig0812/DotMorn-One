//! Only resolve files already enumerated by the authorised vault; never dereference links as URLs.
use super::*;
use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};
use unicode_normalization::UnicodeNormalization;
fn fold(s: &str) -> String {
    s.nfc().collect::<String>().to_lowercase()
}
fn family(s: &str) -> u8 {
    match ext(s).as_str() {
        "md" => 0,
        "canvas" | "base" => 1,
        _ => 2,
    }
}
pub(crate) fn split(link: &str) -> (&str, &str) {
    link.split_at(link.find(['#', '?']).unwrap_or(link.len()))
}

pub(crate) struct Targets<'a> {
    all: HashMap<String, Vec<&'a str>>,
    names: HashMap<String, Vec<&'a str>>,
}
impl<'a> Targets<'a> {
    pub fn new(files: &'a [String]) -> Self {
        let mut t = Targets {
            all: HashMap::new(),
            names: HashMap::new(),
        };
        for p in files {
            t.all.entry(fold(p)).or_default().push(p);
            t.names.entry(fold(filename(p))).or_default().push(p);
            if ext(p) == "md" {
                t.all.entry(fold(&p[..p.len() - 3])).or_default().push(p);
                t.names.entry(fold(stem(p))).or_default().push(p);
            }
        }
        t
    }
    pub fn resolve(&self, file: &str, target: &str, wiki: bool) -> Vec<&'a str> {
        if wiki {
            let map = if target.contains('/') {
                &self.all
            } else {
                &self.names
            };
            map.get(&fold(target.strip_prefix("./").unwrap_or(target)))
                .cloned()
                .unwrap_or_default()
        } else if let Ok(p) = files::resolve_link(file, target) {
            self.all
                .get(&fold(&p))
                .into_iter()
                .flatten()
                .copied()
                .filter(|f| fold(f) == fold(&p))
                .collect()
        } else {
            vec![]
        }
    }
}
struct Broken {
    issue: V,
    span: Option<std::ops::Range<usize>>,
    card: Option<(usize, &'static str)>,
    suffix: String,
}
fn hash(path: &Path) -> Result<Vec<u8>> {
    let mut file = File::open(path)?;
    let mut sha = Sha256::new();
    let mut buf = [0; 65536];
    loop {
        let n = file.read(&mut buf)?;
        if n == 0 {
            break;
        }
        sha.update(&buf[..n]);
    }
    Ok(sha.finalize().to_vec())
}

impl Vault {
    pub fn catalog(&self, deep: bool, check: impl Fn() -> Result<()>) -> Result<V> {
        let mut paths = self.files()?;
        paths.sort();
        let mut files = BTreeMap::new();
        let mut uncertain = BTreeSet::new();
        let mut sets: HashMap<(u8, u64), Vec<&str>> = HashMap::new();
        for f in &paths {
            check()?;
            if self.protect(f).is_err() {
                continue;
            }
            let mut row = json!({"path":f,"refs":[],"modified":0,"size":0});
            if let Ok(meta) = self.resolve(f).and_then(|p| Ok(p.metadata()?)) {
                row["size"] = json!(meta.len());
                row["modified"] = json!(meta.modified().map(millis).unwrap_or_default());
                if deep {
                    sets.entry((family(f), meta.len())).or_default().push(f)
                }
            } else {
                row["issue"] = json!("不可读取");
                uncertain.insert(f.clone());
            }
            files.insert(f.as_str(), row);
        }
        if deep {
            let t = Targets::new(&paths);
            for f in &paths {
                check()?;
                if family(f) == 2 || ext(f) == "base" {
                    continue;
                }
                let Ok(note) = self.required(f) else {
                    uncertain.insert(f.clone());
                    continue;
                };
                let mut record = |target: Option<&str>, source: V| {
                    if let Some(row) = target.and_then(|p| files.get_mut(p)) {
                        row["refs"].as_array_mut().unwrap().push(source)
                    } else {
                        uncertain.insert(f.clone());
                    }
                };
                if ext(f) == "canvas" {
                    let Ok(doc) =
                        serde_json::from_str::<V>(note.text.trim_start_matches('\u{feff}'))
                    else {
                        uncertain.insert(f.clone());
                        continue;
                    };
                    for node in doc["nodes"].as_array().into_iter().flatten() {
                        for k in ["file", "background"] {
                            if let Some(path) = node[k].as_str() {
                                record(Some(path), json!({"file":f,"card":node["id"]}))
                            }
                        }
                        if node["text"].as_str().is_some_and(|s| s.contains("![")) {
                            record(None, V::Null)
                        }
                    }
                } else {
                    for r in markdown::file_references(&note.text) {
                        let (raw, _) = split(&r.target);
                        if raw.is_empty() || (!r.wiki && files::resolve_link(f, raw).is_err()) {
                            continue;
                        }
                        let choices = t.resolve(f, raw, r.wiki);
                        if choices.len() == 1 {
                            record(Some(choices[0]), json!({"file":f,"line":r.line}))
                        } else if !ext(raw).is_empty() && family(raw) == 2 {
                            record(None, V::Null)
                        }
                    }
                }
            }
            for group in sets.into_values().filter(|g| g.len() > 1) {
                let mut same: HashMap<Vec<u8>, Vec<&str>> = HashMap::new();
                for f in group {
                    check()?;
                    match self.resolve(f).and_then(|p| hash(&p)) {
                        Ok(id) => same.entry(id).or_default().push(f),
                        Err(_) => {
                            files.get_mut(f).unwrap()["issue"] = json!("内容无法核对");
                            uncertain.insert(f.to_owned());
                        }
                    }
                }
                for matches in same.into_values().filter(|g| g.len() > 1) {
                    for f in &matches {
                        files.get_mut(f).unwrap()["same"] = json!(matches)
                    }
                }
            }
        }
        Ok(json!({"files":files.into_values().collect::<Vec<_>>(),"uncertain":uncertain}))
    }

    pub fn links(&self, apply: Option<(&str, &[V])>, check: impl Fn() -> Result<()>) -> Result<V> {
        let mut paths = self.files()?;
        paths.sort();
        let targets = Targets::new(&paths);
        let all: HashSet<_> = paths.iter().map(String::as_str).collect();
        let mut versions = BTreeMap::new();
        let mut items = vec![];
        for f in &paths {
            check()?;
            if !matches!(ext(f).as_str(), "md" | "canvas") {
                continue;
            }
            let Ok(note) = self.required(f) else { continue };
            if is_inbox(f, &note.text) {
                continue;
            }
            versions.insert(f.as_str(), note.revision);
            let mut add = |name: &str,
                           line: Option<usize>,
                           kind: &str,
                           span: Option<std::ops::Range<usize>>,
                           card: Option<(usize, &'static str)>| {
                let (short, suffix) = if card.is_some() {
                    (name, "")
                } else {
                    split(name)
                };
                if short.is_empty() || kind == "relative" && files::resolve_link(f, short).is_err()
                {
                    return;
                }
                let mut choices = if card.is_some() {
                    if all.contains(short) {
                        return;
                    } else {
                        vec![]
                    }
                } else {
                    targets.resolve(f, short, kind == "wiki")
                };
                if choices.len() == 1 {
                    return;
                }
                let reason = if choices.len() > 1 {
                    "存在多个同名文件，链接不唯一"
                } else {
                    "找不到引用目标"
                };
                if choices.is_empty() {
                    let wanted = fold(stem(short));
                    choices = paths
                        .iter()
                        .filter(|p| {
                            !template(p)
                                && !INBOXES.contains(&p.as_str())
                                && (kind != "wiki" || ext(p) == "md" || ext(p) == ext(short))
                                && (fold(stem(p)).contains(&wanted)
                                    || wanted.contains(&fold(stem(p))))
                        })
                        .take(12)
                        .map(String::as_str)
                        .collect();
                }
                let id = revision(format!("{kind}:{f}:{span:?}:{card:?}:{name}").as_bytes());
                let mut issue = json!({"id":id,"path":f,"kind":kind,"rawTarget":name,"reason":reason,"candidates":choices});
                if let Some(n) = line {
                    issue["line"] = json!(n)
                }
                items.push(Broken {
                    issue,
                    span,
                    card,
                    suffix: suffix.into(),
                });
            };
            if ext(f) == "canvas" {
                let Ok(doc) = serde_json::from_str::<V>(note.text.trim_start_matches('\u{feff}'))
                else {
                    continue;
                };
                for (i, card) in doc["nodes"].as_array().into_iter().flatten().enumerate() {
                    for k in ["file", "background"] {
                        if let Some(old) = card[k].as_str() {
                            add(old, None, "canvas", None, Some((i, k)))
                        }
                    }
                }
            } else {
                for r in markdown::file_references(&note.text) {
                    add(
                        &r.target,
                        Some(r.line),
                        if r.wiki { "wiki" } else { "relative" },
                        Some(r.span),
                        None,
                    )
                }
            }
        }
        let fingerprint = revision(&serde_json::to_vec(&(&paths, &versions))?);
        let Some((expected, actions)) = apply else {
            return Ok(
                json!({"root":self.root,"fingerprint":fingerprint,"items":items.into_iter().map(|i|i.issue).collect::<Vec<_>>()}),
            );
        };
        ensure!((1..=500).contains(&actions.len()), "请选择 1 至 500 条断链");
        if expected != fingerprint {
            return Ok(
                json!({"ok":false,"fixed":0,"skipped":actions.len(),"affected":[],"conflicts":[]}),
            );
        }
        let mut issues: HashMap<_, _> = items
            .into_iter()
            .map(|i| (i.issue["id"].as_str().unwrap().to_owned(), i))
            .collect();
        let mut groups = BTreeMap::new();
        let mut skipped = 0;
        for fix in actions {
            let Some(target) = fix["target"]
                .as_str()
                .filter(|t| all.contains(t) && !INBOXES.contains(t))
            else {
                skipped += 1;
                continue;
            };
            let Some(item) = issues.remove(fix["id"].as_str().unwrap_or_default()) else {
                skipped += 1;
                continue;
            };
            if item.issue["kind"] == "wiki"
                && (template(target) || target.contains(['#', '|', '[', ']']))
            {
                skipped += 1;
                continue;
            }
            groups
                .entry(item.issue["path"].as_str().unwrap().to_owned())
                .or_insert_with(Vec::new)
                .push((item, target));
        }
        if !groups.is_empty() {
            self.snapshot(
                "引用修复",
                &groups.keys().map(String::as_str).collect::<Vec<_>>(),
                false,
            )?;
        }
        let mut conflicts = vec![];
        let mut affected = vec![];
        let mut fixed = 0;
        for (f, mut edits) in groups {
            check()?;
            self.protect(&f)?;
            let note = self.required(&f)?;
            if note.revision != versions[f.as_str()] {
                conflicts.push(f);
                continue;
            }
            let mut text = note.text;
            if ext(&f) == "canvas" {
                let bom = if text.starts_with('\u{feff}') {
                    "\u{feff}"
                } else {
                    ""
                };
                let mut doc = serde_json::from_str::<V>(&text[bom.len()..])?;
                for (item, target) in &edits {
                    let (idx, k) = item.card.unwrap();
                    doc["nodes"][idx][k] = json!(target)
                }
                text = format!("{bom}{}\n", serde_json::to_string_pretty(&doc)?);
            } else {
                edits.sort_by_key(|(b, _)| std::cmp::Reverse(b.span.as_ref().unwrap().start));
                for (item, target) in &edits {
                    let updated = if item.issue["kind"] == "wiki" {
                        let name = if ext(target) == "md" {
                            &target[..target.len() - 3]
                        } else {
                            target
                        };
                        if targets.resolve(&f, filename(name), true).len() == 1 {
                            filename(name).to_owned()
                        } else if target.contains('/') {
                            name.to_owned()
                        } else {
                            format!("./{name}")
                        }
                    } else {
                        files::encode(&files::relative(&f, target))
                    };
                    text.replace_range(item.span.clone().unwrap(), &(updated + &item.suffix));
                }
            }
            if self.replace(&f, &text, &note.revision).is_ok() {
                affected.push(f);
                fixed += edits.len()
            } else {
                conflicts.push(f)
            }
        }
        Ok(
            json!({"ok":conflicts.is_empty(),"fixed":fixed,"skipped":skipped,"affected":affected,"conflicts":conflicts}),
        )
    }
}
