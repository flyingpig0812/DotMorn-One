//! Open requests originate in process arguments or OS activation only. The
//! renderer can consume one request but cannot pass arbitrary filesystem paths.
use super::*;
use anyhow::{ensure, Context, Result};
use std::{
    collections::VecDeque,
    path::{Path, PathBuf},
    sync::Mutex,
};
use tauri::AppHandle;
#[derive(Default)]
pub struct Incoming(Mutex<VecDeque<PathBuf>>);
pub fn receive(app: &AppHandle, items: impl IntoIterator<Item = PathBuf>) {
    let Some(q) = app.try_state::<Incoming>() else {
        return;
    };
    let mut q = q.0.lock().unwrap_or_else(|e| e.into_inner());
    for f in items {
        #[cfg(windows)]
        notifications::receive(app, &f);
        if q.len() >= 64 {
            break;
        }
        if f.is_absolute()
            && f.to_str()
                .is_some_and(|s| matches!(dotmorn_vault::ext(s).as_str(), "md" | "canvas" | "base"))
            && !q.contains(&f)
        {
            q.push_back(f)
        }
    }
    if !q.is_empty() {
        drop(q);
        let _ = app.emit_to("main", "work:open-file", Vec::<V>::new());
    }
}
fn relative(root: &Path, p: &Path) -> Result<String> {
    let path = p
        .strip_prefix(root)?
        .to_str()
        .context("文件路径不能识别")?
        .replace('\\', "/");
    for part in path.split('/') {
        dotmorn_vault::segment(part)?;
    }
    Ok(path)
}
pub fn request(w: &WebviewWindow, r: &Request) -> Result<V> {
    let incoming = w.state::<Incoming>();
    let e = w.state::<Engine>();
    let mut q = incoming.0.lock().unwrap_or_else(|e| e.into_inner());
    if r.op == "has-associated" {
        return Ok((!q.is_empty()).into());
    }
    let Some(input) = q.pop_front() else {
        return Ok(V::Null);
    };
    drop(q);
    dotmorn_vault::regular(&input)
        .context("无法打开文件，请检查文件是否已移动、删除或无权访问。")?;
    let p = dunce::canonicalize(&input)?;
    if let Ok(current) = e.session() {
        if p.starts_with(&current.vault.root) {
            let file = relative(&current.vault.root, &p)?;
            ensure!(current.vault.resolve(&file)? == p, "文件路径已变化");
            current.check()?;
            return Ok(json!({"root":current.vault.root,"path":file}));
        }
    }
    let parent = p.parent().context("无效的本地文件")?;
    let file = relative(parent, &p)?;
    ensure!(parent.parent().is_some(), "请先选择独立的笔记库目录。");
    if !files::confirm(
        w,
        crate::i18n::text("outsideVault")
            .replacen("{{path}}", &parent.display().to_string(), 1)
            .replacen("{{file}}", &file, 1),
    ) {
        return Ok(V::Null);
    }
    dotmorn_vault::regular(&input)?;
    ensure!(dunce::canonicalize(&input)? == p, "文件位置已变化");
    Ok(json!({"root":parent,"path":file,"workspace":e.open(parent)?}))
}
