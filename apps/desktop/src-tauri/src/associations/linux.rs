//! DEB owns /usr/share. AppImages opt in under XDG_DATA_HOME with an
//! independent desktop ID, never a transient /tmp/.mount_* executable.
use super::model::*;
use anyhow::{ensure, Context, Result};
use dotmorn_vault::atomic;
use gtk::{
    gio::{prelude::*, AppInfo},
    glib,
};
use std::{
    fs,
    path::{Path, PathBuf},
    process::Command,
};

const DESKTOP: &str = "applications/app.dotmorn.one-appimage.desktop";
const MIME: &str = "mime/packages/app.dotmorn.one-appimage.xml";
const XML: &[u8] = include_bytes!("../../linux/app.dotmorn.one.xml");
const OWNER: &str = "X-DotMorn-AppImage=";
const REFRESH: [(&str, &str); 2] = [
    ("/usr/bin/update-mime-database", "mime"),
    ("/usr/bin/update-desktop-database", "applications"),
];
fn mime(ext: &str) -> &'static str {
    match ext {
        "md" => "text/markdown",
        "base" => "application/x-dotmorn-base",
        _ => "application/x-json-canvas",
    }
}
fn assets() -> [(&'static str, &'static [u8]); 4] {
    [
        (MIME, XML),
        (
            "icons/hicolor/128x128/apps/app.dotmorn.one-appimage.png",
            include_bytes!("../../icons/128x128.png"),
        ),
        (
            "icons/hicolor/scalable/mimetypes/app-dotmorn-one-base.svg",
            include_bytes!("../../icons/file-types/source/base.svg"),
        ),
        (
            "icons/hicolor/scalable/mimetypes/app-dotmorn-one-canvas.svg",
            include_bytes!("../../icons/file-types/source/canvas.svg"),
        ),
    ]
}

