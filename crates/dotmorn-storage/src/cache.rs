use super::*;
const VERSION: i64 = 2;
const FILE: &str = "content.sqlite";
const OWNED: &str = "content.sqlite.managed";
const SUFFIXES: [&str; 4] = ["", "-wal", "-shm", "-journal"];
// FTS normally returns consecutive positive AUTOINCREMENT ids. Keep a bounded
// 128 KiB window relative to the first hit; gaps, older ids and the second
// overflow scan are exact even when a vault has been edited for years.
#[derive(Default)]
pub struct RowHits {
    first: Option<i64>,
    bits: Vec<u64>,
    sparse: HashSet<i64>,
}

impl RowHits {
    fn offset(&self, id: i64) -> Option<usize> {
        let n = id.checked_sub(self.first?)?;
        (0..1_048_576).contains(&n).then_some(n as usize)
    }
    fn insert(&mut self, id: i64) {
        self.first.get_or_insert(id);
        if let Some(index) = self.offset(id) {
            let slot = index / 64;
            if slot >= self.bits.len() {
                self.bits.resize(slot + 1, 0);
            }
            self.bits[slot] |= 1 << (index % 64);
        } else {
            self.sparse.insert(id);
        }
    }
    pub fn contains(&self, id: &i64) -> bool {
        match self.offset(*id) {
            Some(index) => self
                .bits
                .get(index / 64)
                .is_some_and(|w| w & (1 << (index % 64)) != 0),
            None => self.sparse.contains(id),
        }
    }
}

#[cfg(test)]
#[test]
fn dense_and_sparse_row_ids_are_exact() {
    let mut hits = RowHits::default();
    let base = 123_456_789;
    assert!(!hits.contains(&base));
    let ids = [
        base,
        base + 63,
        base + 64,
        base - 1,
        base + 1_048_575,
        base + 1_048_576,
        base,
        i64::MIN,
        i64::MAX,
    ];
    for id in ids {
        hits.insert(id);
    }
    for id in ids {
        assert!(hits.contains(&id));
    }
    for missing in [base - 2, base + 1, base + 62, base + 65, base + 1_048_577] {
        assert!(!hits.contains(&missing));
    }
    assert!(hits.bits.len() <= 16_384);
}

pub struct Cache {
    db: Connection,
    created: bool,
    pub path: PathBuf,
}
pub struct Row<'a> {
    pub path: &'a str,
    pub stamp: &'a str,
    pub facts: String,
    pub body: String,
}
pub fn dir(v: &Vault) -> PathBuf {
    v.profile.join("index-rust").join(&v.key)
}
fn validate(folder: &Path) -> Result<()> {
    ensure!(
        plain(&fs::symlink_metadata(folder)?) && dunce::canonicalize(folder)? == folder,
        "索引目录不安全"
    );
    for s in SUFFIXES {
        let f = folder.join(format!("{FILE}{s}"));
        if f.try_exists()? {
            let m = fs::symlink_metadata(f)?;
            ensure!(plain(&m) && m.is_file(), "索引目录异常")
        }
    }
    Ok(())
}
fn owned(p: &Path) -> bool {
    let mark = p.join(OWNED);
    p.file_name().and_then(|s| s.to_str()).is_some_and(|key| {
        key.len() == 64
            && key.bytes().all(|b| b.is_ascii_hexdigit())
            && validate(p).is_ok()
            && fs::symlink_metadata(&mark).is_ok_and(|m| plain(&m))
            && limited(&mark, 96).ok().as_deref() == Some(key.as_bytes())
    })
}
pub fn size(p: &Path) -> u64 {
    SUFFIXES
        .iter()
        .filter_map(|s| {
            p.join(format!("{FILE}{s}"))
                .metadata()
                .ok()
                .map(|m| m.len())
        })
        .sum()
}
pub fn orphans(profile: &Path, live: &HashSet<String>) -> Result<Vec<serde_json::Value>> {
    let data = vault::checked_dir(profile, "index-rust")?;
    let mut out = vec![];
    for item in fs::read_dir(data)? {
        let p = item?.path();
        let key = p.file_name().unwrap().to_string_lossy();
        if !live.contains(key.as_ref()) && owned(&p) {
            out.push(serde_json::json!({"id":key,"bytes":size(&p)}))
        }
    }
    Ok(out)
}
pub fn clear(v: &Vault) -> Result<()> {
    let p = dir(v);
    if !p.try_exists()? {
        return Ok(());
    }
    ensure!(owned(&p), "目录不是受管缓存，已保留");
    for suffix in SUFFIXES {
        let file = p.join(format!("{FILE}{suffix}"));
        if file.try_exists()? {
            fs::remove_file(file)?
        }
    }
    fs::remove_file(p.join(OWNED))?;
    Ok(())
}
impl Cache {
    pub fn open(v: &Vault) -> Result<Self> {
        let folder = v.area("index-rust")?;
        validate(&folder)?;
        let path = folder.join(FILE);
        let mark = folder.join(OWNED);
        if path.try_exists()? || mark.try_exists()? {
            ensure!(owned(&folder), "已有文件未标记，跳过以防止覆盖")
        } else {
            let mut marker = fs::File::create_new(&mark)?;
            marker.write_all(v.key.as_bytes())?;
            marker.sync_all()?;
        }
        let mut db = Connection::open(&path)?;
        db.busy_timeout(Duration::from_millis(900))?;
        let version: i64 = db.pragma_query_value(None, "user_version", |row| row.get(0))?;
        ensure!(
            version == 0 || version == VERSION,
            "索引版本未知，保留现有文件"
        );
        ensure!(
            db.query_row("PRAGMA quick_check(1)", [], |r| r.get::<_, String>(0))? == "ok",
            "索引完整性检查未通过"
        );
        if version == 0 {
            let n: i64 = db.query_row(
                "SELECT count(*) FROM sqlite_master WHERE name NOT LIKE 'sqlite_%'",
                [],
                |r| r.get(0),
            )?;
            ensure!(n == 0, "已有数据结构未识别");
        }
        db.execute_batch(
            "PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA cache_size=-8192;",
        )?;
        if version == 0 {
            let tx = db.transaction()?;
            tx.execute_batch(include_str!("search.sql"))?;
            tx.pragma_update(None, "user_version", VERSION)?;
            tx.commit()?;
        }
        db.prepare("SELECT path,stamp,facts,body FROM docs LIMIT 0")?;
        db.prepare("SELECT rowid FROM terms WHERE terms MATCH ?1 LIMIT 0")?;
        Ok(Self {
            db,
            path,
            created: version == 0,
        })
    }

