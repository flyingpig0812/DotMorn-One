//! Cross-format tests use in-memory signing material and disposable files only.
use super::*;
use base64::{engine::general_purpose::STANDARD, Engine};
use ring::{
    rand::SystemRandom,
    signature::{Ed25519KeyPair, KeyPair},
};
use verify::Signed;

#[test]
fn linux_channels_ignore_other_platforms_and_unpublished_versions() {
    let row = |tag: &str, asset: &str, draft: bool| {
        json!({
            "tag_name":tag, "assets":[{"name":asset}], "prerelease":false, "draft":draft,
        })
    };
    let releases = json!([
        row("v7.0.0", verify::MANIFEST, false),
        row("v8.0.0", verify::LINUX_MANIFEST, true),
        row("v3.0.0-rc.1", verify::LINUX_MANIFEST, false),
        row("v2.0.0", verify::LINUX_MANIFEST, false),
    ]);
    for (kind, channel, version) in [
        ("deb", "stable", "2.0.0"),
        ("appimage", "preview", "3.0.0-rc.1"),
        ("setup", "stable", "7.0.0"),
    ] {
        assert_eq!(
            verify::select(&releases, channel, kind)
                .unwrap()
                .to_string(),
            version
        );
    }
}

#[test]
fn linux_updates_never_launch_packages_and_recheck_before_reveal() {
    let key = Ed25519KeyPair::generate_pkcs8(&SystemRandom::new()).unwrap();
    let signer = Ed25519KeyPair::from_pkcs8(key.as_ref()).unwrap();
    let mut der = vec![
        0x30, 0x2a, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x03, 0x21, 0x00,
    ];
    der.extend(signer.public_key().as_ref());
    let key = format!(
        "-----BEGIN PUBLIC KEY-----\n{}\n-----END PUBLIC KEY-----",
        STANDARD.encode(der)
    );
    let version = "99.0.0";
    for kind in ["deb", "appimage"] {
        let temp = tempfile::tempdir().unwrap();
        let profile = dunce::canonicalize(temp.path()).unwrap();
        let open = |key: &str| {
            Manager::load(
                &profile,
                Arc::new(|_| {}),
                kind,
                network::Source::default(),
                key.to_owned(),
            )
            .unwrap()
        };
        let blank = open("");
        assert!(!blank.due(true));
        assert_eq!(blank.state().view()["canUpdate"], false);
        let manager = open(&key);
        assert!(manager.due(true));
        let file = verify::filename(version, kind).unwrap();
        let path = checked_dir(&manager.dir, version).unwrap().join(&file);
        fs::write(&path, b"fixture").unwrap();
        let raw = |platform: &str| {
            serde_json::to_vec(&json!({
                "product":"DotMorn One", "runtime":"tauri", "platform":platform,
                "version":version, "arch":"x64", "date":"", "notes":"test",
                "assets":[{"name":file,"sha256":verify::hash(&path).unwrap(),"size":7}]
            }))
            .unwrap()
        };
        let signed = |p: &str| {
            let data = raw(p);
            Signed::new(version.into(), &data, signer.sign(&data).as_ref())
        };
        let sig = signed("linux");
        assert!(signed("win32")
            .verify(&key, CURRENT, "stable", kind)
            .is_err());
        for other in ["portable", "setup", "deb", "appimage"] {
            assert_eq!(
                sig.verify(&key, CURRENT, "stable", other).is_ok(),
                kind == other
            );
        }
        {
            let mut state = manager.state();
            state.snapshot = Some(sig);
            state.release = Some(state.proof(&key).unwrap());
            state.stage("ready", "fixture");
            state.prompt = now();
            manager.save(&state).unwrap();
        }
        assert!(manager.install().is_err());
        assert_eq!(manager.verified_linux_package().unwrap(), path);
        manager.command("later", &V::Null).unwrap();
        let restored = open(&key);
        assert_eq!(restored.state().stage, "deferred");
        assert_eq!(restored.verified_linux_package().unwrap(), path);
        fs::write(&path, b"changed").unwrap();
        assert!(restored.verified_linux_package().is_err());
        assert_eq!(restored.state().stage, "failed");
    }
}
