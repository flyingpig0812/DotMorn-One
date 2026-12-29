//! Login entries belong to an installation, not just a product name. Keep the
//! command check in sync with DotMornWithdrawLogin in windows/open-with.nsh.
use anyhow::{ensure, Context, Result};
use std::path::Path;
use windows_registry::{Key, CURRENT_USER, LOCAL_MACHINE};

const RUN: &str = r"Software\Microsoft\Windows\CurrentVersion\Run";
const APPROVED: &str = r"Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run";
const NOT_FOUND: i32 = 0x80070002_u32 as i32;

pub(crate) struct Login<'a> {
    name: &'a str,
    program: String,
    user: &'a Key,
    machine: &'a Key,
}

fn optional<T>(value: windows_registry::Result<T>) -> Result<Option<T>> {
    match value {
        Ok(v) => Ok(Some(v)),
        Err(error) if error.code().0 == NOT_FOUND => Ok(None),
        Err(error) => Err(std::io::Error::from(error).into()),
    }
}

impl<'a> Login<'a> {
    pub(crate) fn new(name: &'a str, exe: &Path) -> Result<Self> {
        let program = dunce::simplified(exe)
            .to_str()
            .context("无法识别启动路径")?;
        ensure!(
            exe.is_absolute() && !program.contains(['"', '\0']),
            "启动路径无效"
        );
        Ok(Self {
            name,
            program: program.to_owned(),
            user: CURRENT_USER,
            machine: LOCAL_MACHINE,
        })
    }

    fn command(&self) -> String {
        format!("\"{}\" --dotmorn-one-login", self.program)
    }

    fn owns(&self, command: &str) -> bool {
        let Some((path, arg)) = command.rsplit_once(' ') else {
            return false;
        };
        matches!(arg, "--dotmorn-one-login" | "--dottask-login")
            && path.eq_ignore_ascii_case(&format!("\"{}\"", self.program))
    }

    fn registered(&self, root: &Key) -> Result<bool> {
        let value = optional(root.open(RUN).and_then(|key| key.get_string(self.name)))?;
        Ok(value.is_some_and(|command| self.owns(&command)))
    }

    // Respect Task Manager. Never replace its decision with an "enabled" flag.
    fn approved(&self, root: &Key) -> Result<bool> {
        let state = optional(root.open(APPROVED).and_then(|key| key.get_value(self.name)))?;
        Ok(state.is_none_or(|v| v.len() < 12 || (v[0] & 1 == 0 && v[4..12] == [0; 8])))
    }

    pub(crate) fn enabled(&self) -> Result<bool> {
        Ok((self.registered(self.user)? && self.approved(self.user)?)
            || (self.registered(self.machine)? && self.approved(self.machine)?))
    }

    pub(crate) fn set(&self, enabled: bool) -> Result<()> {
        if !enabled {
            // Older previews could register machine-wide. Never request elevation.
            // Check this first so access denial leaves the user entry unchanged.
            self.withdraw(self.machine)
                .context("无法清除旧版的计算机级启动项，请先在系统中停用它")?;
            return self.withdraw(self.user);
        }

        ensure!(
            self.approved(self.user)?,
            "请先在 Windows 启动应用中允许此程序自启"
        );
        ensure!(
            !self.registered(self.machine)?,
            "已有旧版的计算机级启动项，请先清除它"
        );
        let key = self.user.create(RUN)?;
        if let Some(previous) = optional(key.get_string(self.name))? {
            ensure!(
                self.owns(&previous),
                "同名启动项属于其他程序或安装目录，已保留原设置"
            );
            return Ok(());
        }
        let command = self.command();
        ensure!(
            command.encode_utf16().count() <= 260,
            "程序安装路径过长，无法设置 Windows 登录启动"
        );
        key.set_string(self.name, command)?;
        Ok(())
    }

    fn withdraw(&self, root: &Key) -> Result<()> {
        if !self.registered(root)? {
            return Ok(());
        }
        let key = root.options().read().write().open(RUN)?;
        if optional(key.get_string(self.name))?.is_some_and(|v| self.owns(&v)) {
            optional(key.remove_value(self.name))?;
        }
        Ok(())
    }
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;

