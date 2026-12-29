use super::*;
use dotmorn_sync::network::Network;
use reqwest::blocking::Response;
use std::{
    io::{Read, Write},
    time::{Duration, Instant},
};
use url::Url;
const API: &str = "https://api.github.com/repos/flyingpig0812/DotMorn-One/releases?per_page=50";
const RELEASES: &str = "https://github.com/flyingpig0812/DotMorn-One/releases/download";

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
            Url::parse(&format!("{RELEASES}/{path}"))?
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
            let res = q.send().map_err(|_| anyhow!("连接更新服务器失败或超时"))?;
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
            if matches!(res.status().as_u16(), 403 | 429) {
                bail!("GitHub 请求受限，请稍后重试")
            }
            if res.status().as_u16() == 404 {
                bail!("缺少发布附件，请前往官方发布页检查版本")
            }
            ensure!(res.status().is_success(), "更新服务暂不可用，请稍后重试");
            return Ok(res);
        }
        bail!("更新地址跳转过多")
    }
    fn read(&self, net: &Network, u: Url, limit: u64, stop: &AtomicU8) -> Result<Vec<u8>> {
        let mut buf = Vec::new();
        self.get(net, u, None, stop)?
            .take(limit + 1)
            .read_to_end(&mut buf)
            .map_err(|_| anyhow!("更新响应读取失败"))?;
        ensure!(buf.len() as u64 <= limit, "更新信息过大");
        running(stop)?;
        Ok(buf)
    }
    pub fn inspect(
        &self,
        net: &Network,
        channel: &str,
        kind: &str,
        current: Option<&str>,
        stop: &AtomicU8,
    ) -> Result<Option<Signed>> {
        let rows: V = serde_json::from_slice(&self.read(net, self.list()?, 4000000, stop)?)
            .context("发布记录无效")?;
        let version = verify::select(&rows, channel, kind)?;
        let manifest = verify::MANIFEST;
        if let Some(s) = current {
            if version <= verify::parse(s)? {
                return Ok(None);
            }
        }
        let v = version.to_string();
        let raw = self.read(net, self.asset(&v, manifest)?, 262144, stop)?;
        let sig = self.read(net, self.asset(&v, &format!("{manifest}.sig"))?, 128, stop)?;
        Ok(Some(Signed::new(v, &raw, &sig)))
    }
    pub fn probe(&self, prefs: Network, channel: &str, kind: &str) -> Result<V> {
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
                let signed = self
                    .inspect(&settings, channel, kind, None, &stop)?
                    .context("未找到发布记录")?;
                let name = verify::filename(&signed.version, kind)?;
                self.get(
                    &settings,
                    self.asset(&signed.version, &name)?,
                    Some("bytes=0-0".into()),
                    &stop,
                )?;
                Ok(())
            })();
            result.push(json!({"route":match settings.mode.as_str(){"direct"=>"直连","custom"=>"自定义代理",_=>"系统设置"},"ms":start.elapsed().as_millis(),"ok":status.is_ok(),
                "detail":status.err().map(|e|e.to_string()).unwrap_or_else(||"发布、签名清单和下载地址可访问".into())}));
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
        let mut res = self.get(
            net,
            self.asset(&r.version, &asset.name)?,
            Some(format!("bytes={offset}-")),
            stop,
        )?;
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
