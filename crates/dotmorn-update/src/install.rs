//! Isolated helper: launched only after explicit user consent and a save barrier.
//! The helper revalidates the staged package and the previously running image.
use super::*;
use dotmorn_vault::{atomic, id, limited, plain};
use std::{
    io::{Read, Write},
    process::Command,
};
use tempfile::NamedTempFile;

pub fn kind(exe: &Path) -> &'static str {
    if cfg!(debug_assertions) {
        return "dev";
    }
    if !cfg!(all(windows, target_arch = "x86_64")) {
        return "unknown";
    }
    let Some(base) = exe.parent() else {
        return "unknown";
    };
    if base.join("uninstall.exe").is_file()
        && exe.file_name().is_some_and(|f| f == "dotmorn-one.exe")
    {
        return "setup";
    }
    if exe.file_name().is_some_and(|f| f == "DotMorn One.exe")
        && limited(&base.join("RELEASE.txt"), 8192)
            .is_ok_and(|b| b.starts_with(b"DotMorn One Tauri "))
    {
        return "zip";
    }
    "portable"
}
fn copy_new(from: &Path, to: &Path) -> Result<()> {
    regular(from)?;
    let mut file = fs::File::create_new(to)?;
    std::io::copy(&mut fs::File::open(from)?, &mut file)?;
    file.sync_all()?;
    Ok(())
}
#[derive(Serialize, Deserialize)]
struct Job {
    program: PathBuf,
    signed: Signed,
    kind: String,
    prefs: Preferences,
    pid: u32,
}
pub(super) fn prepare(profile: &Path, dir: &Path, s: &Status, package: &Path) -> Result<PathBuf> {
    let exe = std::env::current_exe()?;
    let release = s.proof(KEY.context("缺少更新公钥")?)?;
    ensure!(
        kind(&exe) == s.kind && dunce::canonicalize(&exe)? == exe,
        "程序目录已发生变化"
    );
    let base = exe.parent().context("程序路径不合法")?;
    let destination = if s.kind == "zip" {
        base.parent().context("请在独立目录中使用解压版")?
    } else {
        base
    };
    NamedTempFile::new_in(destination).context("没有更新目录写权限")?;
    #[cfg(windows)]
    for location in [destination, dir] {
        use std::os::windows::ffi::OsStrExt;
        let path: Vec<_> = location.as_os_str().encode_wide().chain([0]).collect();
        let mut available = 0u64;
        // GetDiskFreeSpaceExW receives a terminated string and writes one u64.
        ensure!(
            unsafe {
                windows_sys::Win32::Storage::FileSystem::GetDiskFreeSpaceExW(
                    path.as_ptr(),
                    &mut available,
                    std::ptr::null_mut(),
                    std::ptr::null_mut(),
                )
            } != 0
                && available >= release.asset.size * 4,
            "更新目录可用空间不足"
        );
    }
    let work = checked_dir(dir, &id())?;
    if s.prefs.backup {
        let backup = checked_dir(&work, "configuration")?;
        for item in fs::read_dir(profile)? {
            let entry = item?;
            let path = entry.path();
            if path.extension().is_some_and(|ext| ext == "json") && entry.file_type()?.is_file() {
                copy_new(&path, &backup.join(entry.file_name()))?;
            }
        }
    }
    let job = Job {
        program: exe.clone(),
        signed: s.snapshot.clone().context("签名不可用")?,
        kind: s.kind.clone(),
        prefs: s.prefs.clone(),
        pid: std::process::id(),
    };
    atomic_json(&work.join("job.json"), &json!(job))?;
    copy_new(&exe, &work.join("dotmorn-update.exe"))?;
    copy_new(package, &work.join(&release.asset.name))?;
    Ok(work)
}
pub(super) fn launch(dir: &Path) -> Result<()> {
    let mut cmd = Command::new(dir.join("dotmorn-update.exe"));
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000);
    }
    let mut child = cmd.arg("--dotmorn-apply-update").current_dir(dir).spawn()?;
    for _ in 0..200 {
        if child.try_wait()?.is_some() {
            bail!("更新程序未能通过准备检查")
        }
        if dir.join("ready").is_file() {
            atomic(&dir.join("proceed"), b"yes")?;
            return Ok(());
        }
        std::thread::sleep(Duration::from_millis(100));
    }
    let _ = child.kill();
    let _ = child.wait();
    bail!("更新准备超时，未关闭当前应用")
}
#[cfg(windows)]
fn wait(dir: &Path, pid: u32) -> Result<()> {
    use windows_sys::Win32::{
        Foundation::{CloseHandle, WAIT_OBJECT_0},
        System::Threading::{OpenProcess, WaitForSingleObject, PROCESS_SYNCHRONIZE},
    };
    // A process handle prevents PID reuse between the ready signal and exit.
    let process = unsafe { OpenProcess(PROCESS_SYNCHRONIZE, 0, pid) };
    ensure!(!process.is_null(), "原程序已退出");
    let result = (|| -> Result<()> {
        atomic(&dir.join("ready"), b"ok")?;
        ensure!(
            unsafe { WaitForSingleObject(process, 120000) } == WAIT_OBJECT_0,
            "等待应用退出超时"
        );
        ensure!(limited(&dir.join("proceed"), 3)? == b"yes", "安装未获授权");
        Ok(())
    })();
    unsafe { CloseHandle(process) };
    result
}
#[cfg(not(windows))]
fn wait(_dir: &Path, _pid: u32) -> Result<()> {
    bail!("该平台未启用 Windows 更新程序")
}

