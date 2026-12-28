use super::*;

pub fn quick(app: &AppHandle, r: &Request) -> Result<V> {
    let quick = app.state::<QuickAdd>();
    if r.op == "get" {
        return Ok(lock(&quick.state).clone());
    }
    ensure!(
        matches!(r.op.as_str(), "set" | "restore"),
        "无效的快捷键操作"
    );
    ensure!(
        !quick.changing.swap(true, Ordering::AcqRel),
        "正在注册快捷键"
    );
    let result = (|| -> Result<V> {
        let input = r.value(0);
        let enabled = input["enabled"].as_bool().context("快捷键设置无效")?;
        let accel = input["accelerator"].as_str().unwrap_or("").trim();
        ensure!(
            !accel.is_empty() && accel.len() <= 64,
            "请输入有效的快捷键组合"
        );
        let settings = json!({"enabled":enabled,"accelerator":accel});
        let previous = lock(&quick.state).clone();
        let old = previous["settings"]["accelerator"]
            .as_str()
            .filter(|_| previous["active"] == true)
            .and_then(|s| s.parse::<Shortcut>().ok());
        let key = accel
            .parse::<Shortcut>()
            .ok()
            .filter(|k| !k.mods.is_empty());
        #[cfg(target_os = "linux")]
        if wayland::required() {
            return wayland::change(app, settings, key, r.op == "set");
        }
        let manager = app.global_shortcut();
        let mut error = V::Null;
        let mut active = false;
        if enabled {
            if let Some(k) = key {
                if old == Some(k)
                    || manager
                        .on_shortcut(k, |app, _, e| {
                            if e.state == ShortcutState::Pressed {
                                restore(app);
                                let _ = app.emit_to("main", "task:quick-add", Vec::<V>::new());
                            }
                        })
                        .is_ok()
                {
                    active = true
                } else {
                    error = json!("快捷键已被其他程序占用，请更换组合键。")
                }
            } else {
                error = json!("快捷键格式无效，请使用如 CommandOrControl+Alt+Shift+T 的格式。")
            }
        }
        if r.op == "set" {
            if let Err(e) = app.state::<Engine>().configure("quick-add.json", &settings) {
                if active && key != old {
                    if let Some(k) = key {
                        let _ = manager.unregister(k);
                    }
                }
                return Err(e);
            }
        }
        if let Some(old) = old.filter(|k| !active || key != Some(*k)) {
            let _ = manager.unregister(old);
        }
        let state = json!({"settings":settings,"active":active,"error":error});
        *lock(&quick.state) = state.clone();
        Ok(state)
    })();
    quick.changing.store(false, Ordering::Release);
    result
}
pub(super) fn setup_shortcut(app: &AppHandle) {
    let default = json!({"enabled":false,"accelerator":"CommandOrControl+Alt+Shift+T"});
    app.manage(QuickAdd {
        state: Mutex::new(json!({"settings":default,"active":false,"error":null})),
        ..Default::default()
    });
    let saved = app
        .state::<Engine>()
        .preference("quick-add.json", default.clone())
        .unwrap_or(default);
    let _ = quick(
        app,
        &Request {
            op: "restore".into(),
            args: vec![saved],
        },
    );
}
