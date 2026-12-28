#![cfg(windows)]
// Simulate an indexer holding a short Windows handle without FILE_SHARE_DELETE.
// A retry may outlast that handle, but never a change to the source revision.
use anyhow::Result;
use dotmorn_vault::Vault;
use std::{fs, os::windows::fs::OpenOptionsExt, sync::Arc, thread, time::Duration};
use windows_sys::Win32::Storage::FileSystem::{FILE_SHARE_READ, FILE_SHARE_WRITE};

fn sample(change: bool) -> Result<()> {
    let temp = tempfile::tempdir()?;
    let root = temp.path().join("测试库");
    let profile = temp.path().join("profile");
    fs::create_dir(&root)?;
    fs::create_dir(&profile)?;
    let mut v = Vault::open(&root, &profile)?;
    let file = "勾选.md";
    let path = v.root.join(file);
    fs::write(&path, "- [ ] 核对")?;
    let rev = v.required(file)?.revision;
    let target = path.clone();
    v.hook = Some(Arc::new(move |_, _, _| {
        let path = target.clone();
        let lock = fs::File::options()
            .read(true)
            .share_mode(FILE_SHARE_READ | FILE_SHARE_WRITE)
            .open(&path)
            .unwrap();
        let release = thread::spawn(move || {
            thread::sleep(Duration::from_millis(85));
            if change {
                fs::write(path, "外部写入").unwrap();
            }
            drop(lock);
        });
        Box::new(move |saved| {
            release.join().unwrap();
            assert_eq!(saved, !change);
        })
    }));
    let changed = v.replace(file, "- [x] 核对", &rev);
    if change {
        assert!(changed.err().unwrap().to_string().contains("内容已变化"));
        assert_eq!(fs::read_to_string(path)?, "外部写入");
    } else {
        changed?;
        assert_eq!(fs::read_to_string(path)?, "- [x] 核对");
    }
    assert_eq!(fs::read_dir(&v.root)?.count(), 1);
    Ok(())
}

#[test]
fn short_sharing_lock_allows_bounded_retry() -> Result<()> {
    sample(false)
}

#[test]
fn changed_while_waiting_preserves_external_version() -> Result<()> {
    sample(true)
}
