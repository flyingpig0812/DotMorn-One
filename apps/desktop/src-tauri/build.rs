fn main() {
    use std::{env, fs, path::PathBuf};
    let out = PathBuf::from(env::var_os("OUT_DIR").unwrap());
    let os = env::var("CARGO_CFG_TARGET_OS").unwrap();
    if !matches!(os.as_str(), "android" | "ios") {
        let binary = if os == "windows" {
            "dotmorn-mcp.exe"
        } else {
            "dotmorn-mcp"
        };
        println!("cargo:rerun-if-env-changed=DOTMORN_MCP_BIN");
        let from = env::var_os("DOTMORN_MCP_BIN")
            .map(PathBuf::from)
            .unwrap_or_else(|| {
                out.ancestors()
                    .find(|p| p.file_name().is_some_and(|s| s == "build"))
                    .and_then(|dir| dir.parent())
                    .expect("Cargo profile directory")
                    .join(binary)
            });
        println!("cargo:rerun-if-changed={}", from.display());
        if from.is_file() {
            fs::copy(from, out.join("mcp-bin")).expect("embed MCP service");
        } else {
            if env::var_os("DOTMORN_MCP_BIN").is_some() {
                panic!("missing MCP service binary")
            }
            println!("cargo:warning=Build dotmorn-mcp before packaging the desktop application");
            fs::write(out.join("mcp-bin"), []).unwrap();
        }
    }
    println!("cargo:rerun-if-env-changed=DOTMORN_NOTICES");
    let license_file = if matches!(os.as_str(), "android" | "ios") {
        let target = env::var("TARGET").unwrap();
        let path = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("../build")
            .join(format!("native-notices-{target}.txt"));
        if !path.exists() && env::var("PROFILE").as_deref() == Ok("release") {
            panic!("Run the mobile build via scripts/tauri.mjs to include the Rust licenses")
        }
        path.exists().then_some(path)
    } else {
        env::var_os("DOTMORN_NOTICES").map(PathBuf::from)
    };
    let notices = if let Some(path) = license_file {
        println!("cargo:rerun-if-changed={}", path.display());
        fs::read(path).expect("read resolved Rust licenses")
    } else {
        vec![]
    };
    fs::write(out.join("notices.txt"), notices).unwrap();
    tauri_build::build()
}
