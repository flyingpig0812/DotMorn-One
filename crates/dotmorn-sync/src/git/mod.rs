//! Git porcelain v2 and object reads through the user's system Git. The UI
//! chooses business actions, never an executable, option list or working dir.
use super::*;
use base64::{engine::general_purpose::STANDARD, Engine as _};
use std::{
    io::Read,
    process::{Command, Stdio},
    thread,
    time::{Duration, Instant},
};
mod actions;
mod conflict;
mod history;
const ROOT: &str = "请打开以 Git 仓库为根目录的独立笔记库。";
const STALE: &str = "Git 版本或文件已经变化，请重新打开对比。";
const NO_GIT: &str = "请先安装本机 Git，并将它加入 PATH。";
fn oid(s: &str) -> bool {
    matches!(s.len(), 40 | 64) && s.bytes().all(|v| v.is_ascii_hexdigit())
}
fn text(v: &V) -> Result<&str> {
    v.as_str().context("Git 参数无效")
}
fn clean_remote(raw: &str) -> Result<&str> {
    let s = raw.trim();
    let err = "请使用不含凭据的 HTTPS、SSH 或本地仓库地址。";
    ensure!(
        !s.is_empty()
            && !s.starts_with('-')
            && !s.contains(['\n', '\r', '\0', '?', '#'])
            && !s.contains("::"),
        err
    );
    if Path::new(s).is_absolute() || regex::Regex::new(r"^[\w.-]+@[\w.-]+:[\w./-]+$")?.is_match(s) {
        return Ok(s);
    }
    let u = url::Url::parse(s).context(err)?;
    ensure!(
        matches!(u.scheme(), "http" | "https" | "ssh")
            && u.host().is_some()
            && u.password().is_none()
            && (u.username().is_empty() || u.scheme() == "ssh"),
        err
    );
    Ok(s)
}
fn valid_stage(m: &str) -> bool {
    matches!(m, "100644" | "100755")
}
fn split_z(data: &str) -> impl Iterator<Item = &str> {
    data.split('\0').filter(|s| !s.is_empty())
}
fn document(p: &str) -> bool {
    matches!(ext(p).as_str(), "md" | "base" | "canvas")
}
fn supported(p: &str) -> bool {
    document(p) || vault::assets::supported(&ext(p))
}
fn take_output(src: impl Read, max: usize) -> std::io::Result<Vec<u8>> {
    let mut b = vec![];
    src.take(max as u64 + 1).read_to_end(&mut b)?;
    Ok(b)
}
fn executable(v: &Vault) -> Option<PathBuf> {
    let name = if cfg!(windows) { "git.exe" } else { "git" };
    std::env::split_paths(&std::env::var_os("PATH")?)
        .filter(|p| p.is_absolute())
        .map(|p| p.join(name))
        .filter_map(|p| dunce::canonicalize(p).ok())
        .find(|p| p.is_file() && !p.starts_with(&v.root))
}
struct Git<'a> {
    s: &'a Service,
    v: &'a Vault,
    exe: PathBuf,
}
impl<'a> Git<'a> {
    fn open(s: &'a Service) -> Result<Self> {
        Ok(Self {
            s,
            v: &s.v,
            exe: executable(&s.v).context(NO_GIT)?,
        })
    }
    fn raw(
        &self,
        args: &[&str],
        allowed: &[i32],
        network: Option<(&str, &str)>,
    ) -> Result<Vec<u8>> {
        self.s.check(None)?;
        let mut cmd = Command::new(&self.exe);
        cmd.current_dir(&self.v.root)
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .args([
                "--no-pager",
                "--literal-pathspecs",
                "-c",
                "core.fsmonitor=false",
                "-c",
                "core.hooksPath=/dev/null",
                "-c",
                "commit.gpgSign=false",
                "-c",
                "protocol.ext.allow=never",
                "-c",
                "core.longpaths=true",
                "-c",
                "submodule.recurse=false",
                "-c",
                "core.sshCommand=ssh -o BatchMode=yes",
            ])
            .env("GIT_TERMINAL_PROMPT", "0")
            .env("GCM_INTERACTIVE", "Never")
            .env("LC_ALL", "C")
            .env("GIT_ALLOW_PROTOCOL", "file:https:http:ssh");
        for k in [
            "GIT_DIR",
            "GIT_COMMON_DIR",
            "GIT_INDEX_FILE",
            "GIT_WORK_TREE",
            "GIT_PREFIX",
            "GIT_CONFIG_COUNT",
            "GIT_CONFIG_PARAMETERS",
            "GIT_SSH_COMMAND",
            "GIT_EXEC_PATH",
        ] {
            cmd.env_remove(k);
        }
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(0x08000000);
        }
        if let Some((alias, remote)) = network {
            let remote = clean_remote(remote)?;
            if let Some(url) = url::Url::parse(remote)
                .ok()
                .filter(|url| matches!(url.scheme(), "http" | "https"))
            {
                let net = network::Network::load(&self.v.profile)?;
                let direct = net.mode == "direct"
                    || net.bypass_local && url.host_str().is_some_and(network::local);
                if direct || net.mode == "custom" {
                    let proxy = if direct { "" } else { &net.proxy };
                    cmd.env_remove("NO_PROXY").env_remove("no_proxy").args([
                        "-c",
                        &format!("http.proxy={proxy}"),
                        "-c",
                        &format!("remote.{alias}.proxy={proxy}"),
                    ]);
                }
            }
        }
        let last = Instant::now();
        let mut child = cmd.args(args).spawn().context("无法启动 Git")?;
        let max = if args.first() == Some(&"cat-file") {
            12 * 1024 * 1024
        } else {
            8 * 1024 * 1024
        };
        let stdout = child.stdout.take().context("无法读取 Git 输出")?;
        let stderr = child.stderr.take().context("无法读取 Git 输出")?;
        let out = thread::spawn(move || take_output(stdout, max));
        let err = thread::spawn(move || take_output(stderr, 512 * 1024));
        let status = loop {
            if let Some(result) = child.try_wait()? {
                break result;
            }
            if self.s.cancelled.load(Ordering::Acquire)
                || self.s.closed.load(Ordering::Acquire)
                || last.elapsed() > Duration::from_secs(60)
            {
                let _ = child.kill();
                let _ = child.wait();
                bail!("Git 操作已停止或超时。")
            }
            thread::sleep(Duration::from_millis(8));
        };
        let b = out.join().map_err(|_| anyhow!("Git 返回异常"))??;
        ensure!(b.len() <= max, "Git 返回内容超出限制。");
        let e = err.join().map_err(|_| anyhow!("Git 返回异常"))??;
        if !status.success() && !allowed.contains(&status.code().unwrap_or(-1)) {
            let why = String::from_utf8_lossy(&e).to_ascii_lowercase();
            if why.contains("authentication")
                || why.contains("permission denied")
                || why.contains("publickey")
            {
                bail!("Git 认证失败，请检查本机凭据或 SSH 配置。")
            }
            if why.contains("identity") || why.contains("user.email") {
                bail!("请先在本机 Git 中设置提交姓名和邮箱。")
            }
            if why.contains("conflict") || String::from_utf8_lossy(&b).contains("CONFLICT") {
                bail!("拉取出现冲突，已停止推送。请在 Git 管理中处理。")
            }
            ensure!(
                network.is_none(),
                "Git 远端连接中断，请核对网络、权限和分支。"
            );
            bail!("Git 操作未完成，请检查仓库、分支及文件状态。")
        }
        Ok(b)
    }
    fn run(&self, args: &[&str]) -> Result<String> {
        self.allow(args, &[])
    }
    fn allow(&self, args: &[&str], codes: &[i32]) -> Result<String> {
        String::from_utf8(self.raw(args, codes, None)?).context("Git 返回非 UTF-8 数据")
    }
    fn root(&self) -> Result<Option<PathBuf>> {
        let dir = self.allow(&["rev-parse", "--show-toplevel"], &[128])?;
        if dir.is_empty() {
            return Ok(None);
        }
        Ok(Some(dunce::canonicalize(
            dir.trim_end_matches(['\r', '\n']),
        )?))
    }
    fn require(&self) -> Result<()> {
        ensure!(self.root()?.as_ref() == Some(&self.v.root), ROOT);
        Ok(())
    }
    fn state(&self) -> Result<V> {
        let mut state = empty();
        if self.root()?.as_ref() != Some(&self.v.root) {
            return Ok(state);
        }
        state["repository"] = true.into();
        state["remote"] = (!self.run(&["remote"])?.trim().is_empty()).into();
        let status = self.run(&[
            "status",
            "--porcelain=v2",
            "--branch",
            "-z",
            "--untracked-files=all",
            "--ignore-submodules=all",
        ])?;
        let mut rows = split_z(&status);
        let mut changes = vec![];
        let mut conflicts = vec![];
        while let Some(row) = rows.next() {
            if let Some(head) = row.strip_prefix("# branch.head ") {
                state["branch"] = head.into();
            } else if let Some(up) = row.strip_prefix("# branch.upstream ") {
                state["upstream"] = up.into();
            } else if let Some(ab) = row.strip_prefix("# branch.ab ") {
                let (a, b) = ab.split_once(" -").context(STALE)?;
                state["ahead"] = json!(a.parse::<usize>()?);
                state["behind"] = json!(b.parse::<usize>()?);
            } else if let Some(name) = row.strip_prefix("? ") {
                changes.push(json!({"path":name,"staged":".","worktree":"?"}))
            } else {
                let n = match row.as_bytes()[0] {
                    b'1' => 8,
                    b'2' => 9,
                    b'u' => 10,
                    _ => continue,
                };
                let name = row.splitn(n + 1, ' ').nth(n).context(STALE)?;
                let mut change = json!({"path":name,"staged":row.get(2..3).context(STALE)?,"worktree":row.get(3..4).context(STALE)?});
                if n == 9 {
                    change["previousPath"] = rows.next().context(STALE)?.into();
                }
                if n == 10 {
                    conflicts.push(name)
                }
                changes.push(change)
            }
        }
        state["conflictGroups"] = json!(self.groups(&conflicts)?);
        state["conflicts"] = json!(conflicts);
        state["changes"] = V::Array(changes);
        Ok(state)
    }
    fn selection(&self, file: &str) -> Result<Vec<String>> {
        policy::safe(file)?;
        let state = self.state()?;
        let item = state["changes"]
            .as_array()
            .context(ROOT)?
            .iter()
            .find(|c| c["path"] == file)
            .context("文件不在当前变更列表中")?;
        let mut paths = vec![file.to_string()];
        if let Some(p) = item["previousPath"].as_str() {
            policy::safe(p)?;
            paths.push(p.into());
        }
        Ok(paths)
    }
    fn diff(&self, file: &str) -> Result<V> {
        let files = self.selection(file)?;
        let mut message = String::new();
        for staged in [true, false] {
            let mut args = vec!["diff", "--no-ext-diff", "--no-textconv"];
            if staged {
                args.push("--cached")
            }
            args.push("--");
            args.extend(files.iter().map(String::as_str));
            let result = self.run(&args)?;
            if !result.is_empty() {
                message.push_str(if staged {
                    "已暂存差异\n"
                } else {
                    "工作区差异\n"
                });
                message.push_str(&result);
            }
        }
        if message.is_empty() {
            message = "尚未跟踪文件或没有可显示的文本差异。".into()
        }
        Ok(message.into())
    }
}
fn empty() -> V {
    json!({"installed":true,"repository":false,"branch":"","upstream":"","changes":[],"conflicts":[],"conflictGroups":[],"ahead":0,"behind":0,"remote":false})
}
impl Service {
    fn start_git(&self) -> Result<()> {
        let mut st = lock(&self.state);
        ensure!(!st.busy, "正在处理其他同步操作。");
        st.busy = true;
        self.cancelled.store(false, Ordering::Release);
        Ok(())
    }
    pub fn git(&self, op: &str, args: &[V]) -> Result<V> {
        self.start_git()?;
        let result = (|| {
            self.check(None)?;
            if op == "state" && executable(&self.v).is_none() {
                let mut s = empty();
                s["installed"] = false.into();
                return Ok(s);
            }
            let git = Git::open(self)?;
            let arg = |i: usize| args.get(i).unwrap_or(&V::Null);
            match op {
                "state" => git.state(),
                "diff" => git.diff(text(arg(0))?),
                "act" => {
                    let _guard = self.v.write_lock()?;
                    git.act(text(arg(0))?, arg(1).as_str().unwrap_or(""))
                }
                "conflict" => git.conflict(text(arg(1))?),
                "resolve-conflict" => {
                    let _guard = self.v.write_lock()?;
                    git.resolve(arg(1))
                }
                "history" => git.history(text(arg(1))?),
                "history-version" => git.version(text(arg(1))?, text(arg(2))?),
                _ => bail!("未知 Git 操作"),
            }
        })();
        lock(&self.state).busy = false;
        result
    }
    pub(super) fn run_git(&self, c: &Config) -> Result<usize> {
        Git::open(self)?.scoped(c)
    }
}
pub fn clone_into(folder: &Path, profile: &Path, remote: &str) -> Result<()> {
    let v = Vault::open(folder, profile)?;
    let s = Service::new(&v);
    let git = Git::open(&s)?;
    let remote = clean_remote(remote)?;
    ensure!(
        fs::read_dir(&v.root)?.next().is_none() && git.root()?.is_none(),
        "请选择独立空目录。"
    );
    git.raw(
        &["clone", "--no-local", "--", remote, "."],
        &[],
        Some(("origin", remote)),
    )?;
    git.require()
}
