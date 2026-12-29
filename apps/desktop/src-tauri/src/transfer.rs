use super::*;
use anyhow::{Context, Result};
use dotmorn_vault::transfer::Plan;
use std::path::PathBuf;
use tauri_plugin_clipboard_manager::ClipboardExt;

fn choose(w: &WebviewWindow, import: bool) -> Result<Option<PathBuf>> {
    #[cfg(debug_assertions)]
    if std::env::var_os("DOTMORN_TEST_PICKER").is_some() {
        let path = PathBuf::from(std::env::var_os("DOTMORN_PROFILE").context("需要测试目录")?);
        let parent = path.parent().context("缺少测试目录")?;
        anyhow::ensure!(
            parent
                .file_name()
                .and_then(|n| n.to_str())
                .is_some_and(|n| n.starts_with("dotmorn-test-")),
            "需要专用的测试目录"
        );
        return Ok(Some(parent.join(if import {
            "imports"
        } else {
            "exports"
        })));
    }
    files::folder(
        w,
        if import {
            crate::i18n::text("importPath")
        } else {
            crate::i18n::text("exportPath")
        },
    )
}
pub fn handle(w: &WebviewWindow, r: &Request) -> Result<V> {
    let engine = w.state::<Engine>();
    let s = engine.session()?;
    s.authorize(r.string(0)?)?;
    let req = r.value(1);
    let cancel = json!({"rows":[],"message":"已取消，未写入文件"});
    let pending = || s.transfer.lock().map_err(|_| anyhow::anyhow!("预览已过期"));
    if req["token"].is_null() {
        *pending()? = None;
        let dir = if req["format"] == "import" {
            let Some(folder) = choose(w, true)? else {
                return Ok(cancel);
            };
            Some(folder)
        } else {
            None
        };
        let plan = Plan::new(&s.vault, req, dir.as_deref(), || s.check())?;
        let out = plan.preview()?;
        s.check()?;
        *pending()? = Some(plan);
        return Ok(out);
    }
    let plan = pending()?.take().context("预览已失效，请重新预检。")?;
    plan.verify(&s.vault, req)?;
    if matches!(plan.kind.as_str(), "plain" | "rich") {
        let text = plan.text.as_deref().context("请选择内容")?;
        if let Some(html) = &plan.html {
            w.clipboard().write_html(html.as_str(), Some(text))?
        } else {
            w.clipboard().write_text(text)?
        }
        return Ok(plan.message("已复制选定内容"));
    }
    if plan.kind == "print" || (!cfg!(windows) && plan.kind == "pdf") {
        printing::print(w.app_handle(), &plan)?;
        return Ok(plan.message("请在系统打印窗口选择打印机或存储为 PDF。"));
    }
    let copy = plan.kind == "import";
    let parent = if copy {
        s.vault.root.clone()
    } else {
        let Some(folder) = choose(w, false)? else {
            return Ok(cancel);
        };
        folder
    };
    let pdf = if plan.kind == "pdf" {
        printing::print(w.app_handle(), &plan)?
    } else {
        None
    };
    let _guard = if copy { Some(s.writing()?) } else { None };
    let reply = plan.deliver(&s.vault, req, &parent, pdf.as_deref(), || s.check())?;
    if copy && reply["failed"].as_array().is_some_and(|v| v.is_empty()) {
        s.jobs.changed(vec![], true);
    }
    Ok(reply)
}
