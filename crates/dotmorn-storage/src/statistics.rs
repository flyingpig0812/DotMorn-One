//! The event log is durable application data, deliberately separate from search.
use super::*;
use anyhow::Context;
use chrono::Local;
use rusqlite::{params_from_iter, TransactionBehavior};
use serde_json::{json, Value as V};
use std::{
    collections::{BTreeMap, BTreeSet, HashMap, VecDeque},
    sync::{
        atomic::{AtomicBool, AtomicI64, Ordering},
        Arc, Mutex,
    },
};
use vault::{id, now, revision, tasks};

#[derive(Clone)]
pub struct Statistics {
    v: Vault,
    warning: Arc<AtomicBool>,
    last: Arc<AtomicI64>,
    db_lock: Arc<Mutex<()>>,
}
pub fn fact(t: &V) -> V {
    let mut entry = json!({"text":t["text"],"offset":t["offset"],"completed":t["completed"],"dueDate":t["dueDate"],
        "priority":t["priority"],"project":t["project"],"repeat":!t["recurrence"].is_null()||t["repeat"]==true});
    for key in ["completedDate", "externalId"] {
        if t[key].is_string() {
            entry[key] = t[key].clone()
        }
    }
    entry
}
fn facts(text: &str) -> Vec<V> {
    tasks::extract(text)
        .into_iter()
        .map(|v| fact(&json!(v)))
        .collect()
}
fn unique_file(p: &Path) -> Result<()> {
    let m = fs::symlink_metadata(p)?;
    ensure!(plain(&m) && m.is_file(), "统计文件不安全");
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        ensure!(m.nlink() == 1, "不接受硬链接");
    }
    Ok(())
}
pub fn open(dir: &Path) -> Result<Connection> {
    for suffix in ["", "-wal", "-shm", "-journal"] {
        let p = dir.join(format!("statistics.sqlite{suffix}"));
        match fs::symlink_metadata(&p) {
            Ok(_) => unique_file(&p)?,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
            Err(e) => return Err(e.into()),
        }
    }
    let mut db = Connection::open(dir.join("statistics.sqlite"))?;
    db.busy_timeout(Duration::from_secs(4))?;
    let version: i64 = db.pragma_query_value(None, "user_version", |row| row.get(0))?;
    ensure!(
        matches!(version, 0 | 1),
        "统计数据库版本不兼容，请保留原文件"
    );
    if version == 0 {
        let count: i64 = db.query_row("SELECT count(*) FROM sqlite_master", [], |r| r.get(0))?;
        ensure!(count == 0, "无法确认现有统计文件");
    }
    db.execute_batch("PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;")?;
    if version == 0 {
        let tx = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
        tx.execute_batch(include_str!("statistics.sql"))?;
        tx.pragma_update(None, "user_version", 1)?;
        tx.commit()?;
    }
    db.prepare("SELECT task,day,at,revoked,origin FROM events LIMIT 0")?;
    Ok(db)
}
impl Statistics {
    pub fn attach(v: &mut Vault) -> Self {
        let stats = Self {
            v: v.clone(),
            warning: Arc::default(),
            last: Arc::default(),
            db_lock: Arc::default(),
        };
        let this = stats.clone();
        v.hook = Some(Arc::new(move |file, old, text| {
            let empty = || Box::new(|_: bool| {}) as vault::Confirm;
            if vault::ext(file) != "md"
                || vault::template(file)
                || old == text
                || ![old, text]
                    .iter()
                    .any(|s| s.contains("[x]") || s.contains("[X]"))
            {
                return empty();
            }
            let before = facts(old);
            let after = facts(text);
            if before == after {
                return empty();
            }
            let item = this.change(
                file,
                &revision(text.as_bytes()),
                vault::is_inbox(file, text),
                before,
                after,
            );
            match this.stage(&item) {
                Ok(commit) => commit,
                Err(_) => {
                    this.warning.store(true, Ordering::Release);
                    empty()
                }
            }
        }));
        stats
    }
    fn change(&self, file: &str, rev: &str, inbox: bool, before: Vec<V>, after: Vec<V>) -> V {
        let local = Local::now();
        json!({"id":id(),"file":file,"time":local.timestamp_millis(),"day":local.date_naive().to_string(),
            "zone":-local.offset().local_minus_utc()/60,"revision":rev,"inbox":inbox,"before":before,"after":after})
    }
    fn stage(&self, item: &V) -> Result<vault::Confirm> {
        let dir = self.v.area("statistics")?;
        let when = now().max(self.last.load(Ordering::Acquire) + 1);
        self.last.store(when, Ordering::Release);
        let name = dir.join(format!("{}-{}.pending", when, item["id"].as_str().unwrap()));
        vault::atomic_json(&name, item)?;
        let warning = Arc::clone(&self.warning);
        Ok(Box::new(move |ok| {
            let result = if ok {
                fs::rename(&name, name.with_extension("ready"))
            } else {
                fs::remove_file(&name)
            };
            if result.is_err() {
                warning.store(true, Ordering::Release)
            }
        }))
    }
    pub fn moved(&self, file: &str, to: &str) {
        let mut c = self.change(file, "", false, vec![], vec![]);
        c["to"] = json!(to);
        match self.stage(&c) {
            Ok(commit) => commit(true),
            Err(_) => self.warning.store(true, Ordering::Release),
        }
    }
    fn drain(&self, dir: &Path, db: &mut Connection) -> Result<bool> {
        let mut warning = self.warning.load(Ordering::Acquire);
        let mut files = fs::read_dir(dir)?.collect::<std::io::Result<Vec<_>>>()?;
        files.sort_by_key(|e| e.file_name());
        for entry in files {
            let path = entry.path();
            let suffix = path.extension().and_then(|v| v.to_str()).unwrap_or("");
            if !matches!(suffix, "pending" | "ready") {
                continue;
            }
            let Some((stamp, ident)) = path
                .file_stem()
                .and_then(|s| s.to_str())
                .and_then(|s| s.split_once('-'))
            else {
                continue;
            };
            if stamp.parse::<u64>().is_err()
                || ident.len() != 36
                || !ident.bytes().all(|c| c.is_ascii_hexdigit() || c == b'-')
            {
                continue;
            }
            let run = (|| -> Result<bool> {
                unique_file(&path)?;
                let change = vault::strict_json(&path)?;
                ensure!(
                    change["id"] == ident
                        && change["after"].is_array()
                        && change["before"].is_array(),
                    "统计日志无效"
                );
                if suffix == "pending" {
                    let age = now() - vault::millis(path.metadata()?.modified()?) as i64;
                    if age < 10000 {
                        return Ok(true);
                    }
                    let name = change["file"].as_str().context("缺少来源")?;
                    if !self
                        .v
                        .read(name)?
                        .is_some_and(|n| change["revision"] == n.revision)
                    {
                        return Ok(false);
                    }
                }
                apply(db, &change)?;
                fs::remove_file(&path)?;
                Ok(true)
            })();
            match run {
                Ok(true) => {}
                Ok(false) => warning = true,
                Err(e)
                    if e.downcast_ref::<std::io::Error>()
                        .is_some_and(|e| e.kind() == std::io::ErrorKind::NotFound) => {}
                Err(_) => {
                    warning = true;
                    break;
                }
            }
        }
        Ok(warning)
    }
    pub fn flush(&self) -> Result<bool> {
        let _lock = self
            .db_lock
            .lock()
            .map_err(|_| anyhow::anyhow!("统计不可用"))?;
        let dir = self.v.area("statistics")?;
        let mut db = open(&dir)?;
        self.drain(&dir, &mut db)
    }
    pub fn report(&self, r: &V, files: &[Snapshot]) -> Result<V> {
        let _lock = self
            .db_lock
            .lock()
            .map_err(|_| anyhow::anyhow!("统计不可用"))?;
        let dir = self.v.area("statistics")?;
        let mut db = open(&dir)?;
        let warning = self.drain(&dir, &mut db)?;
        report(&mut db, r, files, warning)
    }
}
pub struct Snapshot {
    pub file: String,
    pub inbox: bool,
    pub tasks: Vec<V>,
}
fn identities(db: &Connection, file: &str) -> Result<Vec<V>> {
    let v: Option<String> = db
        .prepare_cached("SELECT data FROM identities WHERE file=?1")?
        .query_row([file], |r| r.get(0))
        .optional()?;
    let result: Vec<V> = serde_json::from_str(v.as_deref().unwrap_or("[]"))?;
    ensure!(
        result
            .iter()
            .all(|i| i["id"].is_string() && i["text"].is_string()),
        "统计标识损坏，已保留数据库"
    );
    Ok(result)
}
fn align<'a>(before: &'a [V], after: &[V]) -> Vec<Option<&'a V>> {
    let mut used = HashSet::new();
    let mut out = vec![None; after.len()];
    for round in 0..if before.len() == after.len() { 5 } else { 4 } {
        let key = |t: &V| match round {
            0 => t["externalId"].as_str().unwrap_or_default().to_string(),
            1 => json!([t["offset"], t["text"], t["project"]]).to_string(),
            2 => json!([t["text"], t["project"], t["dueDate"], t["completed"]]).to_string(),
            3 => t["text"].as_str().unwrap_or_default().to_string(),
            _ => t["offset"].to_string(),
        };
        let mut groups = HashMap::<String, VecDeque<&V>>::new();
        for old in before {
            if used.contains(&old["id"]) {
                continue;
            }
            let k = key(old);
            if !k.is_empty() {
                groups.entry(k).or_default().push_back(old)
            }
        }
        for (i, t) in after.iter().enumerate() {
            if out[i].is_some() {
                continue;
            }
            if let Some(item) = groups.get_mut(&key(t)).and_then(|q| q.pop_front()) {
                used.insert(item["id"].clone());
                out[i] = Some(item)
            }
        }
    }
    out
}
struct Time<'a> {
    at: i64,
    day: &'a str,
    zone: i64,
}
fn reconcile(
    db: &Connection,
    s: &Snapshot,
    when: Time,
    prior: Option<&[V]>,
    import_only: bool,
) -> Result<Vec<V>> {
    let saved = identities(db, &s.file)?;
    let marked;
    let baseline = if let Some(prior) = prior {
        marked = prior
            .iter()
            .zip(align(&saved, prior))
            .map(|(t, m)| {
                let mut value = t.clone();
                value["id"] = m.map(|t| t["id"].clone()).unwrap_or_else(|| json!(id()));
                value
            })
            .collect::<Vec<_>>();
        &marked
    } else {
        &saved
    };
    let matched = align(baseline, &s.tasks);
    let mut state = vec![];
    for (i, t) in s.tasks.iter().enumerate() {
        let old = matched[i];
        let uid = old
            .and_then(|m| m["id"].as_str())
            .map(String::from)
            .unwrap_or_else(id);
        if !import_only && t["completed"] == false && old.is_some_and(|o| o["completed"] == true) {
            let event: Option<String> = db
                .prepare_cached(
                    "UPDATE events SET revoked=?1 WHERE task=?2 AND revoked IS NULL RETURNING id",
                )?
                .query_row(params![when.at, uid], |row| row.get(0))
                .optional()?;
            if let Some(key) = event {
                db.execute(
                    "INSERT INTO reversals VALUES(?1,?2,?3)",
                    params![id(), key, when.at],
                )?;
            }
        }
        let changed = prior.is_some() && old.is_some_and(|o| o["completed"] == false);
        let dated = t["completedDate"]
            .as_str()
            .filter(|day| tasks::date(day).is_some() && *day <= when.day);
        if t["completed"] == true && (changed || dated.is_some()) {
            let imported = dated.filter(|_| !changed);
            let origin =
                imported.map(|d| json!([t["externalId"].as_str().unwrap_or(&uid), d]).to_string());
            db.prepare_cached("INSERT OR IGNORE INTO events(id,task,day,at,zone,title,project,due,priority,inbox,repeat,revoked,origin)
                VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,NULL,?12)")?
                .execute(params![id(),uid,imported.unwrap_or(when.day),if imported.is_some(){0}else{when.at},when.zone,t["text"].as_str(),
                    t["project"].as_str().unwrap_or(""),t["dueDate"].as_str(),t["priority"].as_str(),s.inbox,t["repeat"]==true,origin])?;
        }
        let mut next = if import_only { old.unwrap_or(t) } else { t }.clone();
        next["id"] = json!(uid);
        state.push(next);
    }
    if saved != state {
        db.prepare_cached("INSERT OR REPLACE INTO identities VALUES(?1,?2)")?
            .execute(params![s.file, serde_json::to_string(&state)?])?;
    }
    Ok(state)
}
fn apply(db: &mut Connection, c: &V) -> Result<()> {
    let tx = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let file = c["file"].as_str().context("缺少来源文件")?;
    if tx.execute(
        "INSERT OR IGNORE INTO applied VALUES(?1)",
        [c["id"].as_str().context("缺少变更标识")?],
    )? > 0
    {
        if let Some(to) = c["to"].as_str() {
            let files = tx
                .prepare("SELECT file FROM identities WHERE file=?1 OR instr(file,?1||'/')=1")?
                .query_map([file], |r| r.get::<_, String>(0))?
                .collect::<rusqlite::Result<Vec<_>>>()?;
            for from in files {
                tx.execute(
                    "UPDATE OR REPLACE identities SET file=?1 WHERE file=?2",
                    params![format!("{}{}", to, &from[file.len()..]), from],
                )?;
            }
        } else {
            let s = Snapshot {
                file: file.into(),
                inbox: c["inbox"] == true,
                tasks: c["after"].as_array().context("无效快照")?.clone(),
            };
            let when = Time {
                at: c["time"].as_i64().context("缺少完成时间")?,
                day: c["day"].as_str().context("缺少统计日期")?,
                zone: c["zone"].as_i64().unwrap_or(0),
            };
            ensure!(tasks::date(when.day).is_some(), "统计日期无效");
            reconcile(
                &tx,
                &s,
                when,
                Some(c["before"].as_array().context("缺少历史记录")?),
                false,
            )?;
        }
    }
    tx.commit()?;
    Ok(())
}

