use super::*;
use anyhow::{ensure, Context, Result};
#[cfg(desktop)]
use dotmorn_vault::{assets, ext, filename, files};
use std::io::{Read, Seek, SeekFrom};
use tauri::http::{Request as HttpRequest, Response};
#[cfg(desktop)]
use tauri_plugin_clipboard_manager::ClipboardExt;
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons};
#[cfg(desktop)]
use tauri_plugin_opener::OpenerExt;

#[cfg(desktop)]
pub fn folder(window: &WebviewWindow, title: &str) -> Result<Option<std::path::PathBuf>> {
    window
        .dialog()
        .file()
        .set_parent(window)
        .set_title(title)
        .blocking_pick_folder()
        .map(|p| p.into_path().map_err(Into::into))
        .transpose()
}
pub fn confirm(w: &WebviewWindow, text: String) -> bool {
    w.dialog()
        .message(text)
        .title("DotMorn One")
        .buttons(MessageDialogButtons::OkCancel)
        .blocking_show()
}
pub fn file(window: &WebviewWindow, d: &str, r: &Request) -> Result<V> {
    let engine = window.state::<Engine>();
    #[cfg(desktop)]
    let first = r.value(0);
    match (d, r.op.as_str()) {
        #[cfg(target_os = "linux")]
        ("files", "media-part") => media_part(&engine, r),
        #[cfg(desktop)]
        ("work", "editorClipboard") => {
            ensure!(window.is_focused()?, "请先激活编辑窗口");
            match r.string(0)? {
                "read" => {
                    let data = window.clipboard().read_text()?;
                    ensure!(data.len() <= 16 * assets::MIB, "内容过大");
                    Ok(data.into())
                }
                "write" => {
                    let data = r.string(1)?;
                    ensure!(data.len() <= 16 * assets::MIB, "内容过大");
                    window.clipboard().write_text(data)?;
                    Ok(V::Null)
                }
                _ => anyhow::bail!("无效剪贴板操作"),
            }
        }
        #[cfg(desktop)]
        ("work", "cloneVault") => {
            let Some(base) = folder(window, crate::i18n::text("cloneVault"))? else {
                return Ok(V::Null);
            };
            engine.clone_vault(&base, r.string(0)?)
        }
        #[cfg(desktop)]
        ("vault", "choose") => {
            let Some(base) = folder(
                window,
                if first.is_null() {
                    crate::i18n::text("openVault")
                } else {
                    crate::i18n::text("newVault")
                },
            )?
            else {
                return Ok(V::Null);
            };
            engine.choose(&base, first)
        }
        #[cfg(desktop)]
        ("work", "libraryFolder") => {
            let session = engine.session()?;
            ensure!(session.id == r.string(0)?, "笔记库已切换");
            let dir = if r.value(1) == true {
                session.vault.area("index-rust")?
            } else {
                session.vault.root.clone()
            };
            window
                .opener()
                .open_path(dir.to_string_lossy(), None::<&str>)?;
            Ok(V::Null)
        }
        #[cfg(desktop)]
        ("work", "copyCode") => {
            let text = r.string(0)?;
            ensure!(text.len() <= 4 * assets::MIB, "片段过大");
            window.clipboard().write_text(text)?;
            Ok(V::Null)
        }
        ("knowledge", "create-inbox-task" | "import-inbox-tasks")
            if r.value(1)["parentTask"].is_null() =>
        {
            let choices = engine.inbox_selection()?;
            if !choices.is_empty() {
                let selected = choices
                    .iter()
                    .find(|path| {
                        confirm(
                            window,
                            crate::i18n::text("inboxChoice").replace("{{path}}", &path.to_string()),
                        )
                    })
                    .context("未选择收件箱")?;
                engine.choose_inbox(r.string(0)?, selected)?;
            }
            engine.task_request(r)
        }
        #[cfg(desktop)]
        ("link", "open") => {
            let target = tauri::Url::parse(r.string(0)?)?;
            ensure!(
                matches!(target.scheme(), "http" | "https") && target.has_host(),
                "仅支持网页链接"
            );
            window.opener().open_url(target.as_str(), None::<&str>)?;
            Ok(V::Null)
        }
        #[cfg(desktop)]
        ("work", "fileTool") if r.value(2) != "duplicate" => {
            let session = engine.session()?;
            session.authorize(r.string(0)?)?;
            let name = r.string(1)?;
            let p = session.vault.resolve(name)?;
            ensure!(p.exists(), "文件不存在");
            let value = match r.string(2)? {
                #[cfg(desktop)]
                "reveal" => {
                    window.opener().reveal_item_in_dir(&p)?;
                    return Ok(json!(""));
                }
                "relative" => name.to_string(),
                "absolute" => p.to_string_lossy().to_string(),
                "link" if ext(name) == "md" => format!(
                    "[[{}{}]]",
                    if name.contains('/') { "" } else { "./" },
                    &name[..name.len() - 3]
                ),
                _ => anyhow::bail!("此平台不支持该操作"),
            };
            window.clipboard().write_text(value)?;
            Ok(json!(""))
        }
        #[cfg(desktop)]
        ("work", "backups") if r.value(1)["kind"] == "choose" => {
            let session = engine.session()?;
            session.authorize(r.string(0)?)?;
            if let Some(dir) = folder(window, crate::i18n::text("backupPath"))? {
                let _guard = session.writing()?;
                session.vault.choose_backup(&dir)?;
            }
            session.vault.backups(&json!({"kind":"list"}))
        }
        ("files", "finishAssets") => {
            let s = engine.session()?;
            let results = s.finish_assets(r.string(0)?, &|msg| confirm(window, msg))?;
            s.jobs.changed(vec![], true);
            (engine.notify)("sync:saved", vec![json!(s.vault.root)]);
            Ok(results)
        }
        #[cfg(desktop)]
        ("files", "assetSave") => {
            let session = engine.session()?;
            session.authorize(r.string(0)?)?;
            let name = r.string(1)?;
            ensure!(assets::supported(&ext(name)), "无效附件");
            if let Some(target) = window
                .dialog()
                .file()
                .set_parent(window)
                .set_file_name(filename(name))
                .blocking_save_file()
            {
                session.check()?;
                let target = target.into_path()?;
                ensure!(
                    ext(&target.to_string_lossy()) == ext(name),
                    "请保留原扩展名"
                );
                files::copy_exclusive(&session.vault.resolve(name)?, &target)?;
            }
            Ok(V::Null)
        }
        #[cfg(desktop)]
        ("files", "open-attachment") => {
            let session = engine.session()?;
            let name = files::resolve_link(r.string(0)?, r.string(1)?)?;
            let suffix = ext(&name);
            ensure!(
                assets::image_mime(&suffix).is_some()
                    || assets::media_mime(&suffix).is_some()
                    || matches!(
                        suffix.as_str(),
                        "pdf" | "txt" | "docx" | "xlsx" | "pptx" | "odt" | "csv" | "zip"
                    ),
                "此类型仅支持安全预览或定位文件"
            );
            let p = session.vault.resolve(&name)?;
            ensure!(p.is_file(), "找不到附件");
            window
                .opener()
                .open_path(p.to_string_lossy(), None::<&str>)?;
            Ok(V::Null)
        }
        _ => engine.execute(d, r),
    }
}

