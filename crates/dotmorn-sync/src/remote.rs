//! Narrow remote object interface. Every read, overwrite and delete has a
//! precondition. Advertised checksums are not trusted as content hashes.
use super::*;
use percent_encoding::{percent_decode_str, utf8_percent_encode, AsciiSet, NON_ALPHANUMERIC};
use reqwest::{
    blocking::{Client, Response},
    Method,
};
use serde::de::DeserializeOwned;
use std::{io::Read, time::Duration};
use url::Url;
const UNRESERVED: &AsciiSet = &NON_ALPHANUMERIC
    .remove(b'-')
    .remove(b'.')
    .remove(b'_')
    .remove(b'~');
fn encode(s: &str) -> String {
    utf8_percent_encode(s, UNRESERVED).to_string()
}
fn path_url(s: &str) -> String {
    s.split('/').map(encode).collect::<Vec<_>>().join("/")
}
pub const STALE: &str = "文件已在预览后变化，请重新预览。";
const NET: &str = "连接中断或超时，请检查服务地址、证书及网络。";
const INVALID: &str = "远端目录响应不完整或路径不安全，已停止同步。";
const WEAK: &str = "服务没有提供强 ETag，已停用不安全的覆盖和删除。";
pub fn strong(s: &str) -> Result<&str> {
    ensure!(
        s.len() > 2
            && s.len() <= 2048
            && s.starts_with('"')
            && s.ends_with('"')
            && s[1..s.len() - 1]
                .bytes()
                .all(|c| c >= 33 && c != 34 && c != 127),
        WEAK
    );
    Ok(s)
}
fn header<'a>(r: &'a Response, key: &str) -> Result<&'a str> {
    r.headers()
        .get(key)
        .and_then(|s| s.to_str().ok())
        .context(INVALID)
}
fn tag(r: &Response) -> Result<String> {
    Ok(strong(header(r, "etag").context(WEAK)?)?.to_string())
}
fn xml<T: DeserializeOwned>(r: Response, root: &str) -> Result<T> {
    let max = 32 * 1024 * 1024;
    let mut body = String::new();
    r.take(max + 1).read_to_string(&mut body).context(INVALID)?;
    ensure!(
        body.len() <= max as usize && !body.contains("<!DOCTYPE") && !body.contains("<!ENTITY"),
        INVALID
    );
    let mut reader = quick_xml::Reader::from_str(&body);
    let mut depth = 0;
    let mut seen = false;
    use quick_xml::events::Event;
    loop {
        match reader.read_event().context(INVALID)? {
            Event::Start(s) => {
                if depth == 0 {
                    ensure!(!seen && s.local_name().as_ref() == root.as_bytes(), INVALID);
                    seen = true;
                }
                depth += 1;
                ensure!(depth <= 64, INVALID);
            }
            Event::End(_) => {
                depth -= 1;
                ensure!(depth >= 0, INVALID)
            }
            Event::Eof => break,
            Event::DocType(_) => bail!(INVALID),
            Event::Empty(_) if depth == 0 => bail!(INVALID),
            Event::Text(t) if depth == 0 => ensure!(t.iter().all(u8::is_ascii_whitespace), INVALID),
            _ => {}
        }
    }
    ensure!(seen && depth == 0, INVALID);
    quick_xml::de::from_str(&body).context(INVALID)
}
pub struct Remote<'a> {
    controller: &'a Service,
    c: &'a Config,
    k: &'a Keys,
    http: Client,
    endpoint: Url,
    dirs: HashSet<String>,
}
type Headers<'a> = Vec<(&'static str, &'a str)>;
fn condition(tag: Option<&str>) -> Result<Headers<'_>> {
    Ok(match tag {
        Some(t) => vec![("if-match", strong(t)?)],
        None => vec![("if-none-match", "*")],
    })
}

