//! Keep the SQLite connection and the commit order on the indexing thread.
//! Only uncached files are read in parallel. A scope ends before its results
//! can be published, so a cancelled library cannot keep a second writer alive.
use super::*;

pub(super) struct FileResult<'a> {
    pub path: &'a String,
    pub before: Option<Arc<Doc>>,
    pub item: Result<(Doc, bool)>,
}

struct Pending<'a> {
    path: &'a String,
    before: Option<Arc<Doc>>,
    // Existing caches require a validated stamp before lookup. A fresh
    // index obtains it in the reader immediately before opening the file.
    metadata: Option<(String, u64)>,
    bytes: usize,
}

pub(super) struct Limits {
    workers: usize,
    bytes: usize,
}

impl Limits {
    pub fn new(mode: &str) -> Self {
        let cpus = thread::available_parallelism()
            .map(usize::from)
            .unwrap_or(2);
        Self::for_host(
            mode,
            cpus,
            cfg!(any(target_os = "ios", target_os = "android")),
        )
    }

    // Both batches must fit in the same byte budget. Avoid speculation on
    // power-saving hosts or for unusually large/unknown input sizes.
    pub(super) fn can_prefetch(&self, current: usize, upcoming: &[u64]) -> bool {
        self.workers > 1
            && !upcoming.is_empty()
            && current <= self.bytes / 2
            && upcoming
                .iter()
                .try_fold(0_u64, |sum, &size| sum.checked_add(size))
                .is_some_and(|bytes| bytes <= (self.bytes / 2).min(vault::NOTE_LIMIT) as u64)
    }

    fn for_host(mode: &str, cpus: usize, mobile: bool) -> Self {
        let (workers, mib) = match (mode, mobile) {
            ("节能", _) => (1, 4),
            (_, true) => (2, 4),
            ("高性能", false) => (12, 16),
            _ => (8, 8),
        };
        Self {
            workers: cpus.clamp(1, workers),
            bytes: mib * 1024 * 1024,
        }
    }
}

fn reusable(cache: Option<&Cache>, file: &Pending<'_>) -> Option<Doc> {
    let Pending { path, before, .. } = file;
    let (stamp, modified) = file.metadata.as_ref()?;
    if let Some(cache) = cache {
        let (rowid, row) = cache.get(path, stamp).ok()??;
        let facts = serde_json::from_str(&row).ok()?;
        let mut doc = Doc::new(path, stamp.clone(), *modified, facts, None);
        doc.rowid = rowid;
        Some(doc)
    } else {
        let prior = before
            .as_ref()
            .filter(|d| d.stamp == *stamp && d.text.is_some())?;
        Some(Doc::new(
            path,
            stamp.clone(),
            *modified,
            prior.facts.clone(),
            prior.text.clone(),
        ))
    }
}

impl Jobs {
    fn read_pending(&self, file: &Pending<'_>) -> Result<(Doc, bool)> {
        // The path may have changed between planning and this worker. Recheck
        // the entire chain and the stamp before parsing.
        let path = self.v.resolve(file.path)?;
        let checked;
        let (stamp, modified) = if let Some(meta) = &file.metadata {
            meta
        } else {
            checked = Doc::stamp(&path)?;
            &checked
        };
        let data = vault::limited(&path, file.bytes)?;
        ensure!(
            data.len() == file.bytes && Doc::stamp(&path)?.0 == *stamp,
            "读取时文件有变化"
        );
        let note = vault::Note::new(String::from_utf8(data)?);
        let facts = Doc::parse(file.path, &note);
        Ok((
            Doc::new(file.path, stamp.clone(), *modified, facts, Some(note.text)),
            false,
        ))
    }