#[cfg(target_os = "linux")]
fn media_part(engine: &Engine, r: &Request) -> Result<V> {
    use std::os::unix::fs::MetadataExt;
    // WebKitGTK does not route a custom media scheme through the WebView.
    // Only a session-bound preview handle is accepted; never a file path.
    let token = r.string(0)?;
    let offset = r.decode::<u64>(1)?;
    let session = engine.session()?;
    let (path, mime) = session.media_file(token)?;
    let mut f = std::fs::File::open(&path)?;
    let meta = f.metadata()?;
    let size = meta.len();
    ensure!(
        meta.is_file() && offset < size && size <= 96 * assets::MIB as u64,
        "内置预览支持 96 MiB 以内的非空音视频"
    );
    let identity = |m: &std::fs::Metadata| {
        format!(
            "{}:{}:{}:{}:{}",
            m.dev(),
            m.ino(),
            m.len(),
            m.mtime(),
            m.mtime_nsec()
        )
    };
    let stamp = identity(&meta);
    if offset != 0 {
        ensure!(r.string(2)? == stamp, "媒体文件已变化");
    }
    let mut part = vec![0; (size - offset).min(assets::MIB as u64) as usize];
    f.seek(SeekFrom::Start(offset))?;
    f.read_exact(&mut part)?;
    ensure!(
        session.media_file(token)?.0 == path && identity(&path.metadata()?) == stamp,
        "媒体文件已变化"
    );
    Ok(json!({"data":assets::as_base64(&part),"stamp":stamp,"size":size,"mime":mime}))
}

pub fn media(app: &tauri::AppHandle, request: HttpRequest<Vec<u8>>) -> Result<Response<Vec<u8>>> {
    let token = request.uri().path().trim_start_matches('/');
    ensure!(
        matches!(request.method().as_str(), "GET" | "HEAD"),
        "不支持的方法"
    );
    let session = app.state::<Engine>().session()?;
    let (p, mime) = session.media_file(token)?;
    let mut f = std::fs::File::open(p)?;
    let len = f.metadata()?.len();
    let range = request.headers().get("range").and_then(|v| v.to_str().ok());
    let mut res = Response::builder()
        .header("Content-Type", mime)
        .header("Accept-Ranges", "bytes")
        .header("Cache-Control", "no-store")
        .header("X-Content-Type-Options", "nosniff");
    if request.method() == "HEAD" {
        return Ok(res.header("Content-Length", len).body(vec![])?);
    }
    let (start, end) = if let Some(v) = range {
        let (l, r) = v
            .strip_prefix("bytes=")
            .and_then(|s| s.split_once('-'))
            .context("无效媒体区间")?;
        if l.is_empty() {
            (len.saturating_sub(r.parse()?), len)
        } else {
            (
                l.parse()?,
                if r.is_empty() {
                    len
                } else {
                    r.parse::<u64>()?.saturating_add(1).min(len)
                },
            )
        }
    } else {
        (0, len)
    };
    if start >= end {
        return Ok(res
            .status(416)
            .header("Content-Range", format!("bytes */{len}"))
            .body(vec![])?);
    }
    let end = end.min(start + 4 * 1024 * 1024);
    if range.is_some() || end < len {
        res = res
            .status(206)
            .header("Content-Range", format!("bytes {start}-{}/{len}", end - 1));
    }
    let mut buf = vec![0; (end - start) as usize];
    f.seek(SeekFrom::Start(start))?;
    f.read_exact(&mut buf)?;
    Ok(res.header("Content-Length", buf.len()).body(buf)?)
}
