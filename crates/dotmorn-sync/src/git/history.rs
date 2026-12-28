use super::*;
impl Git<'_> {
    pub(super) fn history(&self, file: &str) -> Result<V> {
        self.require()?;
        policy::safe(file)?;
        ensure!(ext(file) == "md", "请选择 Markdown 笔记");
        let head = self.allow(&["rev-parse", "--verify", "HEAD"], &[128])?;
        if head.is_empty() {
            return Ok(json!({"entries":[],"truncated":false}));
        }
        let data = self.run(&[
            "log",
            "--follow",
            "--find-renames",
            "--name-status",
            "--no-ext-diff",
            "--no-textconv",
            "--no-show-signature",
            "--no-notes",
            "--no-decorate",
            "--no-color",
            "--max-count=101",
            "-z",
            "--format=format:%x00%H%x00%aI%x00%s%x00",
            head.trim(),
            "--",
            file,
        ])?;
        let mut entries = vec![];
        let mut tracked = file;
        let mut it = data.split('\0').peekable();
        let mut n = 0;
        while let Some(commit) = it.next() {
            if commit.is_empty() {
                continue;
            }
            ensure!(oid(commit), STALE);
            let date = it.next().context(STALE)?;
            let subject = it.next().context(STALE)?;
            n += 1;
            if n > 100 {
                break;
            }
            while it.peek().is_some_and(|s| !s.is_empty()) {
                let kind = it.next().context(STALE)?.trim();
                let before = it.next().context(STALE)?;
                let now = if kind.starts_with(['R', 'C']) {
                    it.next().context(STALE)?
                } else {
                    before
                };
                if now != tracked {
                    continue;
                }
                if kind != "D" {
                    entries
                        .push(json!({"commit":commit,"date":date,"subject":subject,"path":tracked}))
                }
                if kind.starts_with('R') {
                    tracked = before
                }
            }
        }
        Ok(json!({"entries":entries,"truncated":n>100}))
    }
    pub(super) fn blob_at(&self, commit: &str, file: &str) -> Result<String> {
        policy::safe(file)?;
        ensure!(oid(commit) || commit == "HEAD", STALE);
        let tree = self.run(&["ls-tree", "-z", "--full-tree", commit, "--", file])?;
        let (item, name) = tree.split_once('\t').context(STALE)?;
        let (mode, blob) = item.split_once(" blob ").context(STALE)?;
        ensure!(
            name == format!("{file}\0") && valid_stage(mode) && oid(blob),
            "Git 中存在非常规文件"
        );
        Ok(blob.into())
    }
    pub(super) fn blob_size(&self, hash: &str) -> Result<usize> {
        ensure!(oid(hash), STALE);
        Ok(self.run(&["cat-file", "-s", hash])?.trim().parse()?)
    }
    pub(super) fn blob(&self, hash: &str, binary: bool) -> Result<String> {
        let limit = if binary {
            12 * 1024 * 1024
        } else {
            vault::NOTE_LIMIT
        };
        ensure!(self.blob_size(hash)? <= limit, "Git 文件过大，请手动处理");
        let bytes = self.raw(&["cat-file", "blob", hash], &[], None)?;
        if binary {
            return Ok(STANDARD.encode(bytes));
        }
        ensure!(!bytes.contains(&0), "请手动处理二进制文件");
        String::from_utf8(bytes).context("Git 版本不是 UTF-8 文本")
    }
    pub(super) fn version(&self, file: &str, commit: &str) -> Result<V> {
        ensure!(oid(commit), "无效的历史版本");
        let h = self.history(file)?;
        let entry = h["entries"]
            .as_array()
            .context(STALE)?
            .iter()
            .find(|e| e["commit"] == commit)
            .context("该提交不在此笔记的历史中")?;
        let blob = self.blob_at(commit, text(&entry["path"])?)?;
        Ok(json!({"entry":entry,"text":self.blob(&blob,false)?,"current":self.v.required(file)?}))
    }
}