fn replace(from: &Path, target: &Path) -> Result<()> {
    regular(from)?;
    regular(target)?;
    let mut t = NamedTempFile::new_in(target.parent().context("无效的程序目录")?)?;
    std::io::copy(&mut fs::File::open(from)?, &mut t)?;
    t.as_file().sync_all()?;
    t.persist(target).map_err(|e| e.error)?;
    Ok(())
}
fn unzip(package: &Path, destination: &Path, version: &str) -> Result<PathBuf> {
    verify::parse(version)?;
    let dir = destination.join(format!("DotMorn-One-Tauri-{version}-win-x64"));
    ensure!(!dir.try_exists()?, "目标版本目录已存在");
    let staging = tempfile::tempdir_in(destination)?;
    let mut zip = zip::ZipArchive::new(fs::File::open(package)?)?;
    ensure!((2..=12).contains(&zip.len()), "无效的 ZIP 包内容");
    let mut total = 0;
    for i in 0..zip.len() {
        let mut file = zip.by_index(i)?;
        ensure!(
            matches!(
                file.name(),
                "DotMorn One.exe"
                    | "RELEASE.txt"
                    | "LICENSE"
                    | "THIRD-PARTY-NOTICES.txt"
                    | "README.txt"
            ) && file.is_file()
                && !file.is_symlink(),
            "拒绝未知的 ZIP 内容"
        );
        let mut out = fs::File::create_new(staging.path().join(file.name()))?;
        let n = std::io::copy(&mut file.by_ref().take(512 * 1024 * 1024 + 1), &mut out)?;
        total += n;
        ensure!(
            n > 0 && n == file.size() && total <= 512 * 1024 * 1024,
            "ZIP 解压大小异常"
        );
        out.flush()?;
        out.sync_all()?;
    }
    ensure!(
        limited(&staging.path().join("RELEASE.txt"), 8192)?
            .starts_with(format!("DotMorn One Tauri {version}\n").as_bytes()),
        "解压版版本标记不匹配"
    );
    regular(&staging.path().join("DotMorn One.exe"))?;
    fs::rename(staging.path(), &dir)?;
    Ok(dir.join("DotMorn One.exe"))
}
fn deploy(job: &Job, dir: &Path, package: &Path, release: &Release) -> Result<PathBuf> {
    let old = &job.program;
    let base = old.parent().context("程序目录无效")?;
    ensure!(
        plain(&fs::symlink_metadata(base)?) && dunce::canonicalize(old)? == *old,
        "程序路径已变更"
    );
    verify::check(package, &release.asset)?;
    if job.kind == "zip" {
        return unzip(
            package,
            base.parent().context("解压目录无效")?,
            &release.version,
        );
    }
    let backup = dir.join("previous.exe");
    copy_new(old, &backup)?;
    let result = (|| -> Result<()> {
        match job.kind.as_str() {
            "portable" => {
                replace(package, old)?;
                verify::check(old, &release.asset)?;
            }
            "setup" => {
                let status = Command::new(package)
                    .args(["/S", "/UPDATE"])
                    .arg(format!("/D={}", base.display()))
                    .status()?;
                ensure!(
                    status.success() && verify::hash(old)? != verify::hash(&backup)?,
                    "安装程序未替换旧版本"
                );
            }
            _ => bail!("安装类型不受支持"),
        }
        Ok(())
    })();
    if let Err(e) = result {
        if old.try_exists()? {
            replace(&backup, old)?
        } else {
            copy_new(&backup, old)?
        }
        return Err(e);
    }
    Ok(old.clone())
}
pub fn helper() -> Result<()> {
    ensure!(
        cfg!(all(windows, target_arch = "x86_64")) && !cfg!(debug_assertions),
        "不支持更新安装"
    );
    let this = std::env::current_exe()?;
    ensure!(
        this.file_name().is_some_and(|s| s == "dotmorn-update.exe"),
        "无效更新入口"
    );
    let dir = this.parent().context("无效目录")?;
    ensure!(
        dir.parent()
            .and_then(|p| p.file_name())
            .is_some_and(|f| f == "updates-tauri")
            && dunce::canonicalize(dir)? == dir,
        "无效的更新目录"
    );
    let job: Job = serde_json::from_value(strict_json(&dir.join("job.json"))?)?;
    let release = job.signed.verify(
        KEY.context("需要更新公钥")?,
        CURRENT,
        &job.prefs.channel,
        &job.kind,
    )?;
    let package = dir.join(&release.asset.name);
    let own = verify::hash(&this)?;
    ensure!(
        job.kind == kind(&job.program) && verify::hash(&job.program)? == own,
        "原始程序不匹配"
    );
    verify::check(&package, &release.asset)?;
    wait(dir, job.pid)?;
    ensure!(verify::hash(&job.program)? == own, "更新前原程序已经变化");
    let result = deploy(&job, dir, &package, &release);
    atomic_json(
        &dir.join("result.json"),
        &json!({"installed":result.is_ok(),"version":release.version}),
    )?;
    if job.prefs.restart {
        let program = result.as_ref().unwrap_or(&job.program);
        Command::new(program)
            .current_dir(program.parent().unwrap())
            .spawn()?;
    }
    result.map(|_| ())
}

