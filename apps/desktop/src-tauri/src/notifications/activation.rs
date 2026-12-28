//! Out-of-process notification activation. Entry is separate from Tauri's
//! single-instance guard: even when an existing window is hidden, Explorer
//! must be able to contact this short-lived COM server.
use super::{installed, token, AUMID, PREFIX};
use std::{
    ffi::c_void,
    process::Command,
    sync::mpsc::{sync_channel, SyncSender},
    time::Duration,
};
use windows::{
    core::{implement, IUnknown, Interface, Ref, Result, BOOL, GUID, PCWSTR},
    Win32::{
        Foundation::{CLASS_E_NOAGGREGATION, E_FAIL, E_INVALIDARG, E_POINTER},
        System::Com::{
            CoInitializeEx, CoRegisterClassObject, CoRevokeClassObject, CoUninitialize,
            IClassFactory, IClassFactory_Impl, CLSCTX_LOCAL_SERVER, COINIT_MULTITHREADED,
            REGCLS_MULTIPLEUSE,
        },
        UI::Notifications::{
            INotificationActivationCallback, INotificationActivationCallback_Impl,
            NOTIFICATION_USER_INPUT_DATA,
        },
    },
};

const ID: GUID = GUID::from_u128(0xb7318791_b69c_4b57_80f7_3883e38cb5a6);
#[implement(INotificationActivationCallback)]
struct Callback(SyncSender<String>);

impl INotificationActivationCallback_Impl for Callback_Impl {
    fn Activate(
        &self,
        app: &PCWSTR,
        launch: &PCWSTR,
        _: *const NOTIFICATION_USER_INPUT_DATA,
        count: u32,
    ) -> Result<()> {
        if app.is_null() || launch.is_null() || count != 0 {
            return Err(E_INVALIDARG.into());
        }
        // COM guarantees that both strings remain valid only during Activate.
        // Copy only a canonical UUID; no user-controlled paths or commands.
        let sender = unsafe { app.to_string() }.map_err(|_| E_INVALIDARG)?;
        if sender != AUMID {
            return Err(E_INVALIDARG.into());
        }
        let value = unsafe { launch.to_string() }.map_err(|_| E_INVALIDARG)?;
        let id = token(&value).ok_or(E_INVALIDARG)?;
        self.0.try_send(id).map_err(|_| E_FAIL.into())
    }
}

#[implement(IClassFactory)]
struct Factory(SyncSender<String>);

impl IClassFactory_Impl for Factory_Impl {
    fn CreateInstance(
        &self,
        outer: Ref<IUnknown>,
        iid: *const GUID,
        out: *mut *mut c_void,
    ) -> Result<()> {
        if out.is_null() || iid.is_null() {
            return Err(E_POINTER.into());
        }
        // COM passes a writable out-parameter. QueryInterface retains its own
        // reference on success, so the Rust temporary can be dropped.
        unsafe { *out = std::ptr::null_mut() };
        if !outer.is_null() {
            return Err(CLASS_E_NOAGGREGATION.into());
        }
        let callback: INotificationActivationCallback = Callback(self.0.clone()).into();
        unsafe { callback.query(iid, out).ok() }
    }
    fn LockServer(&self, _: BOOL) -> Result<()> {
        Ok(())
    }
}

