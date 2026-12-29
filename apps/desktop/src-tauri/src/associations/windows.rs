//! Current-user Open With candidates only. Never write extension defaults or UserChoice.
use super::model::*;
use anyhow::{ensure, Context, Result};
use std::{
    fs,
    path::{Path, PathBuf},
    process::Command,
};
use windows_registry::{Key, CURRENT_USER};

const CAP: &str = r"Software\DotMorn One\Capabilities";
const APPS: &str = r"Software\RegisteredApplications";
const NAME: &str = "DotMorn One";
const DESCRIPTION: &str = "DotMorn One • Markdown, Canvas & Base";

#[link(name = "shlwapi")]
unsafe extern "system" {
    fn AssocQueryStringW(
        flags: u32,
        kind: u32,
        assoc: *const u16,
        extra: *const u16,
        out: *mut u16,
        len: *mut u32,
    ) -> i32;
}
#[link(name = "shell32")]
unsafe extern "system" {
    fn SHChangeNotify(
        event: i32,
        flags: u32,
        first: *const std::ffi::c_void,
        second: *const std::ffi::c_void,
    );
}

// Ask the shell for the *effective* application, including per-user choices.
fn query(ext: &str, kind: u32) -> Result<Option<String>> {
    let ext: Vec<u16> = format!(".{ext}").encode_utf16().chain([0]).collect();
    let mut buffer = vec![0u16; 32768];
    let mut len = buffer.len() as u32;
    // SAFETY: NUL-terminated input, writable buffer length is in UTF-16 units.
    let result = unsafe {
        AssocQueryStringW(
            0,
            kind,
            ext.as_ptr(),
            std::ptr::null(),
            buffer.as_mut_ptr(),
            &mut len,
        )
    };
    if matches!(result as u32, 0x80070483 | 0x80070002) {
        return Ok(None);
    }
    ensure!(
        result == 0 && len > 0 && len as usize <= buffer.len(),
        "无法读取 Windows 默认应用"
    );
    Ok(Some(String::from_utf16_lossy(&buffer[..len as usize - 1])))
}

fn optional<T>(v: windows_registry::Result<T>) -> Result<Option<T>> {
    match v {
        Ok(x) => Ok(Some(x)),
        Err(e) if matches!(e.code().0 as u32, 0x80070002 | 0x80070003) => Ok(None),
        Err(e) => Err(std::io::Error::from(e).into()),
    }
}
fn get(root: &Key, key: &str, name: &str) -> Result<Option<String>> {
    optional(root.open(key).and_then(|k| k.get_string(name)))
}
fn remove(root: &Key, key: &str, name: &str) -> Result<()> {
    if get(root, key, name)?.is_some() {
        root.create(key)?.remove_value(name)?;
    }
    Ok(())
}
fn id(ext: &str) -> String {
    format!("DotMorn.One.Native.{ext}")
}
fn class(ext: &str) -> String {
    format!(r"Software\Classes\{}", id(ext))
}
fn offers(ext: &str) -> String {
    format!(r"Software\Classes\.{ext}\OpenWithProgids")
}
fn label(ext: &str) -> &'static str {
    match ext {
        "md" => "DotMorn One Markdown 笔记",
        "canvas" => "DotMorn One 白板",
        _ => "DotMorn One 数据库视图",
    }
}
fn english_label(ext: &str) -> &'static str {
    match ext {
        "md" => "DotMorn One Markdown",
        "canvas" => "DotMorn One Canvas",
        _ => "DotMorn One Base",
    }
}
fn resource(ext: &str) -> &'static [u8] {
    match ext {
        "md" => include_bytes!("../../icons/file-types/windows/markdown.ico"),
        "canvas" => include_bytes!("../../icons/file-types/windows/canvas.ico"),
        _ => include_bytes!("../../icons/file-types/windows/base.ico"),
    }
}

struct Registration<'a> {
    root: &'a Key,
    exe: &'a str,
    icons: PathBuf,
}

