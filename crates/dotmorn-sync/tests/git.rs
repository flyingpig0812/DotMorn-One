#![cfg(not(any(target_os = "android", target_os = "ios")))]
use anyhow::{Context, Result};
use dotmorn_sync::{git::clone_into, Service};
use dotmorn_vault::Vault;
use serde_json::{json, Value as V};
use std::{
    fs,
    path::{Path, PathBuf},
    process::Command,
};
fn run(root: &Path, args: &[&str], good: bool) -> String {
    let out = Command::new("git")
        .args([
            "-c",
            "commit.gpgSign=false",
            "-c",
            "core.hooksPath=/dev/null",
            "-c",
            "core.autocrlf=false",
        ])
        .current_dir(root)
        .args(args)
        .output()
        .unwrap();
    assert_eq!(
        out.status.success(),
        good,
        "{args:?}: {}",
        String::from_utf8_lossy(&out.stderr)
    );
    String::from_utf8_lossy(&out.stdout).trim_end().to_owned()
}
fn git(root: &Path, args: &[&str]) -> String {
    run(root, args, true)
}
struct Repo {
    temp: tempfile::TempDir,
    root: PathBuf,
    profile: PathBuf,
    service: Service,
}
impl Repo {
    fn new() -> Result<Self> {
        let temp = tempfile::tempdir()?;
        let root = temp.path().join("知识库");
        let profile = temp.path().join("配置");
        fs::create_dir(&root)?;
        fs::create_dir(&profile)?;
        let service = Service::new(&Vault::open(&root, &profile)?);
        assert_eq!(service.git("state", &[])?["repository"], false);
        git(&root, &["init", "-b", "main"]);
        identity(&root);
        Ok(Self {
            temp,
            root,
            profile,
            service,
        })
    }
    fn act(&self, kind: &str, value: &str) -> Result<V> {
        self.service.git("act", &[kind.into(), value.into()])
    }
    fn state(&self) -> Result<V> {
        self.service.git("state", &[])
    }
    fn write(&self, file: &str, data: &str) {
        fs::write(self.root.join(file), data).unwrap();
    }
}
fn identity(root: &Path) {
    for (key, value) in [
        ("user.name", "Test"),
        ("user.email", "local@example.invalid"),
        ("core.autocrlf", "false"),
        ("commit.gpgSign", "false"),
    ] {
        git(root, &["config", key, value]);
    }
}
fn commit(root: &Path, title: &str) {
    git(root, &["add", "-A"]);
    git(root, &["commit", "-m", title]);
}

#[test]
fn real_git_branch_scoped_sync_history_clone_and_staging() -> Result<()> {
    let repo = Repo::new()?;
    let root = &repo.root;
    let s = &repo.service;
    let a = "一 个文件.md";
    let b = "重命名.md";
    repo.write(a, "original");
    let state = repo.act("stage", a)?;
    assert_eq!(state["changes"][0]["staged"], "A");
    assert!(s
        .git("diff", &[a.into()])?
        .as_str()
        .unwrap()
        .contains("original"));
    repo.act("unstage", a)?;
    repo.act("stage", a)?;
    repo.act("commit", "initial")?;
    let head = git(root, &["rev-parse", "HEAD"]);
    git(root, &["mv", "--", a, b]);
    repo.act("commit", "rename")?;
    let history = s.git("history", &[V::Null, b.into()])?;
    assert_eq!(history["entries"][1]["path"], a, "{history}");
    let version = s.git("history-version", &[V::Null, b.into(), head.into()])?;
    assert_eq!(version["text"], "original");
    assert!(s
        .git("history-version", &[V::Null, b.into(), "HEAD".into()])
        .is_err());
    let remote = repo.temp.path().join("bare.git");
    git(
        root,
        &["init", "--bare", "-b", "main", remote.to_str().unwrap()],
    );
    assert!(repo.act("connect", "--bad").is_err());
    repo.act("connect", remote.to_str().unwrap())?;
    repo.act("push", "")?;
    let clone = repo.temp.path().join("克隆 2");
    fs::create_dir(&clone)?;
    clone_into(&clone, &repo.profile, remote.to_str().unwrap())?;
    identity(&clone);
    assert!(clone_into(&clone, &repo.profile, remote.to_str().unwrap()).is_err());
    let cfg = s.request(
        &json!({"kind":"configure","config":{"provider":"git","autoCommit":true,"auto":true}}),
    );
    assert_eq!(cfg["config"]["provider"], "git");
    let sync = || s.request(&json!({"kind":"preview"}));
    repo.write(b, "local");
    let reply = sync();
    assert_ne!(reply["error"], true, "{reply}");
    assert_eq!(git(root, &["show", &format!("origin/main:{b}")]), "local");
    git(&clone, &["pull", "--ff-only"]);
    fs::write(clone.join(b), "elsewhere")?;
    commit(&clone, "remote");
    git(&clone, &["push"]);
    let reply = sync();
    assert_eq!(reply["changed"], true, "{reply}");
    assert_eq!(fs::read_to_string(root.join(b))?, "elsewhere");
    repo.write(b, "staged");
    repo.act("stage", b)?;
    repo.write(b, "dirty");
    assert_eq!(sync()["error"], true);
    assert_eq!(git(root, &["show", &format!(":{b}")]), "staged");
    repo.act("unstage", b)?;
    fs::remove_file(root.join(b))?;
    assert_eq!(sync()["error"], true);
    repo.write(b, "elsewhere");
    repo.write("config.json", "{}");
    assert_eq!(sync()["error"], true);
    assert_eq!(repo.state()?["changes"][0]["worktree"], "?");
    let nested = root.join("sub");
    fs::create_dir(&nested)?;
    let nested = Service::new(&Vault::open(&nested, &repo.profile)?);
    assert_eq!(nested.git("state", &[])?["repository"], false);
    assert!(nested.git("act", &["initialize".into()]).is_err());
    Ok(())
}