    fn read_slice<'a>(&self, serial: u64, files: &[Pending<'a>]) -> Result<Vec<FileResult<'a>>> {
        let mut out = Vec::with_capacity(files.len());
        for file in files {
            self.check(serial)?;
            out.push(FileResult {
                path: file.path,
                before: file.before.clone(),
                item: self.read_pending(file),
            });
        }
        Ok(out)
    }

    pub(super) fn read_batch<'a>(
        &self,
        serial: u64,
        names: &'a [String],
        gone: &HashSet<String>,
        cache: Option<&Cache>,
        rebuild: bool,
        limits: &Limits,
        sizes: Option<&[u64]>,
    ) -> Result<(usize, Vec<FileResult<'a>>)> {
        let (consumed, results) =
            self.read_planned(serial, names, gone, cache, rebuild, limits, sizes)?;
        // If a note changed size after the scan, replan once with live metadata.
        if sizes.is_some() && results.iter().any(|r| r.item.is_err()) {
            drop(results);
            return self.read_planned(serial, names, gone, cache, rebuild, limits, None);
        }
        Ok((consumed, results))
    }

    pub(super) fn read_planned<'a>(
        &self,
        serial: u64,
        names: &'a [String],
        gone: &HashSet<String>,
        cache: Option<&Cache>,
        rebuild: bool,
        limits: &Limits,
        sizes: Option<&[u64]>,
    ) -> Result<(usize, Vec<FileResult<'a>>)> {
        let mut pending = Vec::new();
        let mut results = Vec::with_capacity(names.len());
        let mut total = 0;
        let mut consumed = 0;
        for (index, path) in names.iter().enumerate() {
            self.check(serial)?;
            if gone.contains(vault::parent(path)) {
                consumed += 1;
                continue;
            }
            let before = read(&self.catalog.docs).get(path).cloned();
            if let Some(bytes) = sizes
                .and_then(|s| s.get(index))
                .copied()
                .filter(|&bytes| bytes <= vault::NOTE_LIMIT as u64)
            {
                let bytes = bytes as usize;
                if consumed > 0 && total + bytes > limits.bytes {
                    break;
                }
                consumed += 1;
                total += bytes;
                pending.push(Pending {
                    path,
                    before,
                    metadata: None,
                    bytes,
                });
                continue;
            }
            let meta = self.v.resolve(path).and_then(|p| Doc::metadata(&p));
            let (stamp, modified, bytes) = match meta {
                Ok(meta) => meta,
                Err(e) => {
                    results.push(FileResult {
                        path,
                        before,
                        item: Err(e),
                    });
                    consumed += 1;
                    continue;
                }
            };
            // Count bytes as well as files. Large notes must never multiply
            // the original per-file allocation by the full chunk length.
            if consumed > 0 && total + bytes > limits.bytes {
                break;
            }
            consumed += 1;
            total += bytes;
            let file = Pending {
                path,
                before,
                metadata: Some((stamp, modified)),
                bytes,
            };
            if !rebuild {
                if let Some(doc) = reusable(cache, &file) {
                    results.push(FileResult {
                        path,
                        before: file.before,
                        item: Ok((doc, true)),
                    });
                    continue;
                }
            }
            pending.push(file);
        }
        if pending.is_empty() {
            return Ok((consumed, results));
        }
        let lanes = limits.workers.min(pending.len().div_ceil(4));
        if lanes == 1 {
            results.extend(self.read_slice(serial, &pending)?);
        } else {
            thread::scope(|scope| -> Result<()> {
                let mut groups = pending.chunks(pending.len().div_ceil(lanes));
                let first = groups.next().expect("non-empty batch");
                let mut helpers = Vec::new();
                for group in groups {
                    let task = thread::Builder::new()
                        .name("index-reader".into())
                        .spawn_scoped(scope, move || self.read_slice(serial, group));
                    helpers.push((group, task.ok()));
                }
                results.extend(self.read_slice(serial, first)?);
                for (group, task) in helpers {
                    // A thread limit must not skip or reorder a slice. On
                    // resource pressure the caller reads that group instead.
                    let items = match task {
                        Some(handle) => handle.join().map_err(|_| anyhow!("读取线程异常"))??,
                        None => self.read_slice(serial, group)?,
                    };
                    results.extend(items);
                }
                Ok(())
            })?;
        }
        Ok((consumed, results))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn slices_obey_the_budget_cancel_and_verify_planned_stamps() -> Result<()> {
        let tmp = tempfile::tempdir()?;
        let dir = tmp.path().join("vault");
        std::fs::create_dir(&dir)?;
        let profile = tmp.path().join("profile");
        std::fs::create_dir(&profile)?;
        let v = Vault::open(&dir, &profile)?;
        let jobs = Jobs::new(&v, "read-test", Arc::new(|_, _| {}))?;
        let serial = jobs.serial.load(Ordering::Acquire);
        let names: Vec<_> = (0..33).map(|n| format!("笔记{n}.md")).collect();
        for (i, name) in names.iter().enumerate() {
            std::fs::write(dir.join(name), format!("word-{i:02}"))?;
        }
        let gone = HashSet::new();
        let limits = Limits {
            workers: 4,
            bytes: 16 * 7,
        };
        assert!(limits.can_prefetch(56, &[7; 8]));
        assert!(!limits.can_prefetch(57, &[7; 8]));
        assert!(!limits.can_prefetch(1, &[7; 9]));
        assert!(!limits.can_prefetch(0, &[u64::MAX, 1]));
        assert!(!Limits::new("节能").can_prefetch(0, &[1]));
        let (n, batch) = jobs.read_batch(serial, &names, &gone, None, false, &limits, None)?;
        assert_eq!((n, batch.len()), (16, 16));
        for (i, r) in batch.into_iter().enumerate() {
            let (doc, reused) = r.item?;
            assert!(!reused);
            assert_eq!(doc.path, names[i]);
            assert_eq!(doc.text, Some(format!("word-{i:02}")));
        }
        let (used, cold) =
            jobs.read_batch(serial, &names, &gone, None, false, &limits, Some(&[7; 33]))?;
        assert_eq!(used, n);
        for (i, file) in cold.into_iter().enumerate() {
            let (doc, hit) = file.item?;
            assert!(!hit && !doc.stamp.is_empty());
            assert_eq!(doc.path, names[i]);
        }
        let (used, revised) =
            jobs.read_batch(serial, &names, &gone, None, false, &limits, Some(&[6; 33]))?;
        assert_eq!(used, n);
        assert!(revised.iter().all(|r| r.item.is_ok()));
        let p = dir.join(&names[n]);
        let (stamp, modified, bytes) = Doc::metadata(&p)?;
        let pending = Pending {
            path: &names[n],
            before: None,
            metadata: Some((stamp, modified)),
            bytes,
        };
        // A replacement with the same size can also have an indistinguishable
        // timestamp on some filesystems. Use a different size here.
        std::fs::write(&p, "updated longer file")?;
        assert!(jobs.read_pending(&pending).is_err());
        jobs.stop();
        assert!(jobs
            .read_batch(serial, &names[n..], &gone, None, false, &limits, None)
            .is_err());
        Ok(())
    }

    #[test]
    fn bounded_by_mode_cpu_and_device() {
        for (mode, cpus, mobile, n, mib) in [
            ("节能", 16, false, 1, 4),
            ("均衡", 16, false, 8, 8),
            ("高性能", 32, false, 12, 16),
            ("高性能", 32, true, 2, 4),
            ("均衡", 1, false, 1, 8),
            ("均衡", 3, false, 3, 8),
        ] {
            let l = Limits::for_host(mode, cpus, mobile);
            assert_eq!((l.workers, l.bytes), (n, mib * 1024 * 1024));
        }
    }
}
