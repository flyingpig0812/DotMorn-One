//! Release authentication is deliberately independent of the package transport.
//! Verify the original bytes before decoding any untrusted file names.
use super::*;
use base64::{engine::general_purpose::STANDARD, Engine as _};
use ring::signature;
use semver::Version;
use sha2::{Digest, Sha256};
use std::io::Read;

pub const MANIFEST: &str = "dotmorn-one.json";
pub const PRODUCT: &str = "DotMorn One";

pub fn linux(kind: &str) -> bool {
    matches!(kind, "deb" | "appimage")
}

pub fn supported(kind: &str) -> bool {
    linux(kind) || matches!(kind, "setup" | "portable" | "zip")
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
#[serde(rename_all = "camelCase")]
struct Manifest {
    schema_version: u32,
    min_supported_version: String,
    product: String,
    runtime: String,
    version: String,
    channel: String,
    date: String,
    notes: String,
    platforms: Platforms,
}

#[derive(Deserialize)]
struct Platforms {
    #[serde(rename = "windows-x64")]
    windows: Option<Platform>,
    #[serde(rename = "linux-x64")]
    linux: Option<Platform>,
}
#[derive(Deserialize)]
struct Platform {
    assets: Vec<Package>,
}

#[derive(Deserialize)]
struct Package {
    #[serde(rename = "type")]
    kind: String,
    #[serde(flatten)]
    asset: Asset,
}

// Only the local completion receipt from 0.14.0 uses a single-platform manifest.
#[derive(Deserialize)]
struct LegacyReceipt {
    product: String,
    runtime: String,
    version: String,
    platform: String,
    arch: String,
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
    Ok(format!("DotMorn-One-{v}-{suffix}"))
}
pub fn select(rows: &V, channel: &str, kind: &str) -> Result<Version> {
    ensure!(supported(kind), "请通过官方发布页选择安装包");
    rows.as_array()
        .context("发布列表错误")?
        .iter()
        .filter(|r| {
            r["draft"] == false
                && r["assets"]
                    .as_array()
                    .is_some_and(|a| a.iter().any(|item| item["name"] == MANIFEST))
        })
        .filter_map(|r| {
            let v = parse(r["tag_name"].as_str()?.strip_prefix('v')?).ok()?;
            (v >= Version::new(0, 14, 1)
                && (channel == "preview" || r["prerelease"] == false && v.pre.is_empty()))
            .then_some(v)
        })
        .max()
        .context("当前通道没有兼容的更新清单，请查看官方发布页")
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
    pub(crate) fn confirms_install(
        &self,
        key: &str,
        previous: &str,
        channel: &str,
        kind: &str,
    ) -> bool {
        if self.verify(key, previous, channel, kind).is_ok() {
            return true;
        }
        if previous != "0.14.0" || self.version != "0.14.1" {
            return false;
        }
        let Ok(bytes) = self.authenticated(key) else {
            return false;
        };
        let Ok(m) = serde_json::from_slice::<LegacyReceipt>(&bytes) else {
            return false;
        };
        let Ok(name) = filename(&self.version, kind) else {
            return false;
        };
        m.product == PRODUCT
            && m.version == self.version
            && m.runtime == "tauri"
            && m.arch == "x64"
            && m.platform == if linux(kind) { "linux" } else { "win32" }
            && m.assets
                .iter()
                .filter(|a| {
                    a.name == name && (1..=2147483648).contains(&a.size) && digest_valid(&a.sha256)
                })
                .count()
                == 1
    }

    fn authenticated(&self, key: &str) -> Result<Vec<u8>> {
        ensure!(
            self.raw.len() <= 350000 && self.signature.len() <= 128,
            "签名清单过大"
        );
        let raw = STANDARD.decode(&self.raw).context("更新清单编码错误")?;
        let sig = STANDARD
            .decode(&self.signature)
            .context("更新签名编码错误")?;
        signature::UnparsedPublicKey::new(&signature::ED25519, key_bytes(key)?)
            .verify(&raw, &sig)
            .map_err(|_| anyhow!("更新签名无效，已禁止安装"))?;
        Ok(raw)
    }

    /// Authenticate the raw document before using even its version for routing or comparison.
    pub(crate) fn inspect(
        raw: &[u8],
        sig: &[u8],
        expected: Option<&str>,
        key: &str,
        channel: &str,
        kind: &str,
    ) -> Result<Self> {
        let mut signed = Self::new(String::new(), raw, sig);
        let m = signed.manifest(key)?;
        ensure!(
            expected.is_none_or(|tag| m.version == tag),
            "产品、通道或更新协议不兼容，请前往官方发布页"
        );
        signed.version = m.version.clone();
        signed.validated(m, CURRENT, channel, kind)?;
        Ok(signed)
    }

    fn manifest(&self, key: &str) -> Result<Manifest> {
        serde_json::from_slice(&self.authenticated(key)?)
            .context("更新清单格式不兼容，请前往官方发布页手动更新")
    }

    pub fn verify(&self, key: &str, current: &str, channel: &str, kind: &str) -> Result<Release> {
        let release = self.validated(self.manifest(key)?, current, channel, kind)?;
        ensure!(
            parse(&self.version)? > parse(current)?,
            "拒绝降级或错误的更新通道"
        );
        Ok(release)
    }

    fn validated(&self, m: Manifest, current: &str, channel: &str, kind: &str) -> Result<Release> {
        let v = parse(&self.version)?;
        ensure!(
            channel == "preview" || channel == "stable" && v.pre.is_empty(),
            "拒绝降级或错误的更新通道"
        );
        ensure!(
            m.schema_version == 2
                && m.product == PRODUCT
                && m.runtime == "tauri"
                && m.version == self.version
                && m.channel
                    == if v.pre.is_empty() {
                        "stable"
                    } else {
                        "preview"
                    },
            "产品、通道或更新协议不兼容，请前往官方发布页"
        );
        ensure!(
            parse(current)? >= parse(&m.min_supported_version)?,
            "当前版本需要手动迁移，请先备份笔记库，再前往官方发布页"
        );
        ensure!(
            cfg!(target_arch = "x86_64"),
            "当前处理器架构暂不支持自动更新"
        );
        let name = filename(&self.version, kind)?;
        let platform = if linux(kind) {
            m.platforms.linux
        } else {
            m.platforms.windows
        }
        .context("该版本不支持当前平台，请查看官方发布页")?;
        let mut matches = platform
            .assets
            .into_iter()
            .filter(|p| p.kind == kind || p.asset.name == name);
        let package = matches.next().context("该版本缺少当前安装类型的更新包")?;
        let asset = package.asset;
        ensure!(
            matches.next().is_none()
                && package.kind == kind
                && asset.name == name
                && (1..=2147483648).contains(&asset.size)
                && digest_valid(&asset.sha256),
            "更新包类型、文件名或摘要无效"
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