#[test]
fn content_rename_delete_and_binary_conflicts() -> Result<()> {
    for case in ["content", "rename-rename", "modify-delete", "attachment"] {
        let repo = Repo::new()?;
        let root = &repo.root;
        let s = &repo.service;
        let a = if case == "attachment" {
            "a.png"
        } else {
            "A.md"
        };
        let left = if case == "rename-rename" {
            "left.md"
        } else {
            a
        };
        repo.write(a, "original");
        commit(root, "base");
        git(root, &["switch", "-c", "other"]);
        match case {
            "rename-rename" => {
                git(root, &["mv", a, "right.md"]);
            }
            "modify-delete" => fs::remove_file(root.join(a))?,
            _ => repo.write(a, "theirs"),
        };
        commit(root, "incoming");
        git(root, &["switch", "main"]);
        if a != left {
            git(root, &["mv", a, left]);
        } else {
            repo.write(a, "ours")
        }
        commit(root, "ours");
        run(root, &["merge", "--no-edit", "other"], false);
        let state = repo.state()?;
        let group = &state["conflictGroups"][0];
        assert_eq!(
            group["kind"],
            if case == "attachment" {
                "content"
            } else {
                case
            },
            "{state}"
        );
        let get = || s.git("conflict", &[V::Null, group["path"].clone()]);
        let conflict = get()?;
        let mut revisions = json!({});
        for (file, note) in conflict["current"].as_object().context("working")? {
            revisions[file] = note["revision"].clone();
        }
        let mut input = json!({"path":group["path"],"fingerprint":conflict["fingerprint"],"targetPath":left,"revisions":revisions,"text":conflict["ours"]});
        let apply = |r: &V| s.git("resolve-conflict", &[V::Null, r.clone()]);
        let mut stale = input.clone();
        stale["fingerprint"] = "outdated".into();
        assert!(apply(&stale).is_err());
        if case == "content" {
            let old = fs::read(root.join(a))?;
            repo.write(a, "edited");
            assert!(apply(&input).is_err());
            fs::write(root.join(a), old)?;
            input["text"] = "合并结果".into();
        }
        if case == "attachment" {
            let mut bad = input.clone();
            bad["text"] = "b3RoZXI=".into();
            assert!(apply(&bad).is_err());
            input["bothPath"] = "copy.png".into();
        }
        if case == "modify-delete" {
            input["text"] = V::Null;
            input["targetPath"] = V::Null;
            assert!(apply(&input).is_err());
            input["confirmDelete"] = true.into();
        }
        let response = apply(&input)?;
        assert_eq!(response["state"]["conflicts"], json!([]), "{response}");
        match case {
            "attachment" => {
                assert_eq!(fs::read(root.join("copy.png"))?, b"theirs");
                assert_eq!(fs::read(root.join(a))?, b"ours");
            }
            "modify-delete" => assert!(!root.join(a).exists()),
            "rename-rename" => assert!(root.join(left).exists() && !root.join("right.md").exists()),
            _ => assert_eq!(fs::read_to_string(root.join(a))?, "合并结果"),
        }
    }
    Ok(())
}
