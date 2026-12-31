use super::transport::{self, allow_fallback, Problem};
use super::*;
use dotmorn_sync::network::Network;
use reqwest::blocking::Response;
use std::{
    io::{Read, Write},
    time::{Duration, Instant},
};
use url::Url;
const API: &str = "https://api.github.com/repos/flyingpig0812/DotMorn-One/releases?per_page=50";
const REPO: &str = "https://github.com/flyingpig0812/DotMorn-One/releases";

#[derive(Clone, Default)]
pub struct Source {
    #[cfg(any(test, debug_assertions))]
    pub(crate) fixture: Option<Url>,
}
impl Source {
    fn base(&self) -> Option<&Url> {
        #[cfg(any(test, debug_assertions))]
        {
            self.fixture.as_ref()
        }
        #[cfg(not(any(test, debug_assertions)))]
        {
            None
        }
    }
    fn list(&self) -> Result<Url> {
        match self.base() {
            Some(u) => Ok(u.join("releases")?),
            None => Ok(Url::parse(API)?),
        }
    }
    fn asset(&self, v: &str, file: &str) -> Result<Url> {
        verify::parse(v)?;
        let path = format!("v{v}/{file}");
        Ok(if let Some(u) = self.base() {
            u.join(&path)?
        } else {
            Url::parse(&format!("{REPO}/download/{path}"))?
        })
    }
    fn permitted(&self, t: &Url) -> bool {
        if !t.username().is_empty() || t.password().is_some() || t.fragment().is_some() {
            return false;
        }
        if let Some(root) = self.base() {
            return root.origin() == t.origin() && t.host_str() == Some("127.0.0.1");
        }
        t.scheme() == "https"
            && t.port().is_none()
            && matches!(
                t.host_str(),
                Some(
                    "api.github.com"
                        | "github.com"
                        | "release-assets.githubusercontent.com"
                        | "objects.githubusercontent.com"
                )
            )
    }
    fn get(
        &self,
        net: &Network,
        mut url: Url,
        range: Option<String>,
        stop: &AtomicU8,
    ) -> Result<Response> {
        let client = net.client(
            &url,
            Duration::from_secs(if range.is_some() { 1800 } else { 25 }),
        )?;
        for _ in 0..5 {
            ensure!(self.permitted(&url), "拒绝非官方更新地址");
            running(stop)?;
            let mut q = client
                .get(url.clone())
                .header("Accept-Encoding", "identity");
            if let Some(r) = &range {
                q = q.header("Range", r)
            }
            let res = q.send().map_err(|_| Problem::Connect)?;
            if res.status().is_redirection() {
                url = url
                    .join(
                        res.headers()
                            .get("location")
                            .and_then(|h| h.to_str().ok())
                            .context("无效的更新跳转")?,
                    )
                    .context("无效的更新地址")?;
                continue;
            }
            return transport::response(res);
        }
        bail!("更新地址跳转过多")
    }
    fn read(&self, net: &Network, u: Url, limit: u64, stop: &AtomicU8) -> Result<Vec<u8>> {
        transport::routed(net, |route| {
            let mut buf = Vec::new();
            self.get(route, u.clone(), None, stop)?
                .take(limit + 1)
                .read_to_end(&mut buf)
                .map_err(|_| Problem::Read)?;
            ensure!(buf.len() as u64 <= limit, "更新信息过大");
            running(stop)?;
            Ok(buf)
        })
    }
    fn latest(&self, file: &str) -> Result<Url> {
        let path = format!("latest/download/{file}");
        if let Some(u) = self.base() {
            return Ok(u.join(&path)?);
        }
        Ok(Url::parse(&format!("{REPO}/{path}"))?)
    }

    fn signed(
        &self,
        net: &Network,
        version: Option<&str>,
        channel: &str,
        kind: &str,
        key: &str,
        stop: &AtomicU8,
    ) -> Result<Signed> {
        let url = |name: &str| match version {
            Some(tag) => self.asset(tag, name),
            None => self.latest(name),
        };
        let raw = self.read(net, url(verify::MANIFEST)?, 262144, stop)?;
        let sig = self.read(net, url(&format!("{}.sig", verify::MANIFEST))?, 128, stop)?;
        Signed::inspect(&raw, &sig, version, key, channel, kind)
    }

