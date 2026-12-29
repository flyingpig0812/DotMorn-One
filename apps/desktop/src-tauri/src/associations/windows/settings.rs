//! Launch only the two built-in Windows Settings pages. No user-provided URI,
//! file path or executable is ever passed to the shell.
use anyhow::{bail, Result};
use windows::{
    core::{w, HSTRING},
    Win32::{
        System::Com::{
            CoInitializeEx, CoUninitialize, COINIT_APARTMENTTHREADED, COINIT_DISABLE_OLE1DDE,
        },
        UI::{Shell::ShellExecuteW, WindowsAndMessaging::SW_SHOWNORMAL},
    },
};

const LIST: &str = "ms-settings:defaultapps";
const APP: &str = "ms-settings:defaultapps?registeredAppUser=DotMorn%20One";
const MANUAL: &str = "请按 Win + I，进入「应用 → 默认应用」，搜索 DotMorn One 或文件扩展名。";

// The shell's return value is an INT_PTR, not a process handle. Only a value
// above 32 means Windows has accepted the request. It says nothing about whether
// the user changed a default. Read those associations again on focus.
fn launch(prefer_app: bool, mut execute: impl FnMut(&str) -> isize) -> Result<()> {
    if prefer_app && execute(APP) > 32 {
        return Ok(());
    }
    let code = execute(LIST);
    if code <= 32 {
        bail!("无法打开 Windows 默认应用设置（错误码 {code}）。{MANUAL}");
    }
    Ok(())
}

pub(super) fn open(prefer_app: bool) -> Result<()> {
    // Tauri dispatches this command on a blocking worker. Shell handlers may
    // require an STA. Balance both S_OK and S_FALSE on that same thread.
    // SAFETY: no reserved argument, and a failed initialization is not undone.
    let init = unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED | COINIT_DISABLE_OLE1DDE) };
    if init.is_err() {
        bail!("无法初始化 Windows 设置服务（{init:?}）。{MANUAL}");
    }
    let result = launch(prefer_app, |uri| {
        let target = HSTRING::from(uri);
        // SAFETY: the target lives through this call. The verb and URI are
        // fixed, NUL-terminated UTF-16 strings, with no shell parameters.
        unsafe { ShellExecuteW(None, w!("open"), &target, None, None, SW_SHOWNORMAL).0 as isize }
    });
    // SAFETY: this worker successfully initialized COM above.
    unsafe { CoUninitialize() };
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn registered_type_opens_only_the_app_page() {
        let mut opened = vec![];
        launch(true, |uri| {
            opened.push(uri.to_owned());
            33
        })
        .unwrap();
        assert_eq!(opened, [APP]);
    }

    #[test]
    fn general_button_or_missing_registration_goes_straight_to_list() {
        let mut opened = vec![];
        launch(false, |uri| {
            opened.push(uri.to_owned());
            42
        })
        .unwrap();
        assert_eq!(opened, [LIST]);
    }

    #[test]
    fn rejected_app_uri_falls_back_once() {
        let mut opened = vec![];
        launch(true, |uri| {
            opened.push(uri.to_owned());
            if uri == APP {
                32
            } else {
                33
            }
        })
        .unwrap();
        assert_eq!(opened, [APP, LIST]);
    }

    #[test]
    fn rejected_list_reports_error_and_manual_steps() {
        for (prefer_app, code) in [(true, 0), (false, 31), (true, 32)] {
            let err = launch(prefer_app, |_| code).unwrap_err().to_string();
            assert!(err.contains(&code.to_string()));
            assert!(err.contains("应用 → 默认应用"));
        }
    }
}
