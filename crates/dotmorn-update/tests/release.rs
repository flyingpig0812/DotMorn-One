use base64::{engine::general_purpose::STANDARD, Engine};
use dotmorn_update::verify::*;
use ring::{
    rand::SystemRandom,
    signature::{Ed25519KeyPair, KeyPair},
};
use serde_json::json;

#[test]
fn rejects_incorrect_runtime_arch_channel_duplicates_and_tampering() {
    let pair = Ed25519KeyPair::generate_pkcs8(&SystemRandom::new()).unwrap();
    let signer = Ed25519KeyPair::from_pkcs8(pair.as_ref()).unwrap();
    let mut der = vec![
        0x30, 0x2a, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x03, 0x21, 0x00,
    ];
    der.extend_from_slice(signer.public_key().as_ref());
    let key = format!(
        "-----BEGIN PUBLIC KEY-----\n{}\n-----END PUBLIC KEY-----",
        STANDARD.encode(der)
    );
    let version = "1.0.0-rc.2";
    let name = filename(version, "zip").unwrap();
    let a = json!({"type":"zip","name":name,"size":42,"sha256":"f".repeat(64)});
    let m = json!({"product":"DotMorn One","version":version,"runtime":"tauri","schemaVersion":2,"channel":"preview","minSupportedVersion":"0.1.2","date":"","notes":"升级","platforms":{"windows-x64":{"assets":[a]}}});
    let signed = |v: &serde_json::Value| {
        let raw = serde_json::to_vec(v).unwrap();
        Signed::new(version.into(), &raw, signer.sign(&raw).as_ref())
    };
    let valid = signed(&m);
    assert_eq!(
        valid
            .verify(&key, "0.1.2", "preview", "zip")
            .unwrap()
            .asset
            .size,
        42
    );
    for (current, channel, kind) in [
        ("0.1.2", "stable", "zip"),
        ("0.1.2", "preview", "setup"),
        ("1.0.0", "preview", "zip"),
        (version, "preview", "zip"),
    ] {
        assert!(valid.verify(&key, current, channel, kind).is_err());
    }
    for (k, v) in [
        ("platforms", json!({"windows-arm64":{"assets":[a]}})),
        ("minSupportedVersion", json!("0.1.3")),
        ("schemaVersion", json!(3)),
        ("channel", json!("stable")),
        ("runtime", json!("electron")),
        ("product", json!("other")),
        ("platforms", json!({"windows-x64":{"assets":[a,a]}})),
        ("version", json!("2.0.0")),
    ] {
        let mut wrong = m.clone();
        wrong[k] = v;
        assert!(signed(&wrong)
            .verify(&key, "0.1.2", "preview", "zip")
            .is_err())
    }
    let mut tampered = valid.clone();
    tampered.raw = STANDARD.encode(b"changed");
    assert!(tampered.verify(&key, "0.1.2", "preview", "zip").is_err());
}
#[test]
fn filters_drafts_legacy_packages_and_sorts_prereleases() {
    let row = |tag: &str, asset: &str, draft: bool| json!({"tag_name":tag,"prerelease":tag.contains('-'),"draft":draft,"assets":[{"name":asset}]});
    let list = json!([
        row("v5.1.2", MANIFEST, false),
        row("v6.0.0-beta.10", MANIFEST, false),
        row("v6.0.0-beta.9", MANIFEST, false),
        row("v7.0.0", MANIFEST, true),
        row("v8.0.0", "dotmorn-one-tauri.json", false)
    ]);
    assert_eq!(
        select(&list, "stable", "setup").unwrap().to_string(),
        "5.1.2"
    );
    assert_eq!(
        select(&list, "preview", "portable").unwrap().to_string(),
        "6.0.0-beta.10"
    );
    for bad in [
        "1.0.01",
        "v1.0.0",
        "../bad",
        "3.2.1-unknown.1",
        "1.2.3+names",
    ] {
        assert!(parse(bad).is_err())
    }
}