    pub fn inspect(
        &self,
        net: &Network,
        channel: &str,
        kind: &str,
        key: &str,
        stop: &AtomicU8,
    ) -> Result<Signed> {
        if channel == "stable" {
            match self.signed(net, None, channel, kind, key, stop) {
                Ok(doc) => return Ok(doc),
                Err(e) if allow_fallback(&e) => running(stop)?,
                Err(e) => return Err(e),
            }
        }
        let rows: V = serde_json::from_slice(&self.read(net, self.list()?, 4000000, stop)?)
            .context("发布记录无效")?;
        let version = verify::select(&rows, channel, kind)?.to_string();
        self.signed(net, Some(&version), channel, kind, key, stop)
    }
    pub fn probe(&self, prefs: Network, channel: &str, kind: &str, key: &str) -> Result<V> {
        let mut settings = prefs.checked()?;
        let modes = if settings.mode == "auto" {
            vec!["direct", "system"]
        } else {
            vec![settings.mode.as_str()]
        }
        .into_iter()
        .map(String::from)
        .collect::<Vec<_>>();
        let mut result = vec![];
        for mode in modes {
            let start = Instant::now();
            settings.mode = mode;
            let stop = AtomicU8::new(0);
            let status = (|| -> Result<()> {
                let kind = if verify::supported(kind) {
                    kind
                } else if cfg!(target_os = "linux") {
                    "appimage"
                } else {
                    "setup"
                };
                let signed = self.inspect(&settings, channel, kind, key, &stop)?;
                let name = verify::filename(&signed.version, kind)?;
                self.get(
                    &settings,
                    self.asset(&signed.version, &name)?,
                    Some("bytes=0-0".into()),
                    &stop,
                )?;
                Ok(())
            })();
            let limited = match status
                .as_ref()
                .err()
                .and_then(|e| e.downcast_ref::<Problem>())
            {
                Some(Problem::Limited(at)) => Some(*at),
                _ => None,
            };
            result.push(json!({"limitedUntil":limited,"route":match settings.mode.as_str(){"direct"=>"直连","custom"=>"自定义代理",_=>"系统设置"},"ms":start.elapsed().as_millis(),"ok":status.is_ok(),
                "detail":status.err().map(|e|e.to_string()).unwrap_or_else(||"发布、签名清单和下载地址可访问".into())}));
            if limited.is_some() {
                break;
            }
        }
        Ok(V::Array(result))
    }
    pub fn download(
        &self,
        net: &Network,
        r: &Release,
        file: &Path,
        stop: &AtomicU8,
        progress: impl Fn(u64, u64),
    ) -> Result<()> {
        let asset = &r.asset;
        let mut offset = if file.try_exists()? {
            regular(file)?;
            file.metadata()?.len()
        } else {
            0
        };
        ensure!(offset <= asset.size, "下载缓存异常，请取消后重试");
        if offset == asset.size {
            return Ok(());
        }
        let mut res = transport::routed(net, |route| {
            self.get(
                route,
                self.asset(&r.version, &asset.name)?,
                Some(format!("bytes={offset}-")),
                stop,
            )
        })?;
        if res.status().as_u16() == 206 {
            let expected = format!("bytes {offset}-{}/{}", asset.size - 1, asset.size);
            ensure!(
                res.headers()
                    .get("content-range")
                    .and_then(|v| v.to_str().ok())
                    == Some(&expected),
                "不匹配的续传区间"
            );
        } else {
            ensure!(res.status().as_u16() == 200, "无效的下载响应");
            offset = 0;
        }
        if let Some(len) = res.content_length() {
            ensure!(len == asset.size - offset, "更新包大小不符")
        }
        running(stop)?;
        let mut out = if file.try_exists()? {
            regular(file)?;
            fs::OpenOptions::new()
                .write(true)
                .truncate(offset == 0)
                .append(offset != 0)
                .open(file)?
        } else {
            ensure!(offset == 0, "下载缓存已变化");
            fs::File::create_new(file)?
        };
        ensure!(out.metadata()?.len() == offset, "下载缓存已变化");
        let mut bytes = offset;
        let clock = Instant::now();
        let mut last = clock;
        let mut buf = vec![0u8; 128 * 1024];
        loop {
            running(stop)?;
            let n = res
                .read(&mut buf)
                .map_err(|_| anyhow!("下载中断，可继续重试"))?;
            if n == 0 {
                break;
            }
            bytes += n as u64;
            ensure!(bytes <= asset.size, "下载超过签名清单中的大小");
            out.write_all(&buf[..n])?;
            if last.elapsed().as_millis() >= 150 || bytes == asset.size {
                progress(
                    bytes,
                    (bytes - offset) * 1000 / (clock.elapsed().as_millis() as u64).max(1),
                );
                last = Instant::now();
            }
        }
        out.sync_all()?;
        ensure!(bytes == asset.size, "下载不完整，可继续重试");
        Ok(())
    }
}
pub fn check_release(net: &Network, url: &str) -> Result<V> {
    let u = Url::parse(url).context("请输入 HTTPS 清单地址")?;
    ensure!(
        url.len() <= 1024
            && u.scheme() == "https"
            && u.username().is_empty()
            && u.password().is_none()
            && u.query().is_none()
            && u.fragment().is_none()
            && u.host_str()
                .is_some_and(|h| !dotmorn_sync::network::local(h)),
        "请使用不含账号、参数和片段的公开 HTTPS 地址"
    );
    let res = net
        .client(&u, Duration::from_secs(6))?
        .get(u)
        .header("Accept", "application/json")
        .send()
        .map_err(|_| anyhow!("清单不可用或连接超时"))?;
    ensure!(res.status().is_success(), "清单不可用");
    let mut b = vec![];
    res.take(16385)
        .read_to_end(&mut b)
        .map_err(|_| anyhow!("清单加载失败"))?;
    ensure!(b.len() <= 16384, "清单过大");
    let m: V = serde_json::from_slice(&b).context("返回内容不是有效清单")?;
    let v = verify::parse(m["version"].as_str().context("版本号缺失")?)?;
    ensure!(
        m["product"] == verify::PRODUCT
            && m["arch"] == "x64"
            && v.pre.is_empty()
            && (m.get("sha256").is_none()
                || m["sha256"]
                    .as_str()
                    .is_some_and(|s| verify::digest_valid(&s.to_lowercase()))),
        "产品、平台或校验值不匹配"
    );
    Ok(json!({"version":v.to_string(),"newer":v>verify::parse(CURRENT)?,"sha256":m["sha256"]}))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn latest_is_pinned_to_the_official_host_and_fixture_to_loopback() {
        let mut s = Source::default();
        assert_eq!(s.latest(verify::MANIFEST).unwrap().as_str(),
            "https://github.com/flyingpig0812/DotMorn-One/releases/latest/download/dotmorn-one.json");
        for bad in [
            "https://github.com.other.example/path",
            "https://github.com:8080/path",
            "http://github.com/path",
            "https://someone@github.com/file",
            "https://example.org",
        ] {
            assert!(!s.permitted(&Url::parse(bad).unwrap()));
        }
        s.fixture = Some(Url::parse("http://127.0.0.1:123/").unwrap());
        assert!(s.permitted(&s.latest(verify::MANIFEST).unwrap()));
        assert!(!s.permitted(&Url::parse("http://127.0.0.1:124/file").unwrap()));
    }
    #[test]
    fn authenticate_before_handling_an_old_or_current_release() {
        use base64::{engine::general_purpose::STANDARD, Engine};
        use ring::{
            rand::SystemRandom,
            signature::{Ed25519KeyPair, KeyPair},
        };
        let key = Ed25519KeyPair::generate_pkcs8(&SystemRandom::new()).unwrap();
        let signer = Ed25519KeyPair::from_pkcs8(key.as_ref()).unwrap();
        let mut der = vec![
            0x30, 0x2a, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x03, 0x21, 0x00,
        ];
        der.extend_from_slice(signer.public_key().as_ref());
        let key = format!(
            "-----BEGIN PUBLIC KEY-----\n{}\n-----END PUBLIC KEY-----",
            STANDARD.encode(der)
        );
        for (platform, kind) in [
            ("windows-x64", "setup"),
            ("linux-x64", "deb"),
            ("linux-x64", "appimage"),
        ] {
            let raw=serde_json::to_vec(&json!({"product":"DotMorn One","runtime":"tauri","version":CURRENT,
                "channel":"stable","date":"local","notes":"","schemaVersion":2,"minSupportedVersion":"0.14.0",
                "platforms":{(platform):{"assets":[{"type":kind,"name":verify::filename(CURRENT,kind).unwrap(),"size":12,"sha256":"f".repeat(64)}]}}})).unwrap();
            let sig = signer.sign(&raw);
            let signed = Signed::inspect(&raw, sig.as_ref(), None, &key, "stable", kind).unwrap();
            assert_eq!(signed.version, CURRENT);
            assert!(signed.verify(&key, CURRENT, "stable", kind).is_err());
            assert!(
                Signed::inspect(&raw, sig.as_ref(), Some("2.0.0"), &key, "stable", kind).is_err()
            );
            assert!(Signed::inspect(&raw, &[0; 64], None, &key, "stable", kind).is_err());
        }
    }
}
