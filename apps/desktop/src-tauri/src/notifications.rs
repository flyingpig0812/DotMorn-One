//! Installed Windows builds use a local COM activator so Action Center clicks
//! still work after the main window and even the whole application have exited.
//! No note text or path is ever put in the launch string.
use super::*;
use anyhow::{ensure, Result};
use dotmorn_vault as vault;
use serde::Deserialize;
use std::{collections::VecDeque, path::Path, sync::Mutex};
use tauri::AppHandle;
use windows::{
    core::HSTRING,
    Data::Xml::Dom::XmlDocument,
    UI::Notifications::{
        NotificationSetting, ToastNotification, ToastNotificationManager, ToastNotifier,
    },
};
use windows_registry::CURRENT_USER;

mod activation;
pub use activation::serve;
const AUMID: &str = "app.dotmorn.one";
const CLSID: &str = "{B7318791-B69C-4B57-80F7-3883E38CB5A6}";
const PREFIX: &str = "--dotmorn-reminder=";
const FILE: &str = "notification-actions.json";
const MAX: usize = 32;
const DAY: i64 = 86_400_000;

// Never let a portable executable (or an isolated validation profile) borrow
// another installation's COM identity. The installer owns both registry keys.
pub fn installed() -> bool {
    if std::env::var_os("DOTMORN_PROFILE").is_some() {
        return false;
    }
    let Ok(exe) = std::env::current_exe() else {
        return false;
    };
    let Some(path) = dunce::simplified(&exe).to_str() else {
        return false;
    };
    let read = |key: &str, name: &str| CURRENT_USER.open(key).and_then(|k| k.get_string(name));
    read(
        &format!(r"Software\Classes\AppUserModelId\{AUMID}"),
        "CustomActivator",
    )
    .is_ok_and(|s| s.eq_ignore_ascii_case(CLSID))
        && read(
            &format!(r"Software\Classes\CLSID\{CLSID}\LocalServer32"),
            "",
        )
        .is_ok_and(|s| s.eq_ignore_ascii_case(&format!("\"{path}\" --dotmorn-notification-server")))
}

#[derive(Serialize, Deserialize)]
struct Action {
    id: String,
    library: String,
    filter: Option<String>,
    at: i64,
}

fn token(value: &str) -> Option<String> {
    let id = uuid::Uuid::parse_str(value).ok()?;
    (id.get_version_num() == 4 && id.to_string() == value).then(|| value.to_owned())
}

#[derive(Default)]
pub struct Activations(Mutex<VecDeque<String>>);

fn records(dir: &Path, now: i64) -> Result<VecDeque<Action>> {
    let file = dir.join(FILE);
    if !file.try_exists()? {
        return Ok(VecDeque::new());
    }
    vault::regular(&file)?;
    let mut rows: VecDeque<Action> = serde_json::from_slice(&vault::limited(&file, 32 * 1024)?)?;
    rows.retain(|r| {
        (0..DAY).contains(&now.saturating_sub(r.at))
            && token(&r.id).is_some()
            && matches!(r.filter.as_deref(), None | Some("已逾期" | "今天到期"))
    });
    while rows.len() > MAX {
        rows.pop_front();
    }
    Ok(rows)
}

impl Activations {
    fn issue(
        &self,
        dir: &Path,
        library: &str,
        filter: Option<&str>,
        send: impl FnOnce(&str) -> Result<()>,
    ) -> Result<String> {
        let _guard = self.0.lock().unwrap_or_else(|e| e.into_inner());
        let at = vault::now();
        let mut rows = records(dir, at)?;
        let previous = json!(rows);
        let id = vault::id();
        rows.push_back(Action {
            id: id.clone(),
            library: library.into(),
            filter: filter.map(str::to_owned),
            at,
        });
        if rows.len() > MAX {
            rows.pop_front();
        }
        vault::atomic_json(&dir.join(FILE), &json!(rows))?;
        // Keep the activation available to an immediate click, but never
        // evict a legitimate action if Windows rejects the new toast.
        if let Err(error) = send(&id) {
            vault::atomic_json(&dir.join(FILE), &previous)?;
            return Err(error);
        }
        Ok(id)
    }

    fn accept(&self, arg: &str) -> bool {
        let Some(id) = arg.strip_prefix(PREFIX).and_then(token) else {
            return false;
        };
        let mut pending = self.0.lock().unwrap_or_else(|e| e.into_inner());
        if pending.contains(&id) {
            return false;
        }
        if pending.len() >= MAX {
            pending.pop_front();
        }
        pending.push_back(id);
        true
    }

    fn take(&self, dir: &Path, library: &str) -> Result<Option<Action>> {
        let mut pending = self.0.lock().unwrap_or_else(|e| e.into_inner());
        if pending.is_empty() {
            return Ok(None);
        }
        let mut rows = records(dir, vault::now())?;
        let mut selected = None;
        let mut changed = false;
        for id in pending.iter() {
            if let Some(index) = rows.iter().position(|r| r.id == *id) {
                let action = rows.remove(index).unwrap();
                changed = true;
                if action.library == library {
                    selected = Some(action)
                }
            }
        }
        // Consume durably before navigation. A different current vault must
        // never be opened or silently switched by a stale notification.
        if changed {
            vault::atomic_json(&dir.join(FILE), &json!(rows))?;
        }
        pending.clear();
        Ok(selected)
    }
}