#[cfg(test)]
mod tests {
    use super::*;
    use verify::Asset;
    fn setup(path: &Path, kind: &str, package: &Path) -> (Job, Release) {
        let version = "99.0.0".to_owned();
        let job = Job {
            program: path.into(),
            kind: kind.to_string(),
            signed: Signed::new(version.clone(), b"", b""),
            prefs: Default::default(),
            pid: 1,
        };
        let asset = Asset {
            name: verify::filename(&version, kind).unwrap(),
            size: package.metadata().unwrap().len(),
            sha256: verify::hash(package).unwrap(),
        };
        (
            job,
            Release {
                asset,
                version,
                notes: String::new(),
                date: String::new(),
            },
        )
    }
    #[test]
    fn portable_backup_and_restore() {
        let t = tempfile::tempdir().unwrap();
        let dir = dunce::canonicalize(t.path()).unwrap();
        let exe = dir.join("DotMorn One.exe");
        let pkg = dir.join("update.exe");
        fs::write(&exe, "original").unwrap();
        fs::write(&pkg, "incoming").unwrap();
        let (job, r) = setup(&exe, "portable", &pkg);
        fs::write(&pkg, "tampered").unwrap();
        assert!(deploy(&job, &dir, &pkg, &r).is_err());
        assert_eq!(fs::read(&exe).unwrap(), b"original");
        fs::write(&pkg, "incoming").unwrap();
        deploy(&job, &dir, &pkg, &r).unwrap();
        assert_eq!(fs::read(&exe).unwrap(), b"incoming");
        let backup = dir.join("previous.exe");
        replace(&backup, &exe).unwrap();
        assert_eq!(fs::read(&exe).unwrap(), b"original");
    }
    #[test]
    fn zip_validation_and_no_overwrite() {
        let t = tempfile::tempdir().unwrap();
        let dir = t.path();
        let z = dir.join("bundle.zip");
        for filename in ["../escape.exe", "DotMorn One.exe"] {
            let mut zip = zip::ZipWriter::new(fs::File::create(&z).unwrap());
            for (file, body) in [
                ("RELEASE.txt", "DotMorn One Tauri 99.0.0\n"),
                (filename, "binary"),
            ] {
                zip.start_file(file, zip::write::SimpleFileOptions::default())
                    .unwrap();
                zip.write_all(body.as_bytes()).unwrap();
            }
            zip.finish().unwrap();
            let installed = unzip(&z, dir, "99.0.0");
            if filename.starts_with("..") {
                assert!(installed.is_err());
                assert!(!dir.join("escape.exe").exists())
            } else {
                assert_eq!(fs::read(installed.unwrap()).unwrap(), b"binary");
                assert!(unzip(&z, dir, "99.0.0").is_err());
            }
        }
    }
}