    #[test]
    fn recognizes_only_the_two_preview_login_commands() {
        let login = Login::new("Preview", Path::new(r"C:\测试 dir\dotmorn-one.exe")).unwrap();
        assert_eq!(
            login.command(),
            r#""C:\测试 dir\dotmorn-one.exe" --dotmorn-one-login"#
        );
        assert!(login.owns(&login.command()));
        assert!(login.owns(r#""c:\测试 DIR\DotMorn-One.EXE" --dottask-login"#));
        for other in [
            r#""D:\测试 dir\dotmorn-one.exe" --dotmorn-one-login"#,
            r#""C:\测试 dir\dotmorn-one.exe" --dotmorn-one-login --other"#,
            r#""C:\测试 dir\dotmorn-one.exe" --DOTMORN-ONE-LOGIN"#,
            r#""C:\测试 dir\dotmorn-one.exe""#,
            r#"C:\测试 dir\dotmorn-one.exe --dotmorn-one-login"#,
            "",
        ] {
            assert!(!login.owns(other), "{other}");
        }
    }

    // Use two application hives. Do not remap the process's predefined keys:
    // other Rust tests can safely run on the same worker at the same time.
    pub(crate) fn private_hive(path: &Path) -> Key {
        use std::{ffi::c_void, os::windows::ffi::OsStrExt, ptr};
        #[link(name = "advapi32")]
        unsafe extern "system" {
            fn RegLoadAppKeyW(
                file: *const u16,
                key: *mut *mut c_void,
                access: u32,
                options: u32,
                reserved: u32,
            ) -> i32;
        }
        let name: Vec<_> = path.as_os_str().encode_wide().chain([0]).collect();
        let mut handle = ptr::null_mut();
        // SAFETY: the filename is terminated and kept alive, the output starts
        // null, and Key takes sole ownership of the new handle on success.
        unsafe {
            let status = RegLoadAppKeyW(name.as_ptr(), &mut handle, 0x2001f, 1, 0);
            assert_eq!(status, 0);
            assert!(!handle.is_null());
            Key::from_raw(handle)
        }
    }

    #[test]
    fn scopes_startup_and_preserves_other_commands_and_task_manager_state() -> Result<()> {
        let temp = tempfile::tempdir()?;
        let user = private_hive(&temp.path().join("user.hiv"));
        let machine = private_hive(&temp.path().join("machine.hiv"));
        let login = Login {
            user: &user,
            machine: &machine,
            ..Login::new("Preview", Path::new(r"C:\测试 dir\dotmorn-one.exe"))?
        };
        let value = |root: &Key| optional(root.open(RUN).and_then(|k| k.get_string(login.name)));
        assert!(!login.enabled()?);
        login.set(true)?;
        login.set(true)?;
        assert_eq!(value(&user)?, Some(login.command()));
        assert_eq!(value(&machine)?, None);
        assert!(login.enabled()?);
        login.set(false)?;
        login.set(false)?;
        assert_eq!(value(&user)?, None);

        let legacy = login.command().replace("--dotmorn-one", "--dottask");
        machine.create(RUN)?.set_string(login.name, &legacy)?;
        assert!(login.enabled()?);
        assert!(login.set(true).is_err());
        assert_eq!(value(&user)?, None);
        login.set(false)?;
        assert_eq!(value(&machine)?, None);

        let other = r#""D:\another\dotmorn-one.exe" --dotmorn-one-login"#;
        machine.create(RUN)?.set_string(login.name, other)?;
        let custom = format!("{} --custom", login.command());
        user.create(RUN)?.set_string(login.name, &custom)?;
        assert!(!login.enabled()?);
        assert!(login.set(true).is_err());
        login.set(false)?;
        assert_eq!(value(&user)?, Some(custom));
        assert_eq!(value(&machine)?.as_deref(), Some(other));
        user.create(RUN)?.remove_value(login.name)?;
        login.set(true)?;
        assert_eq!(value(&machine)?.as_deref(), Some(other));

        let approved = user.create(APPROVED)?;
        let veto = [3, 0, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8];
        approved.set_bytes(login.name, windows_registry::Type::Bytes, &veto)?;
        assert!(!login.enabled()?);
        login.set(false)?;
        assert!(login.set(true).is_err());
        assert_eq!(value(&user)?, None);
        assert_eq!(&approved.get_value(login.name)?[..], &veto);
        Ok(())
    }
}
