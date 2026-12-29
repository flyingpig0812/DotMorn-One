//! Wayland reserves global input for the compositor. Only a confirmed portal
//! binding may be reported as active. One private bus connection owns one
//! session; replacing it, losing the bus or closing the app revokes the lease.
use super::*;
use anyhow::{bail, Context};
use dbus::{
    arg::{PropMap, Variant},
    blocking::Connection,
    Message, MessageType, Path,
};
use std::{collections::HashMap, time::Instant};
use tauri_plugin_global_shortcut::Modifiers;

const DEST: &str = "org.freedesktop.portal.Desktop";
const ROOT: &str = "/org/freedesktop/portal/desktop";
const SHORTCUTS: &str = "org.freedesktop.portal.GlobalShortcuts";
const REGISTRY: &str = "org.freedesktop.host.portal.Registry";
const REQUEST: &str = "org.freedesktop.portal.Request";
const SESSION: &str = "org.freedesktop.portal.Session";
const ID: &str = "quick-add";
const NO_PORTAL: &str =
    "此 Wayland 桌面未提供可用的全局快捷键服务。请检查桌面门户及 GlobalShortcuts 支持。";
const NOT_ALLOWED: &str =
    "Wayland 桌面未授权快捷键。请确认已安装应用菜单入口（AppImage 需集成到桌面），并检查系统授权。";
const ENDED: &str = "全局快捷键会话已结束，请重新绑定。";
const UNBOUND: &str = "系统未分配快捷键，请在桌面快捷键设置中检查授权或更换组合键。";
const TICK: Duration = Duration::from_millis(250);
const TIMEOUT: Duration = Duration::from_secs(5);
type Shortcuts = Vec<(String, PropMap)>;

pub fn required() -> bool {
    let env = |name| std::env::var(name).unwrap_or_default();
    let session = env("XDG_SESSION_TYPE");
    session.eq_ignore_ascii_case("wayland")
        || !env("WAYLAND_DISPLAY").is_empty()
        || !env("WAYLAND_SOCKET").is_empty()
        || env("GDK_BACKEND").split(',').next() == Some("wayland")
}

// KeyboardEvent.code and XKB keysyms use different spellings.
fn trigger(key: Shortcut) -> Option<String> {
    let mut parts = vec![];
    for (flag, name) in [
        (Modifiers::CONTROL, "CTRL"),
        (Modifiers::ALT, "ALT"),
        (Modifiers::SHIFT, "SHIFT"),
        (Modifiers::SUPER, "LOGO"),
    ] {
        if key.mods.contains(flag) {
            parts.push(name);
        }
    }
    if parts.is_empty() {
        return None;
    }
    let code = key.key.to_string();
    let name = match code.as_str() {
        "ArrowUp" => "Up",
        "ArrowDown" => "Down",
        "ArrowLeft" => "Left",
        "ArrowRight" => "Right",
        "Space" => "space",
        "Enter" => "Return",
        "Backspace" => "BackSpace",
        "PageDown" => "Page_Down",
        "PageUp" => "Page_Up",
        "Backquote" => "grave",
        "Minus" => "minus",
        "Equal" => "equal",
        "Comma" => "comma",
        "Period" => "period",
        "Slash" => "slash",
        "Backslash" => "backslash",
        "Semicolon" => "semicolon",
        "BracketLeft" => "bracketleft",
        "BracketRight" => "bracketright",
        "Quote" => "apostrophe",
        k @ ("Tab" | "Escape" | "Insert" | "Delete" | "End" | "Home" | "Pause") => k,
        k if k.starts_with('F') && k[1..].parse::<u8>().is_ok() => k,
        k if k.starts_with("Digit") => &k[5..],
        k if k.starts_with("Key") => {
            return Some(format!(
                "{}+{}",
                parts.join("+"),
                k[3..].to_ascii_lowercase()
            ))
        }
        _ => return None,
    };
    parts.push(name);
    Some(parts.join("+"))
}

fn current(app: &AppHandle, generation: u64) -> bool {
    app.try_state::<QuickAdd>()
        .is_some_and(|q| q.generation.load(Ordering::Acquire) == generation)
}

