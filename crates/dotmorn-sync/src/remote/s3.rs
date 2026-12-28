use super::*;
pub(super) const PART: usize = 8 * 1024 * 1024;
#[derive(Deserialize)]
#[serde(rename_all = "PascalCase")]
struct Page {
    prefix: Option<String>,
    is_truncated: bool,
    next_continuation_token: Option<String>,
    #[serde(default)]
    contents: Vec<Object>,
    #[serde(default)]
    common_prefixes: Vec<Folder>,
}
#[derive(Deserialize)]
struct Object {
    #[serde(rename = "Key")]
    key: String,
    #[serde(rename = "ETag")]
    tag: Option<String>,
    #[serde(rename = "Size")]
    size: u64,
}
#[derive(Deserialize)]
struct Folder {
    #[serde(rename = "Prefix")]
    prefix: String,
}
#[derive(Deserialize)]
struct Initiated {
    #[serde(rename = "UploadId")]
    id: String,
}
#[derive(Deserialize)]
struct Completed {
    #[serde(rename = "ETag")]
    etag: String,
}

impl Remote<'_> {
    pub(super) fn enumerate(&self, folders: bool) -> Result<Index> {
        let prefix = if self.c.prefix.is_empty() {
            String::new()
        } else {
            format!("{}/", self.c.prefix)
        };
        let mut files = Index::new();
        let mut seen = HashSet::new();
        let mut token = String::new();
        loop {
            let mut params = vec![
                ("list-type", "2"),
                ("prefix", &prefix),
                ("max-keys", "1000"),
            ];
            if folders {
                params.push(("delimiter", "/"))
            }
            if !token.is_empty() {
                params.push(("continuation-token", &token))
            }
            let page: Page = xml(
                self.call("GET", "", &params, vec![], &[], &[])?,
                "ListBucketResult",
            )?;
            ensure!(page.prefix.is_none_or(|p| p == prefix), INVALID);
            if folders {
                for folder in page.common_prefixes {
                    let name = folder
                        .prefix
                        .strip_prefix(&prefix)
                        .and_then(|s| s.strip_suffix('/'))
                        .context(INVALID)?;
                    ensure!(!name.contains('/'), INVALID);
                    if policy::skip(name) {
                        continue;
                    }
                    policy::safe(name)?;
                    files.insert(name.into(), Stamp::default());
                }
            } else {
                for item in page.contents {
                    let file = item.key.strip_prefix(&prefix).context(INVALID)?;
                    // The zero-byte folder marker created by mkdir may itself
                    // be the first object in ListObjectsV2. It has no path
                    // relative to the requested prefix. Never map it to a file.
                    if file.is_empty() && !prefix.is_empty() && item.size == 0 {
                        continue;
                    }
                    if file.ends_with('/') || file.split('/').any(policy::skip) {
                        continue;
                    }
                    policy::safe(file)?;
                    ensure!(
                        files
                            .insert(
                                file.into(),
                                Stamp {
                                    size: item.size,
                                    tag: item.tag.unwrap_or_default(),
                                    ..Default::default()
                                }
                            )
                            .is_none(),
                        "S3 分页重复，已停止同步"
                    );
                }
            }
            if !page.is_truncated {
                break;
            }
            token = page.next_continuation_token.context(INVALID)?;
            ensure!(
                !token.is_empty() && token.len() < 16384 && seen.insert(token.clone()),
                INVALID
            )
        }
        Ok(files)
    }
    pub(super) fn multipart(&self, path: &str, data: &[u8], old: Option<&str>) -> Result<String> {
        let start: Initiated = xml(
            self.call("POST", path, &[("uploads", "")], vec![], &[], &[])?,
            "InitiateMultipartUploadResult",
        )?;
        ensure!(!start.id.is_empty() && start.id.len() <= 4096, INVALID);
        let upload = ("uploadId", start.id.as_str());
        let result = (|| -> Result<String> {
            let mut xml_body = String::from("<CompleteMultipartUpload>");
            for (i, part) in data.chunks(PART).enumerate() {
                let n = i + 1;
                let t = tag(&self.call(
                    "PUT",
                    path,
                    &[upload, ("partNumber", &n.to_string())],
                    vec![],
                    part,
                    &[],
                )?)?;
                let escaped = quick_xml::escape::escape(&t);
                xml_body.push_str(&format!(
                    "<Part><PartNumber>{n}</PartNumber><ETag>{escaped}</ETag></Part>"
                ));
            }
            xml_body.push_str("</CompleteMultipartUpload>");
            let mut h = condition(old)?;
            h.push(("content-type", "application/xml"));
            let done: Completed = xml(
                self.call("POST", path, &[upload], h, xml_body.as_bytes(), &[])?,
                "CompleteMultipartUploadResult",
            )?;
            Ok(strong(&done.etag)?.to_string())
        })();
        if result.is_err() {
            let _ = self.call("DELETE", path, &[upload], vec![], &[], &[]);
        }
        result
    }
}
