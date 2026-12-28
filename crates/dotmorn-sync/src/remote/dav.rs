use super::*;
const PROPS:&[u8]=br#"<?xml version="1.0" encoding="utf-8"?><d:propfind xmlns:d="DAV:"><d:prop><d:resourcetype/><d:getcontentlength/><d:getetag/></d:prop></d:propfind>"#;
#[derive(Deserialize)]
struct Multi {
    response: Vec<Row>,
}
#[derive(Deserialize)]
struct Row {
    href: String,
    propstat: Vec<Props>,
}
#[derive(Deserialize)]
struct Props {
    status: String,
    prop: Prop,
}
#[derive(Deserialize)]
struct Prop {
    resourcetype: Option<Kind>,
    getcontentlength: Option<String>,
    getetag: Option<String>,
}
#[derive(Deserialize)]
struct Kind {
    collection: Option<String>,
}
fn decode(u: &Url) -> Result<String> {
    Ok(percent_decode_str(u.path())
        .decode_utf8()
        .context(INVALID)?
        .trim_end_matches('/')
        .into())
}

impl Remote<'_> {
    fn children(&mut self, dir: &str) -> Result<Vec<(String, Option<Stamp>)>> {
        let path = if dir.is_empty() {
            String::new()
        } else {
            format!("{dir}/")
        };
        let here = self.url(&path)?;
        let base = decode(&here)?;
        let r = self.call(
            "PROPFIND",
            &path,
            &[],
            vec![
                ("depth", "1"),
                ("content-type", "application/xml; charset=utf-8"),
            ],
            PROPS,
            &[],
        )?;
        ensure!(r.status() == 207, INVALID);
        let list: Multi = xml(r, "multistatus")?;
        let mut seen = HashSet::new();
        let mut here_seen = false;
        let mut result = vec![];
        for item in list.response {
            ensure!(
                !item.href.is_empty()
                    && !item.href.contains('\\')
                    && !item.href.split('/').any(|s| {
                        let s = percent_decode_str(s).decode_utf8_lossy();
                        s == "." || s == ".." || s.contains(['\\', '/'])
                    }),
                INVALID
            );
            let link = here.join(&item.href).context(INVALID)?;
            ensure!(
                link.origin() == here.origin()
                    && link.username().is_empty()
                    && link.password().is_none()
                    && link.query().is_none()
                    && link.fragment().is_none(),
                INVALID
            );
            let name = decode(&link)?;
            let mut dir_entry = None;
            let mut size = None;
            let mut tag = None;
            for entry in item.propstat {
                if entry.status.split_whitespace().nth(1) != Some("200") {
                    continue;
                }
                if let Some(kind) = entry.prop.resourcetype {
                    dir_entry = Some(kind.collection.is_some())
                }
                size = entry.prop.getcontentlength.or(size);
                tag = entry.prop.getetag.or(tag);
            }
            let folder = dir_entry.context(INVALID)?;
            if name == base {
                ensure!(folder && !here_seen, INVALID);
                here_seen = true;
                continue;
            }
            let file = name
                .strip_prefix(&base)
                .and_then(|s| s.strip_prefix('/'))
                .context(INVALID)?;
            ensure!(
                !file.contains('/') && seen.insert(file.to_string()),
                INVALID
            );
            if policy::skip(file) {
                continue;
            }
            policy::safe(file)?;
            let meta = if folder {
                None
            } else {
                Some(Stamp {
                    size: size.context(INVALID)?.parse().context(INVALID)?,
                    tag: tag.unwrap_or_default(),
                    ..Default::default()
                })
            };
            result.push((file.into(), meta))
        }
        ensure!(here_seen, INVALID);
        self.dirs.insert(dir.to_owned());
        Ok(result)
    }
    pub fn mkdir(&mut self, dir: &str) -> Result<()> {
        if dir.is_empty() {
            return Ok(());
        }
        policy::safe(dir)?;
        if self.c.provider == "s3" {
            self.call(
                "PUT",
                &format!("{dir}/"),
                &[],
                condition(None)?,
                &[],
                &[412],
            )?;
            return Ok(());
        }
        let mut partial = String::new();
        for s in dir.split('/') {
            if !partial.is_empty() {
                partial.push('/')
            }
            partial.push_str(s);
            if self.dirs.contains(&partial) {
                continue;
            }
            if self
                .call("MKCOL", &format!("{partial}/"), &[], vec![], &[], &[405])?
                .status()
                == 405
            {
                self.children(&partial)?;
            }
            self.dirs.insert(partial.clone());
        }
        Ok(())
    }
    pub fn browse(&mut self) -> Result<Vec<String>> {
        if self.c.provider == "s3" {
            return Ok(self.enumerate(true)?.keys().map(|s| self.full(s)).collect());
        }
        Ok(self
            .children(&self.c.prefix)?
            .into_iter()
            .filter(|(_, m)| m.is_none())
            .map(|(n, _)| self.full(&n))
            .collect())
    }
    pub fn list(&mut self) -> Result<Index> {
        if self.c.provider == "s3" {
            return self.enumerate(false);
        }
        let mut pending = vec![String::new()];
        let mut files = Index::new();
        while let Some(dir) = pending.pop() {
            for (name, meta) in self.children(&self.full(&dir))? {
                let file = vault::child(&dir, &name)?;
                policy::safe(&file)?;
                if let Some(item) = meta {
                    ensure!(files.insert(file, item).is_none(), INVALID)
                } else {
                    pending.push(file)
                }
            }
        }
        Ok(files)
    }
}
