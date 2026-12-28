fn main() {
    if matches!(
        std::env::var("CARGO_CFG_TARGET_OS").as_deref(),
        Ok("ios" | "android")
    ) {
        tauri_plugin::Builder::new(&[])
            .android_path("android")
            .ios_path("ios")
            .build();
    }
}
