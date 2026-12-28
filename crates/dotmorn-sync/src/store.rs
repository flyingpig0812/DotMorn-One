//! Same v1 checksum log and text history as the Electron client. Append only after
//! verifying both copies. A truncated/invalid log must never authorize removal.
use super::*;
use std::io::{BufRead, BufReader, Write};
#[derive(Serialize, Deserialize, Clone, PartialEq, Debug, Default)]
pub struct Stamp {
    pub hash: String,
    pub size: u64,
    pub tag: String,
    pub managed: bool,
    pub stamp: String,
}
impl Stamp {
    pub fn data(name: &str, bytes: &[u8], managed: bool) -> Result<Self> {
        Ok(Self {
            hash: revision(bytes),
            size: bytes.len() as u64,
            managed: policy::valid_body(name, bytes, managed)?,
            ..Default::default()
        })
    }
}
pub type Index = BTreeMap<String, Stamp>;
pub struct Baseline {
    pub dir: PathBuf,
    pub data: Index,
    pub first: bool,
}
fn line(v: V) -> Result<Vec<u8>> {
    let raw = serde_json::to_string(&v)?;
    Ok(format!("{} {raw}\n", revision(raw.as_bytes())).into_bytes())
}
const BAD: &str = "同步基线损坏，已禁止写入。请备份后重建基线并手动预览。";
impl Baseline {
    pub fn load(dir: PathBuf) -> Result<Self> {
        let file = dir.join("state.log");
        let mut b = Self {
            dir,
            data: Index::new(),
            first: true,
        };
        if !file.try_exists()? {
            return Ok(b);
        }
        vault::regular(&file)?;
        let mut lines = BufReader::new(fs::File::open(&file)?);
        let mut buf = String::new();
        loop {
            buf.clear();
            if lines.read_line(&mut buf)? == 0 {
                break;
            }
            let (sum, raw) = buf
                .strip_suffix('\n')
                .and_then(|s| s.split_once(' '))
                .context(BAD)?;
            ensure!(revision(raw.as_bytes()) == sum, BAD);
            let value: V = serde_json::from_str(raw).context(BAD)?;
            let rows = if b.first {
                ensure!(value["version"] == 1, BAD);
                b.first = false;
                value["entries"].as_array().context(BAD)?.as_slice()
            } else {
                std::slice::from_ref(&value)
            };
            for row in rows {
                ensure!(row.as_array().is_some_and(|r| r.len() == 2), BAD);
                let name = row[0].as_str().context(BAD)?;
                policy::safe(name).context(BAD)?;
                if row[1].is_null() {
                    b.data.remove(name);
                    continue;
                }
                let stamp: Stamp = serde_json::from_value(row[1].clone()).context(BAD)?;
                ensure!(
                    stamp.hash.len() == 64
                        && stamp.hash.bytes().all(|b| b.is_ascii_hexdigit())
                        && stamp.size <= policy::limit(name) as u64,
                    BAD
                );
                b.data.insert(name.to_string(), stamp);
            }
        }
        ensure!(!b.first, BAD);
        policy::check_names(b.data.keys())?;
        Ok(b)
    }
    pub fn reset(dir: &Path) -> Result<()> {
        let path = dir.join("state.log");
        if path.try_exists()? {
            vault::regular(&path)?;
            fs::rename(path, dir.join(format!("state.log.damaged-{}", vault::id())))?;
        }
        Ok(())
    }
    pub fn save(&mut self) -> Result<()> {
        let entries = self.data.iter().collect::<Vec<_>>();
        vault::atomic(
            &self.dir.join("state.log"),
            &line(json!({"version":1,"entries":entries}))?,
        )?;
        self.first = false;
        Ok(())
    }
    pub fn checkpoint(&mut self, name: &str, item: Option<Stamp>) -> Result<()> {
        let path = self.dir.join("state.log");
        vault::regular(&path)?;
        let mut f = fs::OpenOptions::new().append(true).open(&path)?;
        f.write_all(&line(json!([name, item]))?)?;
        f.sync_all()?;
        match item {
            None => {
                self.data.remove(name);
            }
            Some(v) => {
                self.data.insert(name.to_owned(), v);
            }
        }
        Ok(())
    }
    pub fn remember(&self, name: &str, info: &Stamp, body: &[u8]) -> Result<()> {
        if policy::is_text(name) && info.size <= vault::NOTE_LIMIT as u64 {
            ensure!(revision(body) == info.hash, "文件已变化");
            let path = self.dir.join(format!("{}.base-text", info.hash));
            vault::atomic(&path, body)?;
        }
        Ok(())
    }
    pub fn previous(&self, name: &str) -> Option<String> {
        let info = self.data.get(name)?;
        let p = self.dir.join(format!("{}.base-text", info.hash));
        vault::regular(&p).ok()?;
        let b = vault::limited(&p, vault::NOTE_LIMIT).ok()?;
        if revision(&b) == info.hash {
            String::from_utf8(b).ok()
        } else {
            None
        }
    }
    pub fn prune(&self) -> Result<()> {
        let keep: HashSet<_> = self.data.values().map(|s| s.hash.as_str()).collect();
        for ent in fs::read_dir(&self.dir)? {
            let ent = ent?;
            let name = ent.file_name();
            let name = name.to_string_lossy();
            if let Some(s) = name
                .strip_suffix(".base-text")
                .filter(|s| s.len() == 64 && s.bytes().all(|b| b.is_ascii_hexdigit()))
            {
                if !keep.contains(s) && vault::regular(&ent.path()).is_ok() {
                    fs::remove_file(ent.path())?
                }
            }
        }
        Ok(())
    }
}