pub fn receive(app: &AppHandle, item: &Path) {
    if item
        .to_str()
        .is_some_and(|s| app.state::<Activations>().accept(s))
    {
        let _ = app.emit_to("main", "task-reminder:available", Vec::<V>::new());
    }
}

pub fn take(window: &WebviewWindow) -> Result<V> {
    ensure!(window.label() == "main", "只能由主窗口处理任务提醒");
    let engine = window.state::<Engine>();
    let session = engine.session()?;
    session.check()?;
    let Some(action) = window
        .state::<Activations>()
        .take(&engine.profile, &session.vault.key)?
    else {
        return Ok(V::Null);
    };
    session.check()?;
    Ok(json!([session.vault.root, action.filter]))
}

fn notifier() -> Result<ToastNotifier> {
    Ok(ToastNotificationManager::CreateToastNotifierWithId(
        &HSTRING::from(AUMID),
    )?)
}
// A registered installation may be running without a notification service
// (e.g. a server session). Never report it as enabled on a failed probe.
// The caller still validates the vault and propagates actual delivery errors.
pub fn permitted() -> bool {
    match notifier().and_then(|sender| Ok(sender.Setting()?)) {
        Ok(setting) => setting == NotificationSetting::Enabled,
        Err(error) => {
            eprintln!("Windows notification status unavailable: {error}");
            false
        }
    }
}

fn content(id: &str, title: &str, body: &str) -> String {
    let escape = |s: &str| {
        s.replace('&', "&amp;")
            .replace('<', "&lt;")
            .replace('>', "&gt;")
    };
    format!(
        r#"<toast launch="{}"><visual><binding template="ToastGeneric"><text>{}</text><text>{}</text></binding></visual></toast>"#,
        id,
        escape(title),
        escape(body)
    )
}

pub fn show(
    app: &AppHandle,
    library: &str,
    title: &str,
    body: &str,
    filter: Option<&str>,
) -> Result<()> {
    let engine = app.state::<Engine>();
    app.state::<Activations>()
        .issue(&engine.profile, library, filter, |id| {
            let document = XmlDocument::new()?;
            document.LoadXml(&HSTRING::from(content(id, title, body)))?;
            let toast = ToastNotification::CreateToastNotification(&document)?;
            notifier()?.Show(&toast)?;
            Ok(())
        })?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn click_is_scoped_to_one_profile_and_one_vault_and_consumed_once() -> Result<()> {
        let tmp = tempfile::tempdir()?;
        let canonical = dunce::canonicalize(tmp.path())?;
        let dir = canonical.as_path();
        let q = Activations::default();
        let id = q.issue(dir, "a", Some("今天到期"), |_| Ok(()))?;
        // Reopen with a fresh process state, as in a cold COM activation.
        let q = Activations::default();
        let arg = format!("{PREFIX}{id}");
        assert!(!q.accept(&format!("{arg}.md")));
        assert!(!q.accept("--dotmorn-reminder=../plan.md"));
        assert!(q.accept(&arg));
        assert!(!q.accept(&arg));
        assert_eq!(
            q.take(dir, "a")?.unwrap().filter.as_deref(),
            Some("今天到期")
        );
        assert!(q.accept(&arg));
        assert!(q.take(dir, "a")?.is_none());
        let arg = format!("{PREFIX}{}", q.issue(dir, "a", None, |_| Ok(()))?);
        assert!(q.accept(&arg));
        assert!(q.take(dir, "b")?.is_none());
        assert!(q.accept(&arg));
        assert!(q.take(dir, "a")?.is_none());
        Ok(())
    }

    #[test]
    fn bounded_expiring_actions_and_safe_xml() -> Result<()> {
        let tmp = tempfile::tempdir()?;
        let q = Activations::default();
        let dir = dunce::canonicalize(tmp.path())?;
        for _ in 0..=MAX {
            q.issue(&dir, "library", Some("已逾期"), |_| Ok(()))?;
        }
        let now = vault::now();
        let rows = records(&dir, now)?;
        assert_eq!(rows.len(), MAX);
        let rejected = q.issue(&dir, "library", None, |id| {
            assert_eq!(records(&dir, vault::now())?.back().unwrap().id, id);
            anyhow::bail!("toast rejected")
        });
        assert_eq!(rejected.unwrap_err().to_string(), "toast rejected");
        assert_eq!(json!(records(&dir, vault::now())?), json!(rows));
        assert!(records(&dir, now + DAY)?.is_empty());
        let doc = content(&rows[0].id, "<提醒>", "a&b");
        let xml = XmlDocument::new()?;
        xml.LoadXml(&HSTRING::from(doc))?;
        assert_eq!(
            xml.DocumentElement()?
                .GetAttribute(&HSTRING::from("launch"))?
                .to_string(),
            rows[0].id
        );
        Ok(())
    }
}
