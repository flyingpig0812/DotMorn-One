use super::*;
use base64::{engine::general_purpose::STANDARD as B64, Engine as _};
use files::{copy_exclusive, relative, resolve_link};
use std::collections::HashMap;
pub const MIB: usize = 1024 * 1024;
pub fn supported(s: &str) -> bool {
    !s.is_empty()&&"png jpg jpeg gif webp avif bmp svg ico tif tiff heic heif psd ai eps pdf doc docx ppt pptx wps dps odt odp rtf epub mobi azw3 xls xlsx xlsm et ods csv tsv mp3 wav flac ogg m4a aac opus wma amr mp4 webm mov mkv avi wmv flv m4v zip rar 7z tar gz bz2 xz txt log text json jsonl xml yaml yml toml ini conf properties html htm css scss less vue jsx tsx js ts mjs cjs java cs go php py rb rs c cpp h hpp sql kt swift dart lua scala sh ps1 bat cmd fig sketch xd dwg dxf step stl xmind mm vsd vsdx drawio ttf otf woff woff2 eml msg db sqlite sqlite3".split_whitespace().any(|x|x==s)
}
pub fn image_mime(e: &str) -> Option<&'static str> {
    Some(match e {
        "png" => "image/png",
        "gif" => "image/gif",
        "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp",
        "avif" => "image/avif",
        "bmp" => "image/bmp",
        "ico" => "image/x-icon",
        "svg" => "image/svg+xml",
        _ => return None,
    })
}
pub fn media_mime(e: &str) -> Option<&'static str> {
    Some(match e {
        "mp4" | "m4v" => "video/mp4",
        "webm" => "video/webm",
        "mov" => "video/quicktime",
        "mkv" => "video/x-matroska",
        "avi" => "video/x-msvideo",
        "mp3" => "audio/mpeg",
        "wav" => "audio/wav",
        "ogg" | "opus" => "audio/ogg",
        "m4a" => "audio/mp4",
        "flac" => "audio/flac",
        "aac" => "audio/aac",
        _ => return None,
    })
}
pub fn as_base64(data: &[u8]) -> String {
    B64.encode(data)
}
pub fn hash_file(p: &Path) -> Result<String> {
    let mut file = File::open(p)?;
    let mut h = Sha256::new();
    let mut buf = [0u8; 65536];
    loop {
        let n = file.read(&mut buf)?;
        if n == 0 {
            break;
        }
        h.update(&buf[..n]);
    }
    Ok(h.finalize().iter().map(|b| format!("{b:02x}")).collect())
}
impl Vault {
    pub fn image(&self, note: &str, href: &str) -> Result<V> {
        let file = resolve_link(note, href)?;
        let mime = image_mime(&ext(&file)).context("不支持该图片类型")?;
        let bytes = limited(&self.resolve(&file)?, 12 * MIB)?;
        Ok(json!(format!("data:{mime};base64,{}", B64.encode(&bytes))))
    }
    pub fn preview_asset(&self, name: &str, info: bool) -> Result<V> {
        let k = ext(name);
        ensure!(supported(&k), "无效附件");
        let p = self.resolve(name)?;
        let m = p.metadata()?;
        ensure!(m.is_file(), "不是文件");
        let size = m.len();
        let mut v = json!({"size":size});
        if info || image_mime(&k).is_some() || k == "pdf" || media_mime(&k).is_some() {
            return Ok(v);
        }
        if matches!(k.as_str(),"xlsx"|"docx"|"zip"){
            ensure!(size<=32*MIB as u64,"预览超过上限");
            let mut zip=zip::ZipArchive::new(File::open(p)?)?;
            ensure!(zip.len()<=3000,"压缩包条目太多");
            let mut parts=serde_json::Map::new();let mut names=vec![];let mut total=0;
            let word=regex::Regex::new(r"(?i)^word/(document\.xml|_rels/document\.xml\.rels|media/[\w.-]+\.(png|jpe?g))$")?;
            let sheet=regex::Regex::new(r"^xl/(sharedStrings\.xml|styles\.xml|workbook\.xml|_rels/workbook\.xml\.rels|worksheets/sheet\d+\.xml)$")?;
            for i in 0..zip.len(){
                let file=zip.by_index(i)?;let key=file.name().to_string();let len=file.size();
                ensure!(key.len()<=1024,"文件名过长");
                names.push(format!("{key} · {len} B"));
                if k=="docx"&&word.is_match(&key)||k=="xlsx"&&sheet.is_match(&key){
                    ensure!(len<=6*MIB as u64&&!parts.contains_key(&key),"Office 文件异常");
                    total+=len;ensure!(total<=20*MIB as u64,"Office 预览超限");
                    let mut data=vec![];file.take(len+1).read_to_end(&mut data)?;
                    ensure!(data.len() as u64==len,"内容损坏");
                    parts.insert(key,json!(B64.encode(data)));
                }
            }v["entries"]=json!(names);v["parts"]=V::Object(parts);
        }else if "txt log text json jsonl xml yaml yml toml ini conf properties html htm css scss less vue jsx tsx js ts mjs cjs java cs go php py rb rs c cpp h hpp sql kt swift dart lua scala sh ps1 bat cmd csv tsv".split_whitespace().any(|x|x==k){
            v["body"]=json!(B64.encode(limited(&p,4*MIB)?));
        }
        Ok(v)
    }
}
#[derive(Deserialize)]
pub struct Meta {
    pub name: String,
    pub size: u64,
}
pub struct Batch {
    pub root: PathBuf,
    dir: tempfile::TempDir,
    note: String,
    folder: String,
    items: Vec<Meta>,
    options: V,
}
impl Batch {
    pub fn new(v: &Vault, note: &str, items: Vec<Meta>, rule: &str, options: V) -> Result<Self> {
        if !note.is_empty() {
            v.resolve(note)?;
        }
        let folder = match rule {
            "Assets" => options["folder"]
                .as_str()
                .context("附件目录无效")?
                .to_owned(),
            _ if note.is_empty() => "Assets".into(),
            "named" => child(parent(note), &format!("{}.assets", stem(note)))?,
            "here" => parent(note).to_string(),
            _ => bail!("非法附件规则"),
        };
        if !folder.is_empty() {
            for s in folder.split('/') {
                segment(s)?;
            }
        }
        ensure!(
            !items.is_empty()
                && items.len() as u64 <= options["count"].as_u64().unwrap_or(0).min(100),
            "附件数量超限"
        );
        let mut total = 0;
        let dir = tempfile::tempdir_in(&v.profile)?;
        for (i, item) in items.iter().enumerate() {
            segment(&item.name)?;
            ensure!(
                supported(&ext(&item.name))
                    && item.size <= options["single"].as_u64().unwrap_or(0).min(1024) * MIB as u64,
                "附件类型或大小不符合设置"
            );
            total += item.size;
            File::create_new(dir.path().join(i.to_string()))?;
        }
        ensure!(
            total <= options["total"].as_u64().unwrap_or(0).min(2048) * MIB as u64,
            "附件总大小超限"
        );
        Ok(Self {
            dir,
            note: note.into(),
            folder,
            items,
            options,
            root: v.root.clone(),
        })
    }
    pub fn append(&self, i: usize, encoded: &str) -> Result<()> {
        ensure!(encoded.len() <= 2 * MIB, "附件分片超限");
        let item = self.items.get(i).context("无效批次序号")?;
        let mut f = fs::OpenOptions::new()
            .append(true)
            .open(self.dir.path().join(i.to_string()))?;
        let data = B64.decode(encoded)?;
        ensure!(
            f.metadata()?.len() + data.len() as u64 <= item.size,
            "附件超出声明大小"
        );
        f.write_all(&data)?;
        Ok(())
    }
    pub fn finish(self, v: &Vault, ask: &dyn Fn(String) -> bool) -> Result<V> {
        ensure!(v.root == self.root, "笔记库已切换");
        let mut created: Vec<(String, String)> = vec![];
        let result = (|| -> Result<V> {
            v.mkdirs(&self.folder)?;
            let mut candidates: HashMap<(String, u64), Vec<String>> = HashMap::new();
            if self.options["duplicate"] != "copy" {
                for p in v.files()? {
                    let ext = ext(&p);
                    if self.items.iter().any(|i| self::ext(&i.name) == ext) {
                        candidates
                            .entry((ext, v.resolve(&p)?.metadata()?.len()))
                            .or_default()
                            .push(p);
                    }
                }
            }
            let mut results = vec![];
            for (i, item) in self.items.iter().enumerate() {
                let tmp = self.dir.path().join(i.to_string());
                ensure!(tmp.metadata()?.len() == item.size, "附件传输不完整");
                let hash = hash_file(&tmp)?;
                let suffix = ext(&item.name);
                let mut target = None;
                let set = candidates.entry((suffix.clone(), item.size)).or_default();
                if self.options["duplicate"] != "copy" {
                    for prior in set.iter() {
                        if hash_file(&v.resolve(prior)?)? == hash {
                            if self.options["duplicate"] == "reuse"
                                || ask(format!("{} 和 {} 内容相同，是否复用？", item.name, prior))
                            {
                                target = Some(prior.clone())
                            }
                            break;
                        }
                    }
                }
                if target.is_none() {
                    let mut name = child(&self.folder, &item.name)?;
                    if v.resolve(&name)?.try_exists()? {
                        if self.options["collision"] == "skip"
                            || self.options["collision"] == "ask"
                                && !ask(format!("{} 已存在，是否自动改名？", item.name))
                        {
                            continue;
                        }
                        for n in 1..=10000 {
                            name = child(
                                &self.folder,
                                &format!("{} ({n}).{suffix}", stem(&item.name)),
                            )?;
                            if !v.resolve(&name)?.try_exists()? {
                                break;
                            }
                        }
                    }
                    copy_exclusive(&tmp, &v.resolve(&name)?)?;
                    created.push((name.clone(), hash));
                    set.push(name.clone());
                    target = Some(name);
                }
                if let Some(name) = target {
                    results.push(json!({"path":relative(&self.note,&name),"label":filename(&name),"image":image_mime(&suffix).is_some()}))
                }
            }
            Ok(json!(results))
        })();
        if result.is_err() {
            for (name, hash) in created {
                if let Ok(p) = v.resolve(&name) {
                    if hash_file(&p).ok() == Some(hash) {
                        let _ = fs::remove_file(p);
                    }
                }
            }
        }
        result
    }
}