impl Registration<'_> {
    fn command(&self) -> String {
        format!(r#""{}" "%1""#, self.exe)
    }
    fn icon(&self, ext: &str) -> PathBuf {
        self.icons.join(format!("{ext}.ico"))
    }
    fn check(&self, ext: &str) -> Result<State> {
        let key = class(ext);
        let command = get(self.root, &format!(r"{key}\shell\open\command"), "")?;
        let owner = get(self.root, CAP, "Owner")?;
        let registered = get(self.root, APPS, NAME)?;
        if registered.as_deref().is_some_and(|s| s != CAP) {
            return Ok(State::Other);
        }
        let moved = owner
            .as_deref()
            .is_some_and(|s| !s.eq_ignore_ascii_case(self.exe));
        if moved
            && owner.as_deref().is_some_and(|s| {
                !Path::new(s).is_absolute() || Path::new(s).try_exists().unwrap_or(true)
            })
        {
            return Ok(State::Other);
        }
        if let Some(ref cmd) = command {
            if !cmd.eq_ignore_ascii_case(&self.command()) {
                // A moved portable build may reclaim its own stale path, never another live installation.
                if moved
                    && owner
                        .as_deref()
                        .is_some_and(|s| cmd.eq_ignore_ascii_case(&format!(r#""{s}" "%1""#)))
                {
                    return Ok(State::Broken);
                }
                return Ok(State::Other);
            }
        }
        let offered = get(self.root, &offers(ext), &id(ext))?.is_some();
        if command.is_none()
            && owner.is_none()
            && !offered
            && optional(self.root.open(&key))?.is_none()
        {
            return Ok(State::Missing);
        }
        if command.is_none()
            || !offered
            || moved
            || owner.is_none()
            || registered.is_none()
            || get(self.root, CAP, "ApplicationName")?.as_deref() != Some(NAME)
            || get(self.root, CAP, "ApplicationDescription")?.as_deref() != Some(DESCRIPTION)
            || get(
                self.root,
                &format!(r"{CAP}\FileAssociations"),
                &format!(".{ext}"),
            )? != Some(id(ext))
            || !get(self.root, &key, "")?
                .is_some_and(|v| v == label(ext) || v == english_label(ext))
            || get(self.root, &format!(r"{key}\DefaultIcon"), "")?
                != Some(format!(r#""{}",0"#, self.icon(ext).display()))
            || fs::read(self.icon(ext)).as_deref().ok() != Some(resource(ext))
        {
            return Ok(State::Broken);
        }
        Ok(State::Registered)
    }

    fn register(&self) -> Result<()> {
        for ext in TYPES {
            ensure!(
                self.check(ext)? != State::Other,
                "关联由其他安装实例管理，请先在原实例撤销注册"
            );
        }
        fs::create_dir_all(&self.icons)?;
        for ext in TYPES {
            let icon = self.icon(ext);
            if fs::read(&icon).as_deref().ok() != Some(resource(ext)) {
                let temp = tempfile::NamedTempFile::new_in(&self.icons)?;
                fs::write(temp.path(), resource(ext))?;
                temp.persist(&icon)?;
            }
        }
        let cap = self.root.create(CAP)?;
        cap.set_string("Owner", self.exe)?;
        cap.set_string("ApplicationName", NAME)?;
        cap.set_string("ApplicationDescription", DESCRIPTION)?;
        cap.set_string("ApplicationIcon", format!(r#""{}",0"#, self.exe))?;
        for ext in TYPES {
            let key = self.root.create(class(ext))?;
            if key.get_string("").ok().as_deref() != Some(english_label(ext)) {
                key.set_string("", label(ext))?;
            }
            key.set_string("AllowSilentDefaultTakeOver", "")?;
            key.create("DefaultIcon")?
                .set_string("", format!(r#""{}",0"#, self.icon(ext).display()))?;
            key.create(r"shell\open\command")?
                .set_string("", self.command())?;
            self.root.create(offers(ext))?.set_string(id(ext), "")?;
            cap.create("FileAssociations")?
                .set_string(format!(".{ext}"), id(ext))?;
        }
        self.root.create(APPS)?.set_string(NAME, CAP)?;
        Ok(())
    }

    fn withdraw(&self) -> Result<()> {
        // Check ownership of each command, even if a newer install replaced only one.
        for ext in TYPES {
            let key = class(ext);
            let cmd = get(self.root, &format!(r"{key}\shell\open\command"), "")?;
            if cmd.is_some_and(|s| s.eq_ignore_ascii_case(&self.command())) {
                remove(self.root, &offers(ext), &id(ext))?;
                self.root.remove_tree(key)?;
            }
        }
        if get(self.root, CAP, "Owner")?.is_some_and(|v| v.eq_ignore_ascii_case(self.exe)) {
            if get(self.root, APPS, NAME)?.as_deref() == Some(CAP) {
                remove(self.root, APPS, NAME)?;
            }
            self.root.remove_tree(CAP)?;
            if self.icons.ends_with("portable-file-types") {
                for ext in TYPES {
                    let icon = self.icon(ext);
                    if fs::read(&icon).as_deref().ok() == Some(resource(ext)) {
                        fs::remove_file(icon)?;
                    }
                }
                // Never remove unrelated files or the parent configuration directory.
                let _ = fs::remove_dir(&self.icons);
            }
        }
        Ok(())
    }

    fn status(&self, edition: &'static str) -> Result<Status> {
        let mut entries = vec![];
        let mut owned = false;
        for ext in TYPES {
            let state = self.check(ext)?;
            owned |= get(
                self.root,
                &format!(r"{}\shell\open\command", class(ext)),
                "",
            )?
            .is_some_and(|c| c.eq_ignore_ascii_case(&self.command()));
            let app = query(ext, 4); // ASSOCSTR_FRIENDLYAPPNAME
            let executable = query(ext, 2); // ASSOCSTR_EXECUTABLE
            let is_default = executable
                .as_ref()
                .ok()
                .and_then(|s| s.as_ref())
                .is_some_and(|v| v.eq_ignore_ascii_case(self.exe));
            entries.push(Entry {
                ext,
                state,
                is_default,
                detected: app.is_ok() || is_default,
                default_app: app.ok().flatten(),
            });
        }
        let other = entries.iter().any(|e| e.state == State::Other);
        let message = if other {
            "其他安装实例已注册。请先在原实例中撤销关联。"
        } else if edition == "setup" {
            "安装版会在升级时维护注册信息。"
        } else {
            "便携版移动后，请在新位置修复关联。删除程序前请先撤销注册。"
        };
        Ok(Status {
            system: "windows",
            edition,
            entries,
            can_register: !other,
            can_remove: owned && !other,
            message: message.into(),
        })
    }
}

pub fn run(action: Action) -> Result<Status> {
    let current = std::env::current_exe()?;
    let path = dunce::simplified(&current);
    let exe = path.to_str().context("程序路径不是有效的 Unicode")?;
    let edition = dotmorn_update::install::kind(path);
    let icons = if edition == "setup" {
        path.parent().context("安装目录不可用")?.join("file-types")
    } else {
        PathBuf::from(std::env::var_os("LOCALAPPDATA").context("无法获取本地应用目录")?)
            .join(r"app.dotmorn.one\portable-file-types")
    };
    let app = Registration {
        root: CURRENT_USER,
        exe,
        icons,
    };
    let isolated = std::env::var_os("DOTMORN_PROFILE").is_some() || edition == "dev";
    if action != Action::Status {
        ensure!(!isolated, "隔离验证与开发模式仅允许查询系统关联");
        match action {
            Action::Register | Action::Repair => app.register()?,
            Action::Withdraw => {
                ensure!(
                    app.status(edition)?.can_remove,
                    "仅可撤销当前程序注册的文件关联"
                );
                app.withdraw()?;
            }
            Action::Default(_) | Action::Settings => {
                let uri = if get(CURRENT_USER, APPS, NAME)?.as_deref() == Some(CAP) {
                    "ms-settings:defaultapps?registeredAppUser=DotMorn%20One"
                } else {
                    "ms-settings:defaultapps"
                };
                let explorer =
                    PathBuf::from(std::env::var_os("WINDIR").context("缺少 Windows 目录")?)
                        .join("explorer.exe");
                Command::new(explorer)
                    .arg(uri)
                    .spawn()
                    .context("无法打开系统设置，请手动打开「应用 → 默认应用」")?;
            }
            Action::Status => unreachable!(),
        }
        if !matches!(action, Action::Default(_) | Action::Settings) {
            // SAFETY: SHCNE_ASSOCCHANGED takes two null arguments.
            unsafe { SHChangeNotify(0x08000000, 0, std::ptr::null(), std::ptr::null()) }
        }
    }
    let mut status = app.status(edition)?;
    if isolated {
        status.can_register = false;
        status.can_remove = false;
        status.message = "开发或隔离环境，仅显示系统状态。".into();
        status.edition = "dev";
    }
    Ok(status)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn isolated_registration_lifecycle() -> Result<()> {
        let tmp = tempfile::tempdir()?;
        let root = crate::login::tests::private_hive(&tmp.path().join("assoc.dat"));
        let exe = tmp.path().join("测试 空格.exe");
        fs::write(&exe, b"fixture")?;
        let app = Registration {
            root: &root,
            exe: exe.to_str().unwrap(),
            icons: tmp.path().join("icons"),
        };
        let default = root.create(r"Software\Classes\.canvas")?;
        default.set_string("", "Other.Canvas")?;
        app.register()?;
        for ext in TYPES {
            assert_eq!(app.check(ext)?, State::Registered);
        }
        fs::remove_file(app.icon("base"))?;
        assert_eq!(app.check("base")?, State::Broken);
        app.register()?;
        assert_eq!(app.check("base")?, State::Registered);
        let second = Registration {
            root: &root,
            exe: r"C:\elsewhere.exe",
            icons: tmp.path().join("portable-file-types"),
        };
        assert!(second.register().is_err());
        second.withdraw()?;
        assert_eq!(app.check("canvas")?, State::Registered);
        fs::remove_file(&exe)?;
        assert_eq!(second.check("md")?, State::Broken);
        second.register()?;
        app.withdraw()?;
        assert_eq!(second.check("md")?, State::Registered);
        second.withdraw()?;
        assert!(!second.icons.exists());
        for ext in TYPES {
            assert_eq!(second.check(ext)?, State::Missing);
        }
        assert_eq!(default.get_string("")?, "Other.Canvas");
        Ok(())
    }
}
