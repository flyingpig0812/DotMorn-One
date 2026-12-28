mod readers;
use super::*;
use cache::{Cache, Row};
use notify::{Event, EventKind, RecursiveMode, Watcher};
use std::sync::Weak;

fn observe(weak: Weak<Jobs>, event: Event) {
    if matches!(event.kind, EventKind::Access(_)) {
        return;
    }
    let Some(me) = weak.upgrade() else { return };
    if me.closed.load(Ordering::Acquire) {
        return;
    }
    let mut paths = vec![];
    let mut full = !matches!(
        event.kind,
        EventKind::Modify(
            notify::event::ModifyKind::Data(_) | notify::event::ModifyKind::Metadata(_)
        )
    );
    let prefs = me.prefs();
    if !prefs.automatic {
        return;
    }
    for p in event.paths {
        let Ok(relative) = p.strip_prefix(&me.v.root) else {
            continue;
        };
        let key = relative.to_string_lossy().replace('\\', "/");
        if key.is_empty() {
            full = true
        }
        if key.split('/').any(|s| s.starts_with('.')) || prefs.ignored(&key) {
            continue;
        }
        if !p.is_file() || !read(&me.catalog.docs).contains_key(&key) {
            full = true
        }
        paths.push(key);
    }
    if !paths.is_empty() {
        me.changed(paths, full)
    }
}

