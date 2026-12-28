use super::*;
const ADVANCED: &str = "存在手动暂存、删除、分叉或同步范围外的变更，请在 Git 高级管理中处理。";
fn clean(state: &V) -> bool {
    state["changes"].as_array().is_some_and(|c| c.is_empty())
        && state["conflicts"].as_array().is_some_and(|c| c.is_empty())
}
fn same(a: &V, b: &V) -> bool {
    a["branch"] == b["branch"] && a["upstream"] == b["upstream"]
}
fn valid_branch(s: &str) -> bool {
    !s.is_empty() && !s.starts_with('-') && s != "(detached)" && !s.contains(['\n', '\r'])
}
impl Git<'_> {
    fn upstream(&self, state: &V) -> Result<(String, String)> {
        let branch = text(&state["branch"])?;
        ensure!(valid_branch(branch), "请先检出本地分支。");
        let name = self
            .run(&["config", "--get", &format!("branch.{branch}.remote")])?
            .trim()
            .to_string();
        let dest = self
            .run(&["config", "--get", &format!("branch.{branch}.merge")])?
            .trim()
            .to_string();
        ensure!(
            name != "."
                && valid_branch(&name)
                && dest.starts_with("refs/heads/")
                && !dest.contains([':', '\n', '\r']),
            "上游分支配置无效。"
        );
        Ok((name, dest))
    }
    fn net(&self, name: &str, args: &[&str]) -> Result<()> {
        ensure!(valid_branch(name), ROOT);
        let mut query = vec!["remote", "get-url"];
        if args.first() == Some(&"push") {
            query.push("--push")
        }
        query.extend(["--all", name]);
        let urls = self.run(&query)?;
        ensure!(
            urls.lines().count() == 1,
            "请在本机 Git 中处理多个远端地址。"
        );
        self.raw(args, &[], Some((name, urls.trim())))?;
        Ok(())
    }
    fn snapshot(&self, reason: &str) -> Result<()> {
        let all = self.v.files()?;
        self.v.snapshot_checked(
            reason,
            &all.iter().map(String::as_str).collect::<Vec<_>>(),
            false,
            |_| self.s.check(None),
        )?;
        Ok(())
    }
    pub(super) fn act(&self, action: &str, value: &str) -> Result<V> {
        let initial = self.root()?;
        if action == "initialize" {
            ensure!(
                initial.is_none(),
                "当前笔记库已有 Git 仓库或位于其他仓库内。"
            );
            self.run(&["init"])?;
            return self.state();
        }
        ensure!(initial.as_ref() == Some(&self.v.root), ROOT);
        let state = self.state()?;
        let mut message = None;
        match action {
            "connect" => {
                ensure!(state["remote"] == false, "已有远端，不覆盖现有配置。");
                self.run(&["remote", "add", "origin", clean_remote(value)?])?;
            }
            "stage" | "unstage" => {
                let files = self.selection(value)?;
                if action == "stage" {
                    if let Ok(p) = self.v.resolve(value) {
                        if p.try_exists()? {
                            vault::regular(&p)?;
                            self.v.snapshot("Git 暂存前", &[value], false)?;
                        }
                    }
                    self.run(&["add", "--", value])?;
                } else {
                    let mut args = if self
                        .allow(&["rev-parse", "--verify", "HEAD"], &[128])?
                        .is_empty()
                    {
                        vec!["rm", "--cached", "-f", "--"]
                    } else {
                        vec!["restore", "--staged", "--"]
                    };
                    args.extend(files.iter().map(String::as_str));
                    self.run(&args)?;
                }
            }
            "commit" => {
                let msg = value.trim();
                ensure!(
                    !msg.is_empty() && msg.encode_utf16().count() <= 1000,
                    "请输入 1 到 1000 字的提交说明。"
                );
                ensure!(
                    state["conflicts"].as_array().context(ROOT)?.is_empty(),
                    "请先解决冲突。"
                );
                ensure!(
                    state["changes"]
                        .as_array()
                        .context(ROOT)?
                        .iter()
                        .any(|row| row["staged"] != ".")
                        || !self
                            .allow(&["rev-parse", "--verify", "MERGE_HEAD"], &[128])?
                            .is_empty(),
                    "请先暂存要提交的文件。"
                );
                self.run(&["commit", "-m", msg])?;
            }
            "pull" | "sync" => {
                ensure!(
                    clean(&state) && state["upstream"] != "",
                    "请先配置上游分支并提交本地修改。"
                );
                ensure!(
                    engine::drafts(self.v)?.is_empty() && lock(&self.s.state).dirty.is_empty(),
                    "请先保存编辑并处理草稿。"
                );
                let (name, dest) = self.upstream(&state)?;
                let old = self.run(&["rev-parse", "HEAD"])?;
                self.snapshot("Git 拉取前")?;
                ensure!(clean(&self.state()?), STALE);
                self.net(
                    &name,
                    &[
                        "pull",
                        "--no-rebase",
                        "--no-edit",
                        "--no-recurse-submodules",
                        &name,
                        &dest,
                    ],
                )?;
                let next = self.state()?;
                ensure!(
                    clean(&next) && same(&state, &next),
                    "拉取后存在变更或冲突，已停止推送。"
                );
                if action == "sync" {
                    let ahead = next["ahead"] != 0;
                    if ahead {
                        self.net(
                            &name,
                            &["push", "--no-follow-tags", &name, &format!("HEAD:{dest}")],
                        )
                        .context("拉取已成功，推送未完成。")?;
                    }
                    message = Some(if !ahead && old == self.run(&["rev-parse", "HEAD"])? {
                        "无需同步。"
                    } else {
                        "同步完成。"
                    });
                }
            }
            "push" => {
                ensure!(
                    clean(&state) && state["remote"] == true,
                    "请配置远端、解决冲突并提交本地修改。"
                );
                if state["upstream"] == "" {
                    self.net("origin", &["push", "--set-upstream", "origin", "HEAD"])?;
                } else {
                    let (name, dest) = self.upstream(&state)?;
                    self.net(
                        &name,
                        &["push", "--no-follow-tags", &name, &format!("HEAD:{dest}")],
                    )?;
                }
            }
            _ => bail!("未知的 Git 操作"),
        }
        let mut state = self.state()?;
        if let Some(msg) = message {
            state["syncMessage"] = msg.into()
        }
        Ok(state)
    }
    fn check_auto(&self) -> Result<()> {
        self.s.check(None)?;
        ensure!(
            lock(&self.s.state).dirty.is_empty() && engine::drafts(self.v)?.is_empty(),
            "请先处理未保存内容和草稿。"
        );
        Ok(())
    }
    pub(super) fn scoped(&self, c: &Config) -> Result<usize> {
        let _guard = self.v.write_lock()?;
        self.check_auto()?;
        let state = self.state()?;
        ensure!(
            state["repository"] == true && state["upstream"] != "",
            "需要已关联上游分支的独立 Git 仓库。"
        );
        let (name, dest) = self.upstream(&state)?;
        let rows = state["changes"].as_array().context(ROOT)?;
        ensure!(
            rows.is_empty() || c.auto_commit,
            "存在未提交修改，自动提交未启用。"
        );
        ensure!(
            rows.len() <= 200 && state["conflicts"].as_array().context(ROOT)?.is_empty(),
            ADVANCED
        );
        let mut files = Vec::new();
        let mut revisions = HashMap::new();
        for row in rows {
            let f = text(&row["path"])?;
            policy::safe(f)?;
            self.s.check(Some(f))?;
            ensure!(
                row["staged"] == "."
                    && matches!(row["worktree"].as_str(), Some("M" | "?"))
                    && row["previousPath"].is_null()
                    && c.accepts(f, None),
                ADVANCED
            );
            let path = self.v.resolve(f)?;
            vault::regular(&path)?;
            let bytes = vault::limited(&path, policy::limit(f))?;
            let stamp = Stamp::data(f, &bytes, false)?;
            ensure!(c.accepts(f, Some(stamp.managed)), ADVANCED);
            revisions.insert(f, stamp.hash);
            files.push(f);
        }
        ensure!(files.join(" ").encode_utf16().count() <= 12000, ADVANCED);
        self.s.progress("正在检查上游分支…");
        self.net(
            &name,
            &["fetch", "--no-tags", "--no-recurse-submodules", &name],
        )?;
        self.check_auto()?;
        let next = self.state()?;
        ensure!(
            same(&state, &next) && state["changes"] == next["changes"],
            STALE
        );
        let behind = next["behind"] != 0;
        let ahead = next["ahead"] != 0;
        ensure!(!(behind && (ahead || !files.is_empty())), ADVANCED);
        let head = self.run(&["rev-parse", "HEAD"])?;
        let upstream = self.run(&["rev-parse", "--verify", "@{upstream}"])?;
        if behind || ahead {
            let (from, to) = if behind {
                (head.trim(), upstream.trim())
            } else {
                (upstream.trim(), head.trim())
            };
            let delta = self.run(&[
                "diff",
                "--no-ext-diff",
                "--no-textconv",
                "--no-renames",
                "--name-status",
                "-z",
                from,
                to,
            ])?;
            let mut parts = split_z(&delta);
            while let Some(op) = parts.next() {
                let f = parts.next().context(STALE)?;
                self.s.check(Some(f))?;
                ensure!(matches!(op, "A" | "M") && c.accepts(f, None), ADVANCED);
                let blob = self.blob_at(to, f)?;
                ensure!(self.blob_size(&blob)? <= policy::limit(f), ADVANCED);
                if document(f) {
                    ensure!(
                        c.accepts(
                            f,
                            Some(policy::valid_body(
                                f,
                                self.blob(&blob, false)?.as_bytes(),
                                false
                            )?)
                        ),
                        ADVANCED
                    )
                }
            }
        }
        if !files.is_empty() {
            self.v.snapshot("Git 自动提交前", &files, false)?;
            self.check_auto()?;
            let now = chrono::Local::now();
            let msg = c
                .message
                .replace("{date}", &now.format("%Y-%m-%d").to_string())
                .replace("{time}", &now.format("%H:%M:%S").to_string());
            for &f in &files {
                self.s.check(Some(f))?;
                ensure!(
                    revision(&vault::limited(&self.v.resolve(f)?, policy::limit(f))?)
                        == revisions[f],
                    STALE
                );
            }
            let mut args = vec!["add", "--"];
            args.extend(&files);
            self.run(&args)?;
            let staged = self.state()?;
            ensure!(
                staged["changes"]
                    .as_array()
                    .context(STALE)?
                    .iter()
                    .all(|e| e["worktree"] == "."
                        && e["path"].as_str().is_some_and(|p| files.contains(&p))),
                STALE
            );
            self.check_auto()?;
            let mut commit = vec!["commit", "--only", "-m", &msg, "--"];
            commit.extend(&files);
            self.run(&commit)?;
        }
        if behind {
            self.snapshot("Git 同步拉取前")?;
            self.check_auto()?;
            let last = self.state()?;
            ensure!(
                clean(&last) && same(&state, &last) && head == self.run(&["rev-parse", "HEAD"])?,
                STALE
            );
            self.run(&["merge", "--ff-only", upstream.trim()])?;
            lock(&self.s.state).changed = true;
        } else if ahead || !files.is_empty() {
            self.check_auto()?;
            let last = self.state()?;
            ensure!(same(&state, &last) && clean(&last), STALE);
            self.net(
                &name,
                &["push", "--no-follow-tags", &name, &format!("HEAD:{dest}")],
            )?;
        }
        Ok(files.len())
    }
}