fn update(app: &AppHandle, generation: u64, bound: Option<&str>, error: Option<&str>) {
    if let Some(quick) = app.try_state::<QuickAdd>() {
        let mut state = lock(&quick.state);
        if !current(app, generation) {
            return;
        }
        state["pending"] = json!(false);
        state["active"] = json!(bound.is_some());
        state["trigger"] = json!(bound);
        state["error"] = json!(error);
    }
}

pub fn change(app: &AppHandle, settings: V, key: Option<Shortcut>, save: bool) -> Result<V> {
    let quick = app.state::<QuickAdd>();
    if save {
        app.state::<Engine>()
            .configure("quick-add.json", &settings)?;
    }
    let enabled = settings["enabled"] == true;
    let requested = key.and_then(trigger);
    let pending = enabled && requested.is_some();
    let generation = {
        let mut state = lock(&quick.state);
        let g = quick.generation.fetch_add(1, Ordering::AcqRel) + 1;
        let error = if enabled && !pending {
            Some("此快捷键无法转换为 Wayland 组合键，请尝试 Ctrl+Alt+Shift+T。")
        } else {
            None
        };
        *state = json!({"settings":settings,"active":false,"error":error,"backend":"wayland","pending":pending});
        g
    };
    if let Some(requested) = requested.filter(|_| enabled) {
        let handle = app.clone();
        if std::thread::Builder::new()
            .name("quick-add-portal".into())
            .spawn(move || {
                if let Err(e) = run(&handle, generation, requested) {
                    // Only report the fixed context string, never the raw bus reply.
                    update(&handle, generation, None, Some(&e.to_string()));
                }
            })
            .is_err()
        {
            update(app, generation, None, Some("无法启动快捷键服务。"));
        }
    }
    let state = lock(&quick.state).clone();
    Ok(state)
}

pub fn stop(app: &AppHandle) {
    if let Some(q) = app.try_state::<QuickAdd>() {
        q.generation.fetch_add(1, Ordering::AcqRel);
    }
}

fn text(value: String) -> Variant<Box<dyn dbus::arg::RefArg>> {
    Variant(Box::new(value))
}
fn token() -> String {
    format!("dotmorn_{}", uuid::Uuid::new_v4().simple())
}

struct Portal {
    bus: Connection,
    owner: String,
    session: Option<Path<'static>>,
}
impl Portal {
    fn open(desktop_id: Option<&str>) -> Result<Self> {
        let bus = Connection::new_session()?;
        // Subscribe before calling the methods. Some portals send Response
        // before the method reply reaches the application.
        for interface in [SHORTCUTS, REQUEST, SESSION] {
            bus.add_match_no_cb(&format!(
                "type='signal',sender='{DEST}',interface='{interface}'"
            ))?;
        }
        bus.add_match_no_cb("type='signal',sender='org.freedesktop.DBus',interface='org.freedesktop.DBus',member='NameOwnerChanged',arg0='org.freedesktop.portal.Desktop'")?;
        let proxy = bus.with_proxy(DEST, ROOT, TIMEOUT);
        // Outside a systemd app scope the portal cannot infer a host ID.
        // Register the actual .desktop basename before *any* portal call, on
        // this same private connection. Old portals and sandboxed applications
        // can determine the identity themselves and may reject Register.
        if let Some(id) = desktop_id {
            let _: std::result::Result<(), _> =
                proxy.method_call(REGISTRY, "Register", (id, PropMap::new()));
        }
        let (version,): (Variant<u32>,) = proxy.method_call(
            "org.freedesktop.DBus.Properties",
            "Get",
            (SHORTCUTS, "version"),
        )?;
        ensure!(version.0 >= 1, NO_PORTAL);
        let (owner,): (String,) = bus
            .with_proxy("org.freedesktop.DBus", "/org/freedesktop/DBus", TIMEOUT)
            .method_call("org.freedesktop.DBus", "GetNameOwner", (DEST,))?;
        Ok(Self {
            bus,
            owner,
            session: None,
        })
    }