impl Jobs {
    fn active(&self, serial: u64) -> bool {
        !self.closed.load(Ordering::Acquire) && self.serial.load(Ordering::Acquire) == serial
    }
    fn check(&self, serial: u64) -> Result<()> {
        ensure!(self.active(serial), "后台任务已取消");
        let mut st = lock(&self.state);
        while st.job.state == "已暂停" && self.active(serial) {
            let (guard, _) = self
                .cond
                .wait_timeout(st, Duration::from_millis(300))
                .unwrap();
            st = guard;
            ensure!(self.v.root.is_dir(), "笔记库目录已移除");
        }
        ensure!(self.active(serial), "后台任务已取消");
        if st.last_emit.elapsed() >= Duration::from_millis(180) {
            self.v.check_root().context("笔记库目录已移除")?;
            st.last_emit = Instant::now();
            st.job.elapsed = vault::now() - st.job.started;
            let job = json!(st.job);
            drop(st);
            (self.notify)("library:progress", vec![job]);
        }
        Ok(())
    }
    pub(super) fn run(self: Arc<Self>) {
        let mut watcher = None;
        let mut scheduled = Instant::now();
        let mut first = true;
        loop {
            let (serial, prefs, full, changed, rebuild, clear) = {
                let mut st = lock(&self.state);
                while !self.closed.load(Ordering::Acquire) {
                    let ready = st
                        .dirty
                        .is_some_and(|i| i.elapsed() >= Duration::from_millis(320));
                    if st.pending || st.clear || (ready && st.job.state != "已取消") {
                        break;
                    }
                    if st.job.state != "失败" && st.job.state != "已取消" && !self.v.root.is_dir()
                    {
                        st.full = true;
                        break;
                    }
                    let periodic = scheduled.elapsed() > Duration::from_secs(120)
                        && st.prefs.automatic
                        && st.job.state != "已取消"
                        && self.v.root.is_dir();
                    if periodic {
                        st.full = true;
                        break;
                    }
                    let timeout = if st.dirty.is_some() && st.job.state != "已取消" {
                        350
                    } else {
                        2500
                    };
                    let (guard, _) = self
                        .cond
                        .wait_timeout(st, Duration::from_millis(timeout))
                        .unwrap();
                    st = guard;
                }
                if self.closed.load(Ordering::Acquire) {
                    return;
                }
                let full = st.pending || st.full || st.changed.is_empty();
                let changes = std::mem::take(&mut st.changed);
                let clear = st.clearing.take();
                let rebuild = std::mem::take(&mut st.rebuild);
                st.pending = false;
                st.full = false;
                st.dirty = None;
                st.clear = false;
                if full {
                    st.branches.clear();
                    st.base = st.job.version + 1;
                }
                let pause = st.job.state == "已暂停";
                st.job = Progress::new(
                    &self.id,
                    &self.v,
                    &st.prefs,
                    if full { st.base } else { st.job.version },
                );
                if pause {
                    st.job.state = "已暂停".into()
                }
                if !full {
                    st.job.phase = "建立索引".into();
                    st.job.found = read(&self.catalog.docs).len();
                }
                (
                    self.serial.load(Ordering::Acquire),
                    st.prefs.clone(),
                    full,
                    changes,
                    rebuild,
                    clear,
                )
            };
            if let Some(done) = clear {
                let _ = done.send(cache::clear(&self.v).map_err(|e| e.to_string()));
            }
            if full {
                scheduled = Instant::now()
            }
            if !prefs.automatic {
                watcher = None
            }
            if prefs.automatic && watcher.is_none() {
                let weak = Arc::downgrade(&self);
                let init = (|| -> notify::Result<_> {
                    let mut w =
                        notify::recommended_watcher(move |ev: notify::Result<Event>| match ev {
                            Ok(e) => observe(weak.clone(), e),
                            Err(_) => {
                                if let Some(me) = weak.upgrade() {
                                    me.changed(vec![], true)
                                }
                            }
                        })?;
                    w.watch(&self.v.root, RecursiveMode::Recursive)?;
                    Ok(w)
                })();
                match init {
                    Ok(w) => watcher = Some(w),
                    Err(_) => lock(&self.state)
                        .job
                        .error("实时监听不可用，将定时扫描".into()),
                }
            }
            let result = (|| -> Result<()> {
                self.check(serial)?;
                self.v.check_root()?;
                let mut sizes = Vec::new();
                let files = if full {
                    self.scan(serial, &prefs, &mut sizes)?
                } else {
                    changed.into_iter().collect()
                };
                self.index(serial, &prefs, &files, full, rebuild, &sizes)?;
                self.check(serial)?;
                if first || full {
                    self.backup(serial)?;
                    first = false
                }
                Ok(())
            })();
            if !self.active(serial) {
                continue;
            }
            let mut st = lock(&self.state);
            if !self.active(serial) {
                continue;
            }
            st.job.elapsed = vault::now() - st.job.started;
            st.job.current.clear();
            if let Err(e) = result {
                st.job.state = "失败".into();
                st.job.error(e.to_string());
                if !self.v.root.is_dir() {
                    st.dirty = None;
                    st.branches.clear();
                    st.base = st.job.version + 1;
                    st.job.version = st.base;
                    write(&self.catalog.docs).clear();
                    self.catalog.changed();
                }
            } else {
                st.job.state = if st.job.failures > 0 {
                    "部分完成"
                } else {
                    "已完成"
                }
                .into()
            }
            let value = json!(st.job);
            drop(st);
            (self.notify)("library:progress", vec![value]);
            self.notify_index();
        }
    }
    fn scan(&self, serial: u64, prefs: &Preferences, sizes: &mut Vec<u64>) -> Result<Vec<String>> {
        let mut queue = VecDeque::from([String::new()]);
        let mut files = vec![];
        let mut excluded = 0;
        while !queue.is_empty() {
            self.check(serial)?;
            if let Some(dir) = lock(&self.state).priority.take() {
                if let Some(i) = queue.iter().position(|item| *item == dir) {
                    queue.swap(0, i)
                }
            }
            let path = queue.pop_front().unwrap();
            let result = self.v.scan_level(
                &path,
                |_| self.check(serial),
                |name| {
                    let skip = prefs.ignored(name);
                    if skip {
                        excluded += 1
                    }
                    skip
                },
            );
            let level = match result {
                Ok(entries) => entries,
                Err(e) if path.is_empty() || !self.active(serial) => return Err(e),
                Err(_) => {
                    lock(&self.state).job.error(path.clone());
                    continue;
                }
            };
            for chunk in level.chunks(256) {
                self.check(serial)?;
                let mut st = lock(&self.state);
                if st.job.state == "已取消" {
                    bail!("任务已取消")
                }
                for e in chunk {
                    if e.children.is_some() {
                        queue.push_back(e.path.clone());
                        st.job.folders += 1
                    } else {
                        st.job.found += 1;
                        if vault::ext(&e.path) == "md" && !vault::template(&e.path) {
                            sizes.push(e.scan_bytes);
                            files.push(e.path.clone())
                        }
                    }
                }
                st.job.excluded = excluded;
                st.job.current = path.clone();
                st.job.version += 1;
                st.branches.push(Arc::new(Branch {
                    parent: path.clone(),
                    items: chunk.to_vec(),
                }));
            }
        }
        Ok(files)
    }
    fn backup(&self, serial: u64) -> Result<()> {
        let mut p = self.v.history_settings()?;
        if p["auto"] != true
            || vault::now() - p["last"].as_i64().unwrap_or_default()
                < p["days"].as_i64().unwrap_or(1) * 86_400_000
        {
            return Ok(());
        }
        self.check(serial)?;
        let paths: Vec<_> = lock(&self.state)
            .branches
            .iter()
            .flat_map(|b| &b.items)
            .filter(|e| e.children.is_none())
            .map(|e| e.path.clone())
            .collect();
        {
            let mut st = lock(&self.state);
            st.job.phase = "自动备份".into();
            st.job.done = 0;
            st.job.total = paths.len();
        }
        let result = self.v.snapshot_checked(
            "完整备份",
            &paths.iter().map(String::as_str).collect::<Vec<_>>(),
            true,
            |n| {
                self.check(serial)?;
                let mut st = lock(&self.state);
                st.job.done = n;
                st.job.current = paths.get(n).cloned().unwrap_or_default();
                if n % 32 == 0 {
                    drop(st);
                    thread::yield_now();
                }
                Ok(())
            },
        );
        self.check(serial)?;
        let _guard = self.v.write_lock()?;
        let latest = self.v.history_settings()?;
        if p == latest {
            if let Err(ref e) = result {
                p["failure"] = json!(e.to_string())
            } else {
                p["failure"] = json!("");
                p["last"] = json!(vault::now());
            }
            vault::atomic_json(&self.v.area("local-history")?.join("settings.json"), &p)?;
        }
        if let Err(e) = result {
            lock(&self.state).job.error(format!("自动备份失败 {e}"))
        }
        Ok(())
    }
    fn index(
        &self,
        serial: u64,
        prefs: &Preferences,
        files: &[String],
        full: bool,
        rebuild: bool,
        sizes: &[u64],
    ) -> Result<()> {
        let mut db = if prefs.persistent {
            match Cache::open(&self.v) {
                Ok(db) => Some(db),
                Err(e) => {
                    lock(&self.state)
                        .job
                        .error(format!("索引缓存不可用，已改用内存检索 {e}"));
                    None
                }
            }
        } else {
            None
        };
        self.persistent.store(db.is_some(), Ordering::Release);
        {
            let mut state = lock(&self.state);
            let j = &mut state.job;
            j.phase = "建立索引".into();
            j.total = files.len();
            j.storage = if db.is_some() {
                "SQLite FTS5"
            } else {
                "内存检索"
            }
            .into();
            if full {
                j.version += 1;
                state.branches.push(Arc::new(Branch {
                    parent: String::new(),
                    items: vec![],
                }));
            }
        }
        let mut seen = HashSet::with_capacity(files.len());
        let mut gone = HashSet::new();
        // On a new desktop index there are no rows to reuse. Plan by size
        // hints so metadata validation and parsing share the same reader.
        let fresh = full
            && sizes.len() == files.len()
            && db.as_ref().is_some_and(Cache::newly_created)
            && !cfg!(any(target_os = "android", target_os = "ios"));
        let chunk = match prefs.mode.as_str() {
            "高性能" if fresh => 512,
            "均衡" if fresh => 384,
            "高性能" => 256,
            "节能" => 32,
            _ => 128,
        };
        let mut last = Instant::now();
        let limits = readers::Limits::new(&prefs.mode);
        let mut remaining = files;
        let mut prefetched = None;
        while !remaining.is_empty() {
            self.check(serial)?;
            let names = &remaining[..remaining.len().min(chunk)];
            let offset = files.len() - remaining.len();
            let hints = fresh.then(|| &sizes[offset..offset + names.len()]);
            let (consumed, batch) = match prefetched.take() {
                Some(batch) => batch,
                None => {
                    self.read_batch(serial, names, &gone, db.as_ref(), rebuild, &limits, hints)?
                }
            };
            let (paths, rest) = remaining.split_at(consumed);
            remaining = rest;
            let mut next = vec![];
            let mut reused = 0;
            let mut changed = Vec::new();
            for readers::FileResult {
                path: p,
                before,
                item,
            } in batch
            {
                let dir = vault::parent(p);
                match item {
                    Ok((doc, cache_hit)) => {
                        if cache_hit {
                            reused += 1
                        }
                        seen.insert(p.clone());
                        next.push((doc, before))
                    }
                    Err(_) => {
                        if !dir.is_empty() && !gone.contains(dir) && !self.v.root.join(dir).is_dir()
                        {
                            gone.insert(dir.to_owned());
                            self.changed(vec![], true)
                        }
                        if !full {
                            let mut docs = write(&self.catalog.docs);
                            if docs
                                .get(p)
                                .zip(before.as_ref())
                                .is_some_and(|(a, b)| Arc::ptr_eq(a, b))
                            {
                                docs.remove(p);
                            }
                        }
                        if self.v.root.join(p).exists() {
                            lock(&self.state).job.error(p.clone());
                        }
                    }
                }
            }
            self.check(serial)?;
            if let Some(store) = db.as_mut() {
                for (d, _) in &next {
                    if let Some(text) = &d.text {
                        changed.push(Row {
                            path: &d.path,
                            stamp: &d.stamp,
                            facts: serde_json::to_string(&d.facts)?,
                            body: fold(text),
                        })
                    }
                }
                // One batch ahead on an empty desktop cache. Only this thread
                // touches SQLite. Join before publishing progress or closing the
                // vault. Stale estimates and failed reads use normal planning.
                let upcoming = &remaining[..remaining.len().min(chunk)];
                let saved = if fresh
                    && limits.can_prefetch(
                        next.iter()
                            .filter_map(|(d, _)| d.text.as_ref())
                            .map(String::len)
                            .sum(),
                        &sizes[offset + consumed..][..upcoming.len()],
                    ) {
                    let estimates = &sizes[offset + consumed..][..upcoming.len()];
                    thread::scope(|scope| {
                        let reader = thread::Builder::new()
                            .name("index-prefetch".into())
                            .spawn_scoped(scope, || {
                                self.read_planned(
                                    serial,
                                    upcoming,
                                    &gone,
                                    None,
                                    true,
                                    &limits,
                                    Some(estimates),
                                )
                            });
                        let saved = store.save(&changed);
                        if let Ok(handle) = reader {
                            let batch = handle.join().map_err(|_| anyhow!("预读线程异常"))??;
                            if saved.is_ok() && batch.1.iter().all(|r| r.item.is_ok()) {
                                prefetched = Some(batch);
                            }
                        }
                        Ok::<_, anyhow::Error>(saved)
                    })?
                } else {
                    store.save(&changed)
                };
                match saved {
                    Ok(ids) => {
                        drop(changed);
                        for ((d, _), id) in
                            next.iter_mut().filter(|(d, _)| d.text.is_some()).zip(ids)
                        {
                            d.rowid = id;
                        }
                    }
                    Err(e) => {
                        db = None;
                        self.persistent.store(false, Ordering::Release);
                        let mut st = lock(&self.state);
                        st.job.storage = "内存检索".into();
                        st.job.error(format!("索引写入失败，切换到内存 {e}"));
                    }
                }
            }
            self.check(serial)?;
            {
                let mut docs = write(&self.catalog.docs);
                for (mut d, before) in next {
                    // A user edit made while disk I/O was in flight takes precedence over this scan.
                    let current = docs.get(&d.path);
                    if current
                        .zip(before.as_ref())
                        .is_some_and(|(a, b)| !Arc::ptr_eq(a, b))
                        || current.is_some() && before.is_none()
                    {
                        continue;
                    }
                    if db.is_some() {
                        d.text = None
                    }
                    docs.insert(d.path.clone(), Arc::new(d));
                }
            }
            self.catalog.changed();
            {
                let mut st = lock(&self.state);
                let j = &mut st.job;
                j.done += paths.len();
                j.reused += reused;
                j.current = paths.last().cloned().unwrap_or_default();
                if db.is_some() {
                    j.bytes = cache::size(&cache::dir(&self.v));
                }
            }
            if last.elapsed() > Duration::from_millis(650) {
                self.notify_index();
                last = Instant::now()
            }
            if prefs.mode == "节能" {
                thread::sleep(Duration::from_millis(2))
            } else {
                thread::yield_now()
            }
        }
        self.check(serial)?;
        if full {
            if let Some(db) = db.as_mut() {
                db.prune(&seen, || self.active(serial))?;
            }
            write(&self.catalog.docs).retain(|p, d| {
                seen.contains(p) || (d.stamp.is_empty() && self.v.root.join(p).is_file())
            });
            self.catalog.changed();
        }
        Ok(())
    }
}
