use super::*;
use unicode_normalization::UnicodeNormalization;
pub fn fold(s: &str) -> String {
    if s.is_ascii() {
        return s.to_ascii_lowercase();
    }
    if unicode_normalization::is_nfkc_quick(s.chars()) == unicode_normalization::IsNormalized::Yes {
        return s.to_lowercase();
    }
    s.nfkc().collect::<String>().to_lowercase()
}
#[derive(Serialize, Deserialize, Clone, Debug, Default)]
pub struct Facts {
    pub revision: String,
    pub inbox: bool,
    pub tags: Vec<String>,
    pub links: Vec<V>,
    pub tasks: Vec<V>,
    pub properties: V,
}
pub struct Doc {
    pub path: String,
    pub title: String,
    pub stamp: String,
    pub rowid: i64,
    pub facts: Facts,
    pub text: Option<String>,
    pub modified: u64,
    pub key: String,
    pub title_key: String,
}
impl Doc {
    pub fn stamp(file: &std::path::Path) -> Result<(String, u64)> {
        let (stamp, modified, _) = Self::metadata(file)?;
        Ok((stamp, modified))
    }
    pub(crate) fn metadata(file: &std::path::Path) -> Result<(String, u64, usize)> {
        let m = std::fs::symlink_metadata(file)?;
        ensure!(
            vault::plain(&m) && m.is_file() && m.len() <= vault::NOTE_LIMIT as u64,
            "不支持的文件或文件过大"
        );
        let ns = m
            .modified()?
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap_or_default()
            .as_nanos();
        let created = m.created().map(vault::millis).unwrap_or_default();
        Ok((
            format!("t2:{}:{ns}:{created}", m.len()),
            (ns / 1_000_000) as u64,
            m.len() as usize,
        ))
    }
    pub fn new(
        path: &str,
        stamp: String,
        modified: u64,
        facts: Facts,
        text: Option<String>,
    ) -> Self {
        let title = vault::stem(path).to_string();
        Self {
            path: path.into(),
            stamp,
            rowid: 0,
            modified,
            facts,
            text,
            key: fold(path),
            title_key: fold(&title),
            title,
        }
    }
    pub fn parse(path: &str, n: &vault::Note) -> Facts {
        let (tags, links) = vault::markdown::references(&n.text);
        let tasks = vault::tasks::extract(&n.text)
            .into_iter()
            .map(|t| json!(t))
            .collect();
        Facts {
            revision: n.revision.clone(),
            inbox: vault::is_inbox(path, &n.text),
            tags,
            links,
            tasks,
            properties: vault::properties::extract(&n.text),
        }
    }
    pub fn hydrate<'a>(&'a self, v: &Vault) -> Result<std::borrow::Cow<'a, str>> {
        if let Some(text) = &self.text {
            return Ok(std::borrow::Cow::Borrowed(text));
        }
        let n = v.required(&self.path)?;
        ensure!(n.revision == self.facts.revision, "文件已变化");
        Ok(std::borrow::Cow::Owned(n.text))
    }
    pub fn choice(&self) -> V {
        json!({"title":self.title,"path":self.path})
    }
}
#[derive(Default)]
pub struct Catalog {
    pub docs: RwLock<HashMap<String, Arc<Doc>>>,
    pub revision: AtomicU64,
    pub search: AtomicU64,
    pub state: Mutex<Option<(u64, V)>>,
}
impl Catalog {
    pub fn all(&self) -> Vec<Arc<Doc>> {
        let mut docs: Vec<_> = read(&self.docs).values().cloned().collect();
        docs.sort_unstable_by(|a, b| a.path.cmp(&b.path));
        docs
    }
    pub fn changed(&self) {
        self.revision.fetch_add(1, Ordering::SeqCst);
    }
    pub fn info(&self, v: &Vault, indexing: bool, skipped: usize) -> V {
        let rev = self.revision.load(Ordering::Acquire);
        let mut cached = lock(&self.state);
        if cached.as_ref().is_none_or(|(stamp, _)| *stamp != rev) {
            let mut tags = HashMap::new();
            let (mut inbox, mut active) = (0, 0);
            for d in read(&self.docs).values() {
                if !d.facts.inbox {
                    for tag in &d.facts.tags {
                        tags.entry(tag.to_lowercase())
                            .or_insert_with(|| (tag.clone(), 0usize))
                            .1 += 1
                    }
                }
                let count = d
                    .facts
                    .tasks
                    .iter()
                    .filter(|x| x["completed"] == false)
                    .count();
                active += count;
                if d.facts.inbox {
                    inbox += count;
                }
            }
            let mut tags: Vec<_> = tags.into_values().collect();
            tags.sort_by(|(k, a), (l, b)| b.cmp(a).then(k.cmp(l)));
            *cached = Some((
                rev,
                json!({"revision":rev,"root":v.root,"activeTaskCount":active,"inboxTaskCount":inbox,
                "tags":tags.into_iter().map(|(tag,count)|json!({"tag":tag,"count":count})).collect::<Vec<_>>()}),
            ));
        }
        let mut value = cached.as_ref().unwrap().1.clone();
        value["indexing"] = json!(indexing);
        value["skipped"] = json!(skipped);
        value
    }
    pub fn query(&self, v: &Vault, input: &[V], persistent: bool, interactive: bool) -> Result<V> {
        let arg = |i| input.get(i).and_then(V::as_str).unwrap_or_default();
        let query = fold(arg(0).trim());
        ensure!(query.len() <= 8192, "搜索内容过长");
        let filters = arg(1).nfc().collect::<String>().to_lowercase();
        let tags: Vec<_> = filters
            .split(|c: char| c.is_whitespace() || matches!(c, '#' | ',' | '，'))
            .filter(|s| !s.is_empty())
            .collect();
        let dir = fold(arg(3).trim())
            .replace('\\', "/")
            .trim_end_matches('/')
            .to_owned();
        let limit = input
            .get(4)
            .and_then(V::as_u64)
            .unwrap_or(80)
            .clamp(1, 100000) as usize;
        let k = if interactive {
            self.search.fetch_add(1, Ordering::AcqRel) + 1
        } else {
            0
        };
        let cancel = || interactive && k != self.search.load(Ordering::Acquire);
        let body = arg(2) != "标题" && arg(2) != "路径";
        let started = Instant::now();
        let use_fts = persistent && !query.is_empty() && body;
        let hits = if use_fts {
            cache::Cache::matches(v, &query, cancel).ok()
        } else {
            None
        };
        ensure!(!cancel(), "取消");
        let located = Instant::now();
        let mut total = 0usize;
        let mut matched = vec![];
        let mut cut: Option<(Arc<Doc>, u8)> = None;
        let order = arg(5);
        let compare = |a: &Doc, x: u8, b: &Doc, y: u8| {
            (match order {
                "修改时间" => b.modified.cmp(&a.modified),
                "名称" | "路径" | "目录" => std::cmp::Ordering::Equal,
                _ => x.cmp(&y),
            })
            .then_with(|| a.key.cmp(&b.key))
            .then_with(|| a.path.cmp(&b.path))
        };
        let cmp = |(a, x): &(Arc<Doc>, u8), (b, y): &(Arc<Doc>, u8)| compare(a, *x, b, *y);
        let mut consider = |d: &Arc<Doc>| -> Result<()> {
            ensure!(!cancel(), "取消");
            if d.facts.inbox
                || (!dir.is_empty()
                    && !d.key.strip_prefix(&dir).is_some_and(|s| s.starts_with('/')))
                || !tags
                    .iter()
                    .all(|t| d.facts.tags.iter().any(|x| x.to_lowercase() == *t))
            {
                return Ok(());
            }
            let contains = || {
                if d.text.is_none() {
                    if let Some(set) = &hits {
                        return set.contains(&d.rowid);
                    }
                }
                d.hydrate(v).is_ok_and(|s| fold(&s).contains(&query))
            };
            let score = if query.is_empty() {
                0
            } else if arg(2) == "正文" {
                if contains() {
                    4
                } else {
                    return Ok(());
                }
            } else if arg(2) == "路径" {
                if d.key.contains(&query) {
                    3
                } else {
                    return Ok(());
                }
            } else if d.title_key == query {
                0
            } else if d.title_key.starts_with(&query) {
                1
            } else if d.title_key.contains(&query) {
                2
            } else if arg(2) == "标题" {
                return Ok(());
            } else if d.key.contains(&query) {
                3
            } else if contains() {
                4
            } else {
                return Ok(());
            };
            total += 1;
            // Keep at most two pages. Count every hit, even if it cannot
            // improve the previous cutoff. Avoid an Arc clone for those rows.
            if cut
                .as_ref()
                .is_none_or(|(other, y)| compare(d, score, other, *y).is_lt())
            {
                matched.push((Arc::clone(d), score));
                if matched.len() == limit * 2 {
                    matched.select_nth_unstable_by(limit, cmp);
                    cut = Some(matched[limit].clone());
                    matched.truncate(limit);
                }
            }
            Ok(())
        };
        let mut pending = vec![];
        {
            let docs = read(&self.docs);
            for d in docs.values() {
                ensure!(!cancel(), "取消");
                // FTS lookups and path/metadata checks need no I/O. Resident
                // edits, normalization and the file fallback run off-lock.
                if body && !query.is_empty() && (hits.is_none() || d.text.is_some()) {
                    pending.push(Arc::clone(d));
                } else {
                    consider(d)?;
                }
            }
        }
        for d in pending {
            consider(&d)?;
        }
        if matched.len() > limit {
            matched.select_nth_unstable_by(limit, cmp);
            matched.truncate(limit);
        }
        matched.sort_unstable_by(cmp);
        let ranked = Instant::now();
        // Assign files individually. One cold directory or slow file must
        // not stall every later result in a statically partitioned page.
        // Small notes may use the same eight-reader ceiling as the indexer;
        // fall back to two for large files or unknown stamp versions.
        let workers = if !cfg!(any(target_os = "android", target_os = "ios"))
            && matched.len() >= 16
            && hits.is_some()
        {
            let small = matched.iter().all(|(d, _)| {
                d.stamp
                    .strip_prefix("t2:")
                    .and_then(|s| s.split_once(':'))
                    .and_then(|(size, _)| size.parse::<usize>().ok())
                    .is_some_and(|n| n <= 128 * 1024)
            });
            thread::available_parallelism()
                .map(usize::from)
                .unwrap_or(1)
                .min(if small { 8 } else { 2 })
                .min(matched.len() / 4)
        } else {
            1
        };
        let next = std::sync::atomic::AtomicUsize::new(0);
        let snippets = || -> Result<Vec<(usize, V)>> {
            let mut items = Vec::with_capacity(matched.len().div_ceil(workers));
            loop {
                let i = next.fetch_add(1, Ordering::Relaxed);
                let Some((d, score)) = matched.get(i) else {
                    break;
                };
                ensure!(!cancel(), "取消");
                let Ok(text) = d.hydrate(v) else { continue };
                let normalized = fold(&text);
                let index = normalized.find(&query).unwrap_or(0);
                let start = normalized[..index].chars().count().saturating_sub(28);
                let brief = text.chars().skip(start).take(120).collect::<String>();
                let suffix = if text.chars().nth(start + 120).is_some() {
                    "…"
                } else {
                    ""
                };
                let prefix = if start > 0 { "…" } else { "" };
                let snippet = format!(
                    "{prefix}{}{suffix}",
                    brief.split_whitespace().collect::<Vec<_>>().join(" ")
                );
                let mut item = d.choice();
                item["snippet"] = json!(snippet);
                if *score == 4 {
                    item["line"] =
                        json!(normalized[..index].bytes().filter(|c| *c == b'\n').count() + 1)
                }
                items.push((i, item))
            }
            Ok(items)
        };
        let items = if workers == 1 {
            snippets()?
                .into_iter()
                .map(|(_, item)| item)
                .collect::<Vec<_>>()
        } else {
            // A failed spawn simply leaves more work for the calling thread.
            // Join all readers before publishing, keeping exact rank order.
            thread::scope(|scope| -> Result<Vec<V>> {
                let mut tasks = vec![];
                for _ in 1..workers {
                    if let Ok(task) = thread::Builder::new()
                        .name("search-snippet".into())
                        .spawn_scoped(scope, &snippets)
                    {
                        tasks.push(task);
                    }
                }
                let mut result = vec![V::Null; matched.len()];
                for (i, item) in snippets()? {
                    result[i] = item;
                }
                for task in tasks {
                    for (i, item) in task.join().map_err(|_| anyhow!("摘要读取线程异常"))??
                    {
                        result[i] = item;
                    }
                }
                result.retain(|item| !item.is_null());
                Ok(result)
            })?
        };
        ensure!(!cancel(), "取消");
        let mut result = json!({"items":items,"total":total});
        if input
            .get(6)
            .and_then(|o| o.get("timing"))
            .and_then(V::as_bool)
            == Some(true)
        {
            result["timing"] = json!({
                "backend": if hits.is_some() {"fts"} else if use_fts {"fallback"} else {"memory"},
                "lookupUs": located.duration_since(started).as_micros(),
                "rankUs": ranked.duration_since(located).as_micros(),
                "snippetUs": ranked.elapsed().as_micros(),
                "workers": workers,
            });
        }
        Ok(result)
    }
}