    fn next(&self) -> Result<Option<Message>> {
        let Some(m) = self
            .bus
            .channel()
            .blocking_pop_message(TICK)
            .context(ENDED)?
        else {
            return Ok(None);
        };
        if m.msg_type() != MessageType::Signal {
            return Ok(None);
        }
        if m.sender().as_deref() == Some("org.freedesktop.DBus")
            && m.member().as_deref() == Some("NameOwnerChanged")
        {
            if let Ok((name, old, _)) = m.read3::<String, String, String>() {
                ensure!(name != DEST || old != self.owner, ENDED);
            }
        }
        if m.sender().as_deref() != Some(self.owner.as_str()) {
            return Ok(None);
        }
        if m.interface().as_deref() == Some(SESSION)
            && m.member().as_deref() == Some("Closed")
            && self.session.as_deref() == m.path().as_deref()
        {
            bail!(ENDED);
        }
        Ok(Some(m))
    }

    fn response(&self, path: Path<'static>, alive: &impl Fn() -> bool) -> Result<Message> {
        let deadline = Instant::now() + Duration::from_secs(90);
        while alive() && Instant::now() < deadline {
            let Some(m) = self.next()? else { continue };
            if m.path().as_deref() != Some(&*path)
                || m.interface().as_deref() != Some(REQUEST)
                || m.member().as_deref() != Some("Response")
            {
                continue;
            }
            match m.get1::<u32>() {
                Some(0) => return Ok(m),
                Some(1) => bail!("已取消全局快捷键授权。"),
                _ => bail!("桌面拒绝了全局快捷键请求。"),
            }
        }
        let _: std::result::Result<(), _> = self
            .bus
            .with_proxy(self.owner.as_str(), path, TIMEOUT)
            .method_call(REQUEST, "Close", ());
        bail!("全局快捷键授权超时，请重试。")
    }

