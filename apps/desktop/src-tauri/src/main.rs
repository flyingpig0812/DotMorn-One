#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
fn main() {
    #[cfg(windows)]
    if std::env::args_os()
        .nth(1)
        .is_some_and(|a| a == "--dotmorn-notification-server")
    {
        if dotmorn_one_lib::serve_notifications().is_err() {
            std::process::exit(1)
        }
        return;
    }
    if std::env::args_os()
        .nth(1)
        .is_some_and(|a| a == "--dotmorn-apply-update")
    {
        if dotmorn_update::install::helper().is_err() {
            std::process::exit(1)
        }
        return;
    }
    dotmorn_one_lib::run()
}