fn report(db: &mut Connection, r: &V, files: &[Snapshot], warning: bool) -> Result<V> {
    let arg = |k: &str| r[k].as_str().unwrap_or_default();
    let today = arg("today");
    let start = arg("start");
    let end = arg("end");
    let day = arg("day");
    ensure!(
        [today, start, end].iter().all(|v| tasks::date(v).is_some())
            && (day.is_empty() || tasks::date(day).is_some()),
        "无效统计日期"
    );
    let (project, source, repeat) = (arg("project"), arg("source"), arg("repeat"));
    let mut projects = BTreeSet::new();
    let mut links = HashMap::new();
    let (mut missing, mut overdue) = (0, 0);
    {
        let tx = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
        let active = tx
            .prepare("SELECT task FROM events WHERE revoked IS NULL")?
            .query_map([], |r| r.get::<_, String>(0))?
            .collect::<rusqlite::Result<HashSet<_>>>()?;
        for s in files {
            let saved = identities(&tx, &s.file)?;
            let mut matched = align(&saved, &s.tasks);
            let imported;
            if s.tasks.iter().enumerate().any(|(i, t)| {
                t["completed"] == true && !t["completedDate"].is_null() && matched[i].is_none()
            }) {
                imported = reconcile(
                    &tx,
                    s,
                    Time {
                        at: now(),
                        day: today,
                        zone: 0,
                    },
                    Some(&s.tasks),
                    true,
                )?;
                matched = imported.iter().map(Some).collect();
            }
            for (i, t) in s.tasks.iter().enumerate() {
                let uid = matched[i].and_then(|m| m["id"].as_str());
                if let Some(p) = t["project"].as_str() {
                    projects.insert(p.to_owned());
                }
                if t["completed"] == true {
                    if let Some(id) = uid {
                        links.insert(
                            id.to_string(),
                            json!({"path":s.file,"offset":t["offset"],"current":t["text"]}),
                        );
                    }
                }
                if (!source.is_empty() && (source == "inbox") != s.inbox)
                    || (!repeat.is_empty() && (repeat == "yes") != (t["repeat"] == true))
                    || (!project.is_empty() && project != t["project"].as_str().unwrap_or("@none"))
                {
                    continue;
                }
                if t["completed"] == false && t["dueDate"].as_str().is_some_and(|d| d < today) {
                    overdue += 1
                }
                if t["completed"] == true
                    && t["completedDate"].as_str().is_none_or(|d| d > today)
                    && !uid.is_some_and(|i| active.contains(i))
                {
                    missing += 1
                }
            }
        }
        tx.commit()?;
    }
    for row in db
        .prepare("SELECT DISTINCT project FROM events WHERE project<>''")?
        .query_map([], |r| r.get::<_, String>(0))?
    {
        projects.insert(row?);
    }
    let condition="revoked IS NULL AND day<=?1 AND (?2='' OR project=?3) AND (?4='' OR inbox=?5) AND (?6='' OR repeat=?7)";
    let filter = params![
        today,
        project,
        if project == "@none" { "" } else { project },
        source,
        source == "inbox",
        repeat,
        repeat == "yes"
    ];
    let mut series = BTreeMap::<String, i64>::new();
    let mut breakdown = BTreeMap::<String, String>::new();
    let mut groups = BTreeMap::<String, i64>::new();
    let mut quality = [0i64; 4];
    {
        let sql=format!("SELECT day,project,COUNT(*) n,count(*) FILTER(WHERE day<due),count(*) FILTER(WHERE day=due),count(*) FILTER(WHERE day>due),count(*) FILTER(WHERE due IS NULL)
            FROM events WHERE {condition} GROUP BY day,project ORDER BY day,n DESC,project");
        let mut stmt = db.prepare(&sql)?;
        let mut rows = stmt.query(filter)?;
        while let Some(row) = rows.next()? {
            let d: String = row.get(0)?;
            let group: String = row.get(1)?;
            let count: i64 = row.get(2)?;
            *series.entry(d.clone()).or_default() += count;
            let value = breakdown.entry(d.clone()).or_default();
            if value.encode_utf16().count() < 60 {
                if !value.is_empty() {
                    value.push('，')
                }
                value.push_str(&format!(
                    "{} {count} 项",
                    if group.is_empty() {
                        "未分配项目"
                    } else {
                        &group
                    }
                ));
            }
            if d.as_str() >= start && d.as_str() <= end {
                *groups.entry(group).or_default() += count;
                for (i, n) in quality.iter_mut().enumerate() {
                    *n += row.get::<_, i64>(3 + i)?
                }
            }
        }
    }
    let mut entries = vec![];
    if !day.is_empty() {
        let sql=format!("SELECT id,task,title,day,at,project FROM events WHERE {condition} AND day=?8 ORDER BY at DESC,id LIMIT 50 OFFSET ?9");
        let mut args = filter.to_vec();
        let skip = r["skip"].as_i64().unwrap_or_default().max(0);
        args.push(&day);
        args.push(&skip);
        let mut stmt = db.prepare(&sql)?;
        let mut rows = stmt.query(params_from_iter(args))?;
        while let Some(row) = rows.next()? {
            let task: String = row.get(1)?;
            let mut v = links
                .get(&task)
                .cloned()
                .unwrap_or_else(|| json!({"path":null,"offset":null,"current":null}));
            v["id"] = json!(row.get::<_, String>(0)?);
            v["task"] = json!(task);
            v["title"] = json!(row.get::<_, String>(2)?);
            v["day"] = json!(row.get::<_, String>(3)?);
            v["at"] = json!(row.get::<_, i64>(4)?);
            v["project"] = json!(row.get::<_, String>(5)?);
            entries.push(v);
        }
    }
    let days = series
        .into_iter()
        .map(|(day, count)| json!({"day":day,"count":count}))
        .collect::<Vec<_>>();
    let mut groups = groups.into_iter().collect::<Vec<_>>();
    groups.sort_by_key(|(_, n)| std::cmp::Reverse(*n));
    let groups = groups
        .into_iter()
        .map(|(project, count)| json!({"project":project,"count":count}))
        .collect::<Vec<_>>();
    let first = days
        .first()
        .and_then(|v| v["day"].as_str())
        .unwrap_or_default();
    Ok(
        json!({"days":days,"first":first,"groups":groups,"quality":quality,"projects":projects,"entries":entries,"missing":missing,"overdue":overdue,
        "breakdown":breakdown,"warning":warning}),
    )
}
