// swift-tools-version:5.7
import PackageDescription
let package = Package(
    name: "tauri-plugin-vault-access",
    platforms: [.iOS(.v15)],
    products: [.library(name: "tauri-plugin-vault-access", type: .static, targets: ["tauri-plugin-vault-access"])],
    dependencies: [.package(name: "Tauri", path: "../.tauri/tauri-api")],
    targets: [.target(name: "tauri-plugin-vault-access", dependencies: [.byName(name: "Tauri")], path: "Sources")]
)