    /// True only for the connection that initialized a new, empty schema.
    pub fn newly_created(&self) -> bool {
        self.created
    }
    pub fn get(&self, path: &str, stamp: &str) -> Result<Option<(i64, String)>> {
        Ok(self
            .db
            .prepare_cached("SELECT id,facts FROM docs WHERE path=?1 AND stamp=?2")?
            .query_row([path, stamp], |r| Ok((r.get(0)?, r.get(1)?)))
            .optional()?)
    }
    pub fn save(&mut self, rows: &[Row]) -> Result<Vec<i64>> {
        if rows.is_empty() {
            return Ok(Vec::new());
        }
        let tx = self.db.transaction()?;
        let mut ids = Vec::with_capacity(rows.len());
        {
            let mut remove = tx.prepare_cached("DELETE FROM docs WHERE path=?1")?;
            let mut put = tx.prepare_cached(
                "INSERT INTO docs(path,stamp,facts,body) VALUES (?1,?2,?3,?4) RETURNING id",
            )?;
            let mut add =
                tx.prepare_cached("INSERT INTO short_terms(rowid,keys) VALUES (?1,?2)")?;
            for r in rows {
                remove.execute([r.path])?;
                let id = put.query_row(params![r.path, r.stamp, r.facts, r.body], |row| {
                    row.get::<_, i64>(0)
                })?;
                add.execute(params![id, short_keys(&r.body)])?;
                ids.push(id);
            }
        }
        tx.commit()?;
        Ok(ids)
    }
    pub fn prune(&mut self, seen: &HashSet<String>, active: impl Fn() -> bool) -> Result<()> {
        let stale = {
            let mut stmt = self.db.prepare("SELECT path FROM docs")?;
            let mut paths = vec![];
            let mut rows = stmt.query([])?;
            while let Some(row) = rows.next()? {
                let p: String = row.get(0)?;
                if !seen.contains(&p) {
                    paths.push(p)
                }
            }
            paths
        };
        for batch in stale.chunks(250) {
            if !active() {
                break;
            }
            let tx = self.db.transaction()?;
            {
                let mut s = tx.prepare("DELETE FROM docs WHERE path=?1")?;
                for p in batch {
                    s.execute([p])?;
                }
            }
            tx.commit()?;
        }
        Ok(())
    }
    /// A read-only handle lets typing continue while the writer commits another batch.
    pub fn matches(v: &Vault, term: &str, cancel: impl Fn() -> bool) -> Result<RowHits> {
        let p = dir(v);
        ensure!(owned(&p), "索引未就绪");
        let db = Connection::open_with_flags(p.join(FILE), OpenFlags::SQLITE_OPEN_READ_ONLY)?;
        db.busy_timeout(Duration::from_millis(150))?;
        let long = term.chars().take(3).count() == 3;
        let plain = long && term.contains('\0');
        let mut stmt=db.prepare(if plain{"SELECT id FROM docs WHERE instr(body,?1)>0"}
            else if long{"SELECT rowid FROM terms WHERE terms MATCH ?1"}
            else{"SELECT rowid FROM short_terms WHERE short_terms MATCH ?1 UNION ALL
                  SELECT d.id FROM short_terms s JOIN docs d ON d.id=s.rowid WHERE short_terms MATCH 'overflow' AND instr(d.body,?2)>0"})?;
        let q = if plain {
            term.to_string()
        } else if long {
            format!("\"{}\"", term.replace('"', "\"\""))
        } else {
            let mut chars = term.chars();
            let first = chars.next().unwrap() as u64;
            let k = if let Some(next) = chars.next() {
                ((first + 1) << 21) | next as u64
            } else {
                first
            };
            format!("k{k:x}")
        };
        let mut rows = if long {
            stmt.query([q])?
        } else {
            stmt.query(params![q, term])?
        };
        let mut result = RowHits::default();
        while let Some(row) = rows.next()? {
            ensure!(!cancel(), "检索已取消");
            result.insert(row.get(0)?);
        }
        Ok(result)
    }
}
/// Exact Unicode scalar values and pairs. Bound per-document overhead for very
/// diverse text and fall back to instr only on those exceptional documents.
fn short_keys(text: &str) -> String {
    use std::fmt::Write;
    let mut keys = HashSet::new();
    let mut prev = None;
    let mut repeat = false;
    for c in text.chars() {
        let n = c as u64;
        if repeat && prev == Some(n) {
            continue;
        }
        keys.insert(n);
        if let Some(p) = prev {
            keys.insert(((p + 1) << 21) | n);
        }
        repeat = prev == Some(n);
        prev = Some(n);
        if keys.len() > 8192 {
            return "overflow".into();
        }
    }
    let mut tokens = String::with_capacity(keys.len() * 8);
    for k in keys {
        write!(tokens, "k{k:x} ").unwrap();
    }
    tokens
}
