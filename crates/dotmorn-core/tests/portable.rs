//! One immutable corpus shared with the device smoke tests. Keep bytes, not
//! rendered strings, as the oracle for imports, exports and repeated opens.
use anyhow::{bail, Result};
use base64::{engine::general_purpose::STANDARD, Engine as _};
use dotmorn_core::{mobile::Libraries, Engine, Request};
use serde_json::{json, Value as V};
use std::{collections::BTreeMap, fs, io::Write, path::Path, sync::Arc};

fn op(name: &str, args: Vec<V>) -> Request {
    Request {
        op: name.into(),
        args,
    }
}
fn denied(_: &str, _: V) -> Result<V> {
    bail!("no external access")
}
fn corpus() -> Result<BTreeMap<String, Vec<u8>>> {
    let files: BTreeMap<String, V> =
        serde_json::from_str(include_str!("../../../tests/fixtures/portable.json"))?;
    files
        .into_iter()
        .map(|(name, v)| {
            let bytes = if let Some(t) = v.as_str() {
                t.as_bytes().to_vec()
            } else {
                STANDARD.decode(v["base64"].as_str().unwrap())?
            };
            Ok((name, bytes))
        })
        .collect()
}
fn check_files(dir: &Path, files: &BTreeMap<String, Vec<u8>>) -> Result<()> {
    for (name, bytes) in files {
        assert_eq!(fs::read(dir.join(name))?, *bytes, "{name} changed")
    }
    Ok(())
}

#[test]
fn shared_desktop_mobile_corpus_roundtrips_without_normalizing() -> Result<()> {
    let d = tempfile::tempdir()?;
    let profile = d.path().join("Runtime");
    let e = Engine::new(&profile, Arc::new(|_, _| {}))?;
    let api = Libraries::new(d.path())?;
    let files = corpus()?;
    let local = api.request(&e, &op("bootstrap", vec![]), denied)?;
    let copy = api.request(
        &e,
        &op("import", vec![local["workspace"]["root"].clone()]),
        |cmd, data| {
            assert_eq!(cmd, "collect");
            let stage = Path::new(data["stage"].as_str().unwrap());
            for (name, bytes) in &files {
                let path = stage.join(name);
                fs::create_dir_all(path.parent().unwrap())?;
                fs::write(path, bytes)?;
            }
            Ok(json!({"skipped":0}))
        },
    )?;
    assert_eq!(copy["files"], files.len());
    let root = &copy["workspace"]["root"];
    check_files(Path::new(root.as_str().unwrap()), &files)?;
    for (name, bytes) in &files {
        if name.ends_with(".md") || name.ends_with(".canvas") || name.ends_with(".base") {
            let note = e.execute("vault", &op("read", vec![json!(name)]))?;
            assert_eq!(note["text"].as_str().unwrap().as_bytes(), bytes, "{name}");
            assert!(!note["revision"].as_str().unwrap().is_empty());
        }
    }
    e.close(copy["workspace"]["jobId"].as_str().unwrap(), false)?;
    drop(e);
    let e = Engine::new(&profile, Arc::new(|_, _| {}))?;
    let reopened = api.request(&e, &op("bootstrap", vec![]), denied)?;
    assert_eq!(reopened["id"], copy["id"]);
    let result = api.request(&e, &op("export", vec![root.clone()]), |cmd, data| {
        assert_eq!(cmd, "publish");
        let stage = Path::new(data["stage"].as_str().unwrap());
        check_files(stage, &files)?;
        assert!(fs::read_dir(stage)?.all(|item| !item
            .unwrap()
            .file_name()
            .to_string_lossy()
            .starts_with('.')));
        Ok(data)
    })?;
    assert_eq!(result["files"], files.len());
    Ok(())
}

#[test]
fn case_and_unicode_collisions_never_overwrite_or_switch_the_workspace() -> Result<()> {
    let d = tempfile::tempdir()?;
    let e = Engine::new(&d.path().join("Runtime"), Arc::new(|_, _| {}))?;
    let api = Libraries::new(d.path())?;
    let local = api.request(&e, &op("bootstrap", vec![]), denied)?;
    for names in [["Note.md", "note.md"], ["café.md", "cafe\u{301}.md"]] {
        let result = api.request(
            &e,
            &op("import", vec![local["workspace"]["root"].clone()]),
            |_, data| {
                let stage = Path::new(data["stage"].as_str().unwrap());
                // A case-insensitive provider can reject create_new before validation.
                for name in names {
                    fs::OpenOptions::new()
                        .write(true)
                        .create_new(true)
                        .open(stage.join(name))?
                        .write_all(name.as_bytes())?;
                }
                Ok(json!({"skipped":0}))
            },
        );
        assert!(result.is_err(), "{names:?} accepted");
        assert_eq!(local["workspace"]["jobId"], e.session()?.id);
        assert_eq!(fs::read_dir(d.path().join("Libraries"))?.count(), 1);
    }
    Ok(())
}
