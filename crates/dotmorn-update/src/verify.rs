//! Release authentication is deliberately independent of the package transport.
//! Verify the original bytes before decoding any untrusted file names.
use super::*;
use base64::{engine::general_purpose::STANDARD, Engine as _};
use ring::signature;
use semver::Version;
use sha2::{Digest, Sha256};
use std::io::Read;

pub const MANIFEST: &str = "dotmorn-one-tauri.json";
pub const LINUX_MANIFEST: &str = "dotmorn-one-tauri-linux.json";
pub const PRODUCT: &str = "DotMorn One";

pub fn linux(kind: &str) -> bool {
    matches!(kind, "deb" | "appimage")
}

pub fn supported(kind: &str) -> bool {
    linux(kind) || matches!(kind, "setup" | "portable" | "zip")
}

pub fn manifest(kind: &str) -> &'static str {
    if linux(kind) {
        LINUX_MANIFEST
    } else {
        MANIFEST
    }
}
#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Asset {
    pub name: String,
    pub size: u64,
    pub sha256: String,
}
#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Release {
    pub version: String,
    pub date: String,
    pub notes: String,
    pub asset: Asset,
}
#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Signed {
    pub version: String,
    pub raw: String,
    pub signature: String,
}
#[derive(Deserialize)]
struct Manifest {
    product: String,
    runtime: String,
    version: String,
    platform: String,
    arch: String,
    date: String,
    notes: String,
    assets: Vec<Asset>,
}
fn version_re() -> &'static regex::Regex {
    static RE: std::sync::OnceLock<regex::Regex> = std::sync::OnceLock::new();
    RE.get_or_init(||regex::Regex::new(r"^(?:0|[1-9]\d{0,4})(?:\.(?:0|[1-9]\d{0,4})){2}(?:-(?:alpha|beta|rc)\.(?:0|[1-9]\d{0,4}))?$").unwrap())
}
pub fn parse(s: &str) -> Result<Version> {
    ensure!(version_re().is_match(s), "版本号不合法");
    Version::parse(s).context("版本号不合法")
}
pub fn filename(v: &str, kind: &str) -> Result<String> {
    parse(v)?;
    let suffix = match kind {
        "setup" => "win-x64-Setup.exe",
        "portable" => "win-x64.exe",
        "zip" => "win-x64.zip",
        "deb" => "linux-x64.deb",
        "appimage" => "linux-x64.AppImage",
        _ => bail!("该安装类型暂不支持自动更新"),
    };
    Ok(format!("DotMorn-One-Tauri-{v}-{suffix}"))
}
pub fn select(rows: &V, channel: &str, kind: &str) -> Result<Version> {
    let required = manifest(kind);
    rows.as_array()
        .context("发布列表错误")?
        .iter()
        .filter(|r| {
            r["draft"] == false
                && r["assets"]
                    .as_array()
                    .is_some_and(|a| a.iter().any(|item| item["name"] == required))
        })
        .filter_map(|r| {
            let v = parse(r["tag_name"].as_str()?.strip_prefix('v')?).ok()?;
            (channel == "preview" || r["prerelease"] == false && v.pre.is_empty()).then_some(v)
        })
        .max()
        .context("当前通道没有提供 Tauri 签名更新的版本")
}
pub fn key_bytes(pem: &str) -> Result<Vec<u8>> {
    let text = pem.replace("\\n", "\n");
    let pem = text
        .trim()
        .strip_prefix("-----BEGIN PUBLIC KEY-----")
        .and_then(|p| p.strip_suffix("-----END PUBLIC KEY-----"))
        .context("该构建没有可用的更新公钥")?;
    let der = STANDARD
        .decode(pem.split_whitespace().collect::<String>())
        .context("无效的更新公钥")?;
    // SubjectPublicKeyInfo Ed25519, absent parameters, 32-byte bit string.
    let key = der
        .strip_prefix(&[
            0x30, 0x2a, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x03, 0x21, 0x00,
        ])
        .context("更新公钥类型错误")?;
    ensure!(key.len() == 32, "无效的更新公钥");
    Ok(key.to_vec())
}
impl Signed {
    pub fn new(version: String, raw: &[u8], sig: &[u8]) -> Self {
        Self {
            version,
            raw: STANDARD.encode(raw),
            signature: STANDARD.encode(sig),
        }
    }
    pub fn verify(&self, key: &str, current: &str, channel: &str, kind: &str) -> Result<Release> {
        let v = parse(&self.version)?;
        ensure!(
            v > parse(current)?
                && (channel == "preview" || channel == "stable" && v.pre.is_empty()),
            "拒绝降级或错误的更新通道"
        );
        ensure!(
            self.raw.len() <= 350000 && self.signature.len() <= 128,
            "签名清单过大"
        );
        let raw = STANDARD.decode(&self.raw)?;
        let sig = STANDARD.decode(&self.signature)?;
        signature::UnparsedPublicKey::new(&signature::ED25519, key_bytes(key)?)
            .verify(&raw, &sig)
            .map_err(|_| anyhow!("更新签名无效，已禁止安装"))?;
        let m: Manifest = serde_json::from_slice(&raw).context("签名清单无效")?;
        ensure!(
            m.product == PRODUCT
                && m.runtime == "tauri"
                && m.platform == if linux(kind) { "linux" } else { "win32" }
                && m.arch == "x64"
                && m.version == self.version,
            "产品、运行时或目标平台不匹配"
        );
        let name = filename(&self.version, kind)?;
        let mut matches = m.assets.into_iter().filter(|a| a.name == name);
        let asset = matches.next().context("该版本缺少当前安装类型的更新包")?;
        ensure!(
            matches.next().is_none()
                && (1..=2147483648).contains(&asset.size)
                && digest_valid(&asset.sha256),
            "更新包信息无效"
        );
        Ok(Release {
            version: m.version,
            notes: m.notes.chars().take(48000).collect(),
            date: m.date.chars().take(32).collect(),
            asset,
        })
    }
}
pub fn digest_valid(s: &str) -> bool {
    s.len() == 64
        && s.bytes()
            .all(|c| c.is_ascii_hexdigit() && !c.is_ascii_uppercase())
}
pub fn hash(path: &Path) -> Result<String> {
    regular(path)?;
    let mut f = fs::File::open(path)?;
    let mut h = Sha256::new();
    let mut buf = vec![0u8; 256 * 1024];
    loop {
        let n = f.read(&mut buf)?;
        if n == 0 {
            break;
        }
        h.update(&buf[..n]);
    }
    Ok(h.finalize().iter().map(|b| format!("{b:02x}")).collect())
}
pub fn check(path: &Path, a: &Asset) -> Result<()> {
    ensure!(
        fs::symlink_metadata(path)?.len() == a.size && hash(path)? == a.sha256,
        "更新包校验失败，请重新下载"
    );
    Ok(())
}