    fn bind(&mut self, key: String, alive: &impl Fn() -> bool) -> Result<Option<String>> {
        let opts = PropMap::from([
            ("handle_token".into(), text(token())),
            ("session_handle_token".into(), text(token())),
        ]);
        let (request,): (Path<'static>,) = self
            .bus
            .with_proxy(self.owner.as_str(), ROOT, TIMEOUT)
            .method_call(SHORTCUTS, "CreateSession", (opts,))
            .map_err(|err| match err.name() {
                Some("org.freedesktop.portal.Error.NotAllowed") => anyhow::anyhow!(NOT_ALLOWED),
                _ => anyhow::anyhow!(NO_PORTAL),
            })?;
        let (_, data) = self
            .response(request, alive)?
            .read2::<u32, PropMap>()
            .context(NO_PORTAL)?;
        let id = data
            .get("session_handle")
            .and_then(|v| v.0.as_str())
            .context(NO_PORTAL)?;
        ensure!(
            id.starts_with("/org/freedesktop/portal/desktop/session/"),
            NO_PORTAL
        );
        let session = Path::new(id.to_owned()).map_err(|_| anyhow::anyhow!(NO_PORTAL))?;
        self.session = Some(session.clone());
        ensure!(alive(), ENDED);
        let args = PropMap::from([
            (
                "description".into(),
                text(crate::i18n::text("quickTask").into()),
            ),
            ("preferred_trigger".into(), text(key)),
        ]);
        let opts = PropMap::from([("handle_token".into(), text(token()))]);
        let (request,): (Path<'static>,) = self
            .bus
            .with_proxy(self.owner.as_str(), ROOT, TIMEOUT)
            .method_call(
                SHORTCUTS,
                "BindShortcuts",
                (session, vec![(ID, args)], "", opts),
            )
            .context(NO_PORTAL)?;
        let (_, mut data) = self
            .response(request, alive)?
            .read2::<u32, HashMap<String, Variant<Shortcuts>>>()
            .context(UNBOUND)?;
        Ok(data.remove("shortcuts").and_then(|rows| binding(rows.0)))
    }
}
impl Drop for Portal {
    fn drop(&mut self) {
        if let Some(session) = self.session.take() {
            let _: std::result::Result<(), _> = self
                .bus
                .with_proxy(self.owner.as_str(), session, TIMEOUT)
                .method_call(SESSION, "Close", ());
        }
    }
}

fn binding(rows: Shortcuts) -> Option<String> {
    rows.into_iter()
        .find(|(id, _)| id == ID)
        .and_then(|(_, options)| {
            options
                .get("trigger_description")
                .and_then(|s| s.0.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(|s| s.chars().take(100).collect())
        })
}

fn run(app: &AppHandle, generation: u64, key: String) -> Result<()> {
    let alive = || current(app, generation);
    if !alive() {
        return Ok(());
    }
    let mut portal = Portal::open(app.config().product_name.as_deref()).context(NO_PORTAL)?;
    let initial = portal.bind(key, &alive)?;
    let mut active = initial.is_some();
    update(
        app,
        generation,
        initial.as_deref(),
        (!active).then_some(UNBOUND),
    );
    let session = portal.session.as_deref().context(ENDED)?;
    while alive() {
        let Some(msg) = portal.next()? else { continue };
        if msg.interface().as_deref() != Some(SHORTCUTS) || msg.path().as_deref() != Some(ROOT) {
            continue;
        }
        match msg.member().as_deref() {
            Some("Activated") if active => {
                let Ok((p, id, _, opts)) = msg.read4::<Path<'_>, String, u64, PropMap>() else {
                    continue;
                };
                if &*p != session || id != ID || !alive() {
                    continue;
                }
                let token = opts
                    .get("activation_token")
                    .and_then(|v| v.0.as_str())
                    .filter(|v| !v.is_empty())
                    .map(str::to_owned);
                let h = app.clone();
                let _ = app.run_on_main_thread(move || {
                    if !current(&h, generation)
                        || lock(&h.state::<QuickAdd>().state)["active"] != true
                    {
                        return;
                    }
                    let Some(w) = h.get_webview_window("main") else {
                        return;
                    };
                    if let (Some(id), Ok(gtk)) = (token, w.gtk_window()) {
                        use gtk::prelude::GtkWindowExt;
                        gtk.set_startup_id(&id);
                    }
                    restore(&h);
                    let _ = h.emit_to("main", "task:quick-add", Vec::<V>::new());
                    // Wayland may open the dialog without moving focus, e.g.
                    // when the portal omitted its one-use activation token.
                    // Let the compositor finish the focus change, then ask
                    // for attention once. Never take input from another app.
                    gtk::glib::timeout_add_local_once(Duration::from_millis(350), move || {
                        if current(&h, generation)
                            && lock(&h.state::<QuickAdd>().state)["active"] == true
                            && w.is_visible().unwrap_or(false)
                            && matches!(w.is_focused(), Ok(false))
                        {
                            let _ = w.request_user_attention(Some(
                                tauri::UserAttentionType::Informational,
                            ));
                        }
                    });
                });
            }
            Some("ShortcutsChanged") => {
                let Ok((p, rows)) = msg.read2::<Path<'_>, Shortcuts>() else {
                    continue;
                };
                if &*p == session {
                    let next = binding(rows);
                    active = next.is_some();
                    update(
                        app,
                        generation,
                        next.as_deref(),
                        (!active).then_some(UNBOUND),
                    );
                }
            }
            _ => {}
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn xdg_keys_and_real_assignment() {
        for (source, expected) in [
            ("CommandOrControl+Alt+Shift+T", "CTRL+ALT+SHIFT+t"),
            ("Super+F9", "LOGO+F9"),
            ("Ctrl+Enter", "CTRL+Return"),
            ("Alt+7", "ALT+7"),
        ] {
            assert_eq!(trigger(source.parse().unwrap()).as_deref(), Some(expected));
        }
        assert_eq!(binding(vec![]), None);
        assert_eq!(binding(vec![(ID.into(), PropMap::new())]), None);
        assert_eq!(
            binding(vec![(
                ID.into(),
                PropMap::from([("trigger_description".into(), text("Alt+Q".into()))])
            )])
            .as_deref(),
            Some("Alt+Q")
        );
    }
}
