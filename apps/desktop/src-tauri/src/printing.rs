//! Read-only print windows have no main-window command access. Their private
//! origin serves one sanitized HTML document for a single navigation.
use super::*;
use anyhow::{ensure, Context, Result};
use dotmorn_vault::{self as vault, transfer::Plan};
use std::{
    collections::HashMap,
    sync::{mpsc, Mutex},
    time::Duration,
};
use tauri::{http::Response, webview::PageLoadEvent, AppHandle, WebviewUrl, WebviewWindowBuilder};
#[derive(Default)]
pub struct Pages(Mutex<HashMap<String, String>>);
pub fn page(app: &AppHandle, label: &str, path: &str) -> Response<Vec<u8>> {
    let id = path.trim_start_matches('/');
    if label == id && id.starts_with("print-") {
        if let Some(html) = app.state::<Pages>().0.lock().unwrap().remove(id) {
            return Response::builder()
                .header("content-type", "text/html; charset=utf-8")
                .header("cache-control", "no-store")
                .header("x-content-type-options", "nosniff")
                .body(html.into_bytes())
                .unwrap();
        }
    }
    Response::builder().status(404).body(Vec::new()).unwrap()
}
pub fn print(app: &AppHandle, plan: &Plan) -> Result<Option<Vec<u8>>> {
    let label = format!("print-{}", vault::id());
    let base = if cfg!(windows) {
        "http://dt-print.localhost"
    } else {
        "dt-print://localhost"
    };
    let url = tauri::Url::parse(&format!("{base}/{label}"))?;
    let html = plan.html.as_ref().context("没有可打印的页面")?;
    let (send, recv) = mpsc::sync_channel(1);
    let builder = WebviewWindowBuilder::new(app, &label, WebviewUrl::External(url.clone()))
        .title(crate::i18n::text("printTitle"))
        .inner_size(860., 1000.)
        .visible(false)
        .on_navigation(move |u| *u == url)
        .on_page_load(move |_, event| {
            if matches!(event.event(), PageLoadEvent::Finished) {
                let _ = send.try_send(());
            }
        });
    let pages = app.state::<Pages>();
    pages.0.lock().unwrap().insert(label.clone(), html.clone());
    let result = (|| -> Result<Option<Vec<u8>>> {
        #[cfg(windows)]
        let builder = panes::configure(app, builder);
        let win = builder.build()?;
        let paper = (|| -> Result<Option<Vec<u8>>> {
            recv.recv_timeout(Duration::from_secs(25))
                .context("打印页面加载超时")?;
            ensure!(
                !pages.0.lock().unwrap().contains_key(&label),
                "未能读取打印内容"
            );
            #[cfg(windows)]
            if plan.kind == "pdf" {
                return Ok(Some(pdf(&win, &plan.paper)?));
            }
            win.show()?;
            win.set_focus()?;
            win.print()?;
            Ok(None)
        })();
        if paper.is_err() || matches!(paper, Ok(Some(_))) {
            let _ = win.destroy();
        }
        paper
    })();
    pages.0.lock().unwrap().remove(&label);
    result
}

#[cfg(windows)]
fn pdf(win: &WebviewWindow, paper: &V) -> Result<Vec<u8>> {
    use webview2_com::{
        Microsoft::Web::WebView2::Win32::{ICoreWebView2Environment6, ICoreWebView2_7},
        PrintToPdfCompletedHandler,
    };
    use windows_core::{Interface, HSTRING};
    let dir = tempfile::tempdir()?;
    let file = dir.path().join("document.pdf");
    let dest = HSTRING::from(file.as_os_str());
    let margin = paper["margin"].as_f64().unwrap_or(16.) / 25.4;
    let (width, height) = if paper["size"] == "Letter" {
        (8.5, 11.)
    } else {
        (210. / 25.4, 297. / 25.4)
    };
    let (tx, rx) = mpsc::channel();
    win.with_webview(move |view| {
        let done = tx.clone();
        // The controller is accessed only on its creating thread. Completion
        // passes just a boolean to the waiting worker, never a COM pointer.
        let started = (|| -> windows_core::Result<()> {
            unsafe {
                let web: ICoreWebView2_7 = view.controller().CoreWebView2()?.cast()?;
                let env: ICoreWebView2Environment6 = view.environment().cast()?;
                let prefs = env.CreatePrintSettings()?;
                prefs.SetPageWidth(width)?;
                prefs.SetPageHeight(height)?;
                prefs.SetMarginTop(margin)?;
                prefs.SetMarginLeft(margin)?;
                prefs.SetMarginRight(margin)?;
                prefs.SetMarginBottom(margin)?;
                prefs.SetShouldPrintBackgrounds(true)?;
                // CSS counters avoid exposing the internal page URL.
                prefs.SetShouldPrintHeaderAndFooter(false)?;
                let callback = PrintToPdfCompletedHandler::create(Box::new(move |status, ok| {
                    let _ = done.send(status.is_ok() && ok);
                    Ok(())
                }));
                web.PrintToPdf(&dest, &prefs, &callback)?;
            }
            Ok(())
        })();
        if started.is_err() {
            let _ = tx.send(false);
        }
    })?;
    if !rx
        .recv_timeout(Duration::from_secs(90))
        .context("生成 PDF 超时")?
    {
        return Err(anyhow::anyhow!("WebView2 未能生成 PDF。"));
    }
    let data = vault::limited(&file, 256 * 1024 * 1024)?;
    ensure!(
        data.starts_with(b"%PDF-") && data.windows(5).rev().take(2048).any(|s| s == b"%%EOF"),
        "PDF 内容不完整"
    );
    Ok(data)
}