struct Portable {
    data: PathBuf,
    exe: String,
}
impl Portable {
    fn desktop(&self) -> String {
        let arg = self
            .exe
            .replace('%', "%%")
            .replace('\\', r"\\\\")
            .replace('"', r#"\\""#)
            .replace('$', r"\\$")
            .replace('\x60', "\\\\\x60");
        let owner = self.exe.replace('\\', r"\\");
        format!("[Desktop Entry]\nType=Application\nName=DotMorn One (AppImage)\nExec=\"{arg}\" %F\nIcon=app.dotmorn.one-appimage\nTerminal=false\nCategories=Office;\nMimeType=text/markdown;application/x-dotmorn-base;application/x-json-canvas;\n{OWNER}{owner}\n")
    }
    fn state(&self) -> Result<State> {
        let file = self.data.join(DESKTOP);
        if !file.try_exists()? {
            return Ok(State::Missing);
        }
        let content = fs::read_to_string(file)?;
        let Some(owner) = content.lines().find_map(|l| l.strip_prefix(OWNER)) else {
            return Ok(State::Other);
        };
        let owner = owner.replace(r"\\", r"\");
        if owner != self.exe {
            if !Path::new(&owner).is_absolute() || Path::new(&owner).try_exists()? {
                return Ok(State::Other);
            }
            return Ok(State::Broken);
        }
        if content != self.desktop()
            || assets()
                .iter()
                .any(|(p, b)| fs::read(self.data.join(p)).as_deref().ok() != Some(*b))
        {
            return Ok(State::Broken);
        }
        Ok(State::Registered)
    }
    fn change(&self, remove: bool) -> Result<()> {
        let state = self.state()?;
        ensure!(
            state != State::Other,
            "另一个 AppImage 已注册，请先在原实例中撤销"
        );
        let desktop = self.data.join(DESKTOP);
        if remove {
            ensure!(
                fs::read_to_string(&desktop)? == self.desktop(),
                "注册文件已变化，请检查后再撤销"
            );
            fs::remove_file(desktop)?;
            for (p, bytes) in assets() {
                let dest = self.data.join(p);
                if fs::read(&dest).as_deref().ok() == Some(bytes) {
                    fs::remove_file(dest)?;
                }
            }
        } else {
            for (p, bytes) in assets() {
                let dest = self.data.join(p);
                fs::create_dir_all(dest.parent().unwrap())?;
                if state == State::Missing && dest.try_exists()? {
                    ensure!(
                        fs::read(&dest)? == bytes,
                        "存在其他应用的同名资源，请检查用户数据目录"
                    );
                }
                atomic(&dest, bytes)?;
            }
            fs::create_dir_all(desktop.parent().unwrap())?;
            atomic(&desktop, self.desktop().as_bytes())?;
        }
        for (tool, dir) in REFRESH {
            ensure!(
                Command::new(tool)
                    .arg(self.data.join(dir))
                    .status()?
                    .success(),
                "无法更新桌面缓存，请检查 shared-mime-info 和 desktop-file-utils"
            );
        }
        Ok(())
    }
}

fn matches_exe(app: &AppInfo, exe: &Path) -> bool {
    if app.id().as_deref() == Some("app.dotmorn.one-appimage.desktop") {
        return fs::read_to_string(glib::user_data_dir().join(DESKTOP)).is_ok_and(|text| {
            text.lines().any(|l| {
                l.strip_prefix(OWNER)
                    .is_some_and(|s| Path::new(&s.replace(r"\\", r"\")) == exe)
            })
        });
    }
    let Some(path) = app.executable() else {
        return false;
    };
    path == exe
        || (!path.is_absolute() && glib::find_program_in_path(path).is_some_and(|p| p == exe))
}

pub fn run(action: Action) -> Result<Status> {
    let image = std::env::var_os("APPIMAGE").map(PathBuf::from);
    let exe = image.clone().unwrap_or(std::env::current_exe()?);
    let name = exe.to_str().context("程序路径必须是 UTF-8")?;
    ensure!(
        exe.is_absolute() && !name.chars().any(char::is_control),
        "不支持的程序路径"
    );
    let portable = Portable {
        exe: name.to_owned(),
        data: glib::user_data_dir(),
    };
    let tools = REFRESH.iter().all(|(t, _)| Path::new(t).is_file());
    let dev = cfg!(debug_assertions) || std::env::var_os("DOTMORN_PROFILE").is_some();
    let edition = if dev {
        "dev"
    } else if image.is_some() {
        "appimage"
    } else {
        "deb"
    };
    if action != Action::Status {
        ensure!(!dev, "测试环境只允许查询");
        match action {
            Action::Default(ext) => {
                if image.is_some() {
                    ensure!(portable.state()? == State::Registered, "请先注册 AppImage");
                }
                let app = AppInfo::all_for_type(mime(ext))
                    .into_iter()
                    .find(|a| matches_exe(a, &exe))
                    .context("未找到应用，请修复桌面注册")?;
                app.set_as_default_for_type(mime(ext))
                    .context("桌面环境无法设置默认应用，请从文件属性中选择")?;
            }
            Action::Status => unreachable!(),
            Action::Settings => anyhow::bail!("请从系统文件属性中更改默认应用"),
            _ => {
                ensure!(
                    image.is_some() && exe.is_file() && tools,
                    "请通过软件包管理器修复，或安装桌面集成工具"
                );
                portable.change(action == Action::Withdraw)?;
            }
        }
    }
    let image_state = if image.is_some() {
        Some(portable.state()?)
    } else {
        None
    };
    let mut entries = vec![];
    for ext in TYPES {
        let default = AppInfo::default_for_type(mime(ext), false);
        let current = default.as_ref().is_some_and(|a| matches_exe(a, &exe));
        let registered = AppInfo::all_for_type(mime(ext))
            .iter()
            .any(|a| matches_exe(a, &exe));
        let state = match image_state {
            Some(State::Registered) if !registered => State::Broken,
            Some(State::Missing) if !tools => State::Unsupported,
            Some(state) => state,
            None if registered => State::Registered,
            None => State::Missing,
        };
        entries.push(Entry {
            ext,
            state,
            detected: true,
            is_default: current,
            default_app: default.map(|v| v.display_name().to_string()),
        })
    }
    let can_register = !dev && image.is_some() && tools && image_state != Some(State::Other);
    let message = if dev {
        "隔离或开发环境仅支持检测。"
    } else if image.is_none() {
        "DEB 关联由系统包管理器维护。如有缺失，请重新安装 DEB。"
    } else if !tools {
        "请先安装 shared-mime-info 和 desktop-file-utils。"
    } else if image_state == Some(State::Other) {
        "另一个 AppImage 已注册，请先在原实例中撤销。"
    } else {
        "仅注册到当前用户。移动 AppImage 后请修复关联，删除前请撤销。"
    };
    Ok(Status {
        system: "linux",
        edition,
        entries,
        can_register,
        can_remove: can_register
            && fs::read_to_string(portable.data.join(DESKTOP))
                .ok()
                .as_deref()
                == Some(&portable.desktop()),
        message: message.into(),
    })
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn isolated_xdg_lifecycle() -> Result<()> {
        if !REFRESH.iter().all(|(t, _)| Path::new(t).is_file()) {
            return Ok(());
        }
        let temp = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
        let image = Portable {
            data: temp,
            exe: "/tmp/MS 工作室.AppImage".into(),
        };
        image.change(false)?;
        assert_eq!(image.state()?, State::Registered);
        fs::remove_file(image.data.join(MIME))?;
        assert_eq!(image.state()?, State::Broken);
        image.change(false)?;
        assert_eq!(image.state()?, State::Registered);
        image.change(true)?;
        assert_eq!(image.state()?, State::Missing);
        fs::remove_dir_all(&image.data)?;
        Ok(())
    }
    #[test]
    fn desktop_entry_escapes_special_paths_and_preserves_other_owners() -> Result<()> {
        let temp = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
        fs::create_dir_all(temp.join("applications"))?;
        let image = Portable {
            data: temp.clone(),
            exe: "/tmp/笔记 50% $a.AppImage".into(),
        };
        assert!(image
            .desktop()
            .contains(r#"Exec="/tmp/笔记 50%% \\$a.AppImage" %F"#));
        fs::write(temp.join(DESKTOP), "[Desktop Entry]\nName=someone else")?;
        assert_eq!(image.state()?, State::Other);
        assert!(image.change(false).is_err());
        fs::remove_file(temp.join(DESKTOP))?;
        fs::remove_dir(temp.join("applications"))?;
        fs::remove_dir(temp)?;
        Ok(())
    }
}