pub fn serve() -> anyhow::Result<()> {
    anyhow::ensure!(installed(), "未注册此安装的通知入口");
    let exe = std::env::current_exe()?;
    let (tx, rx) = sync_channel(32);
    // Dedicated MTA process. Bound both time without a first activation and
    // the idle period after a burst of clicks. Never leave a tray process here.
    unsafe { CoInitializeEx(None, COINIT_MULTITHREADED).ok()? };
    let run = (|| -> anyhow::Result<()> {
        let factory: IClassFactory = Factory(tx).into();
        let cookie = unsafe {
            CoRegisterClassObject(&ID, &factory, CLSCTX_LOCAL_SERVER, REGCLS_MULTIPLEUSE)
        }?;
        let mut wait = Duration::from_secs(25);
        let mut result = Ok(());
        while let Ok(id) = rx.recv_timeout(wait) {
            // The child uses the normal single-instance route (warm or cold).
            // No shell interpolation, no notification text in process arguments.
            if let Err(error) = Command::new(&exe).arg(format!("{PREFIX}{id}")).spawn() {
                result = Err(error);
                break;
            }
            wait = Duration::from_secs(2);
        }
        unsafe { CoRevokeClassObject(cookie)? };
        result?;
        Ok(())
    })();
    unsafe { CoUninitialize() };
    run
}

#[cfg(test)]
mod tests {
    use super::*;
    use windows::core::HSTRING;

    // Register a fresh class only in the running COM service. The test binary
    // acts as the client in a separate process, exercising the real Windows
    // proxy and stub without installing the app or posting a desktop toast.
    #[test]
    fn callback_round_trips_across_processes() -> anyhow::Result<()> {
        use windows::Win32::System::Com::CoCreateInstance;
        const CLIENT: &str = "DOTMORN_TEST_NOTIFICATION_CLIENT";
        let client = std::env::var(CLIENT).ok();
        let nonce = client.clone().unwrap_or_else(dotmorn_vault::id);
        anyhow::ensure!(token(&nonce).is_some());
        let class = GUID::from_u128(uuid::Uuid::parse_str(&nonce)?.as_u128());
        anyhow::ensure!(class != ID);
        unsafe { CoInitializeEx(None, COINIT_MULTITHREADED).ok()? };
        let result = (|| -> anyhow::Result<()> {
            if client.is_some() {
                let callback: INotificationActivationCallback =
                    unsafe { CoCreateInstance(&class, None, CLSCTX_LOCAL_SERVER)? };
                let click = |id: &str| unsafe {
                    callback.Activate(&HSTRING::from(AUMID), &HSTRING::from(id), &[])
                };
                anyhow::ensure!(click("not-a-notification").is_err());
                click(&nonce)?;
                return Ok(());
            }
            let (tx, rx) = sync_channel(2);
            let factory: IClassFactory = Factory(tx).into();
            let exe = std::env::current_exe()?;
            let cookie = unsafe {
                CoRegisterClassObject(&class, &factory, CLSCTX_LOCAL_SERVER, REGCLS_MULTIPLEUSE)
            }?;
            let child = Command::new(exe)
                .args([
                    "--exact",
                    "notifications::activation::tests::callback_round_trips_across_processes",
                ])
                .env(CLIENT, &nonce)
                .output();
            unsafe { CoRevokeClassObject(cookie)? };
            let child = child?;
            anyhow::ensure!(
                child.status.success(),
                "COM client failed: {} {}",
                String::from_utf8_lossy(&child.stdout),
                String::from_utf8_lossy(&child.stderr)
            );
            anyhow::ensure!(rx.try_recv()? == nonce && rx.try_recv().is_err());
            Ok(())
        })();
        unsafe { CoUninitialize() };
        result
    }

    #[test]
    fn real_com_factory_routes_only_our_opaque_ids() -> Result<()> {
        let (tx, rx) = sync_channel(4);
        let factory: IClassFactory = Factory(tx).into();
        let callback: INotificationActivationCallback = unsafe { factory.CreateInstance(None)? };
        let id = dotmorn_vault::id();
        let click = |app: &str, value: &str| unsafe {
            callback.Activate(&HSTRING::from(app), &HSTRING::from(value), &[])
        };
        assert!(click("another.app", &id).is_err());
        assert!(click(AUMID, "--open-other").is_err());
        assert!(rx.try_recv().is_err());
        click(AUMID, &id)?;
        assert_eq!(rx.try_recv().unwrap(), id);
        assert_eq!(format!("{{{ID:?}}}"), super::super::CLSID);
        Ok(())
    }
}