impl<'a> Remote<'a> {
    pub fn new(controller: &'a Service, c: &'a Config, k: &'a Keys) -> Result<Self> {
        ensure!(
            c.remote() && !k.password.is_empty() && (c.provider != "s3" || !k.access.is_empty()),
            "请先填写远端凭据"
        );
        let mut endpoint = Url::parse(&c.endpoint).context(INVALID)?;
        if c.provider == "s3" {
            if c.path_style {
                endpoint
                    .path_segments_mut()
                    .map_err(|_| anyhow!(INVALID))?
                    .pop_if_empty()
                    .push(&c.bucket);
            } else {
                ensure!(endpoint.domain().is_some(), "IP 地址请启用路径样式");
                let host = format!("{}.{}", c.bucket, endpoint.host_str().context(INVALID)?);
                endpoint.set_host(Some(&host)).context(INVALID)?;
            }
        }
        let http = network::Network::load(&controller.v.profile)?
            .client(&endpoint, Duration::from_secs(120))?;
        Ok(Self {
            controller,
            c,
            k,
            http,
            endpoint,
            dirs: HashSet::new(),
        })
    }
    fn full(&self, name: &str) -> String {
        [self.c.prefix.as_str(), name]
            .into_iter()
            .filter(|x| !x.is_empty())
            .collect::<Vec<_>>()
            .join("/")
    }
    fn url(&self, path: &str) -> Result<Url> {
        Url::parse(&format!(
            "{}/{}",
            self.endpoint.as_str().trim_end_matches('/'),
            path_url(path)
        ))
        .context(INVALID)
    }
    fn call(
        &self,
        method: &str,
        path: &str,
        query: &[(&str, &str)],
        headers: Headers<'_>,
        body: &[u8],
        allowed: &[u16],
    ) -> Result<Response> {
        let abort = method == "DELETE" && query.iter().any(|(key, _)| *key == "uploadId");
        let probe =
            path.ends_with(".tmp") && vault::filename(path).starts_with("DotMorn-One-check-");
        if !abort && !(probe && method == "DELETE") {
            self.controller.check(None)?;
        }
        let mut url = self.url(path)?;
        if !query.is_empty() {
            let q = query
                .iter()
                .map(|(name, value)| format!("{}={}", encode(name), encode(value)))
                .collect::<Vec<_>>();
            url.set_query(Some(&q.join("&")));
        }
        let mut b = self
            .http
            .request(Method::from_bytes(method.as_bytes())?, url.clone());
        for (key, value) in &headers {
            b = b.header(*key, *value)
        }
        if self.c.provider == "s3" {
            use aws_credential_types::Credentials;
            use aws_sigv4::{
                http_request::{
                    sign, PayloadChecksumKind, PercentEncodingMode, SignableBody, SignableRequest,
                    SigningSettings, UriPathNormalizationMode,
                },
                sign::v4,
            };
            let identity =
                Credentials::new(&self.k.access, &self.k.password, None, None, "DotMorn").into();
            let mut settings = SigningSettings::default();
            settings.percent_encoding_mode = PercentEncodingMode::Single;
            settings.uri_path_normalization_mode = UriPathNormalizationMode::Disabled;
            settings.payload_checksum_kind = PayloadChecksumKind::XAmzSha256;
            let params = v4::SigningParams::builder()
                .identity(&identity)
                .region(&self.c.region)
                .name("s3")
                .time(std::time::SystemTime::now())
                .settings(settings)
                .build()
                .context("签名参数无效")?
                .into();
            let req = SignableRequest::new(
                method,
                url.as_str(),
                headers.into_iter(),
                SignableBody::Bytes(body),
            )
            .context("S3 请求格式无效")?;
            let (auth, _) = sign(req, &params).context("S3 签名失败")?.into_parts();
            for (key, value) in auth.headers() {
                b = b.header(key, value)
            }
        } else {
            b = b.basic_auth(&self.c.username, Some(&self.k.password))
        }
        if !body.is_empty() || matches!(method, "POST" | "PUT" | "MKCOL") {
            b = b.body(body.to_vec());
        }
        if abort {
            b = b.timeout(Duration::from_secs(10))
        }
        let r = b.send().map_err(|_| anyhow!(NET))?;
        let status = r.status().as_u16();
        if !r.status().is_success() && !allowed.contains(&status) {
            bail!(match status {
                401 | 403 => "没有访问权限，请检查凭据和远端授权。",
                404 => "找不到远端目录或存储桶，请核对目标。",
                409 | 412 => STALE,
                423 => "文件已被锁定，请稍后重试。",
                413 | 507 => "远端空间不足或文件过大。",
                408 | 429 | 500..=599 => NET,
                300..=399 => "服务返回重定向，请直接填写最终服务地址。",
                _ => "服务未接受请求，请核对同步配置。",
            })
        }
        Ok(r)
    }
    pub fn stat(&self, f: &str) -> Result<Option<Stamp>> {
        let r = self.call("HEAD", &self.full(f), &[], vec![], &[], &[404])?;
        if r.status() == 404 {
            return Ok(None);
        }
        Ok(Some(Stamp {
            tag: tag(&r)?,
            size: header(&r, "content-length")?.parse().context(INVALID)?,
            ..Default::default()
        }))
    }
    pub fn fresh(&self, f: &str, expected: Option<&Stamp>) -> Result<()> {
        let actual = self.stat(f)?;
        ensure!(
            actual.as_ref().map(|s| (&s.tag, s.size)) == expected.map(|s| (&s.tag, s.size)),
            STALE
        );
        Ok(())
    }
    pub fn read(&self, f: &str, meta: &Stamp) -> Result<Vec<u8>> {
        ensure!(meta.size <= policy::limit(f) as u64, "文件超出大小限制");
        let mut r = self.call(
            "GET",
            &self.full(f),
            &[],
            vec![
                ("if-match", strong(&meta.tag)?),
                ("accept-encoding", "identity"),
            ],
            &[],
            &[],
        )?;
        ensure!(r.status() == 200 && tag(&r)? == meta.tag, STALE);
        let mut block = [0u8; 65536];
        let mut body = Vec::new();
        loop {
            self.controller.check(None)?;
            let n = r.read(&mut block).map_err(|_| anyhow!(NET))?;
            if n == 0 {
                break;
            }
            ensure!(body.len() + n <= meta.size as usize, STALE);
            body.extend_from_slice(&block[..n]);
        }
        ensure!(
            body.len() == meta.size as usize
                && (meta.hash.is_empty() || revision(&body) == meta.hash),
            STALE
        );
        Ok(body)
    }
    pub fn remove(&self, f: &str, t: &str) -> Result<()> {
        self.call("DELETE", &self.full(f), &[], condition(Some(t))?, &[], &[])?;
        Ok(())
    }
    pub fn write(&mut self, f: &str, data: &[u8], expected: Option<&str>) -> Result<String> {
        let path = self.full(f);
        if self.c.provider == "webdav" {
            self.mkdir(vault::parent(&path))?
        }
        if self.c.provider == "s3" && data.len() > PART {
            return self.multipart(&path, data, expected);
        }
        let mut h = condition(expected)?;
        h.push(("content-type", "application/octet-stream"));
        let response = self.call("PUT", &path, &[], h, data, &[])?;
        if self.c.provider != "webdav" {
            return tag(&response);
        }
        if let Ok(t) = tag(&response) {
            return Ok(t);
        }
        // Some DAV implementations omit ETag on PUT and temporarily expose
        // only a weak validator on HEAD. Never strip W/ to authorize a write.
        drop(response);
        self.confirm_dav_write(f, data)
    }
    fn confirm_dav_write(&self, file: &str, expected: &[u8]) -> Result<String> {
        let path = self.full(file);
        for delay_ms in [0, 100, 200, 300, 500, 700] {
            for _ in 0..delay_ms / 50 {
                self.controller.check(None)?;
                std::thread::sleep(Duration::from_millis(50));
            }
            let head = self.call("HEAD", &path, &[], vec![], &[], &[404])?;
            ensure!(head.status() == 200, STALE);
            let size = header(&head, "content-length")?
                .parse::<u64>()
                .context(INVALID)?;
            ensure!(size == expected.len() as u64, STALE);
            if header(&head, "etag").context(WEAK)?.starts_with("W/") {
                continue;
            }
            let meta = Stamp {
                tag: tag(&head)?,
                size,
                ..Default::default()
            };
            // A new HEAD alone could identify somebody else's same-length
            // write. Pin the GET and verify every byte before accepting it.
            ensure!(self.read(file, &meta)? == expected, STALE);
            return Ok(meta.tag);
        }
        bail!(WEAK)
    }
    /// Test conditional writes and deletes separately on a unique throwaway
    /// object. PUT support does not imply DELETE support on S3-compatible hosts.
    pub fn probe(&mut self) -> Result<bool> {
        let name = format!("DotMorn-One-check-{}.tmp", vault::id());
        let path = self.full(&name);
        let data = b"DotMorn One";
        let mut current = Stamp {
            tag: self.write(&name, data, None)?,
            size: data.len() as u64,
            ..Default::default()
        };
        let result = (|| -> Result<bool> {
            self.fresh(&name, Some(&current))?;
            ensure!(self.read(&name, &current)? == data, STALE);
            let mismatch = format!("\"{}\"", vault::id());
            for cond in [None, Some(mismatch.as_str())] {
                let reply = self.call("PUT", &path, &[], condition(cond)?, data, &[412])?;
                ensure!(
                    reply.status() == 412,
                    "服务忽略条件写入请求，无法安全同步。"
                );
            }
            current.tag = self.write(&name, data, Some(&current.tag))?;
            self.fresh(&name, Some(&current))?;
            let reply = self.call(
                "DELETE",
                &path,
                &[],
                condition(Some(&mismatch))?,
                &[],
                &[412],
            )?;
            if reply.status() == 412 {
                self.fresh(&name, Some(&current))?;
                Ok(true)
            } else {
                // This server may delete a newer version even with If-Match.
                // No subsequent real object may be deleted in this batch.
                ensure!(self.stat(&name)?.is_none(), STALE);
                Ok(false)
            }
        })();
        if result.as_ref().is_ok_and(|supported| *supported) {
            self.remove(&name, &current.tag)?;
            self.fresh(&name, None)?;
        } else if result.is_err() && self.fresh(&name, Some(&current)).is_ok() {
            // Preserve the original error even if test-object cleanup fails.
            let _ = self.remove(&name, &current.tag);
        }
        result
    }
}

mod dav;
mod s3;
use s3::PART;
