use super::*;
#[derive(Clone, Serialize, Deserialize, Debug, PartialEq)]
#[serde(default, deny_unknown_fields)]
pub struct Preferences {
    pub persistent: bool,
    pub automatic: bool,
    pub mode: String,
    pub dependencies: bool,
    pub build: bool,
    pub custom: Vec<String>,
}
impl Default for Preferences {
    fn default() -> Self {
        Self {
            persistent: true,
            automatic: true,
            mode: "均衡".into(),
            dependencies: true,
            build: false,
            custom: vec![],
        }
    }
}
impl Preferences {
    pub fn validate(&self) -> Result<()> {
        ensure!(
            matches!(self.mode.as_str(), "均衡" | "高性能" | "节能"),
            "无效索引模式"
        );
        ensure!(self.custom.len() <= 100, "排除条目过多");
        for item in &self.custom {
            ensure!(
                item.encode_utf16().count() <= 256
                    && !item.trim().is_empty()
                    && !item.chars().any(|c| c < ' ' || c == ':' || c == '\\')
                    && !item.split('/').any(|part| matches!(part, "" | "." | "..")
                        || (part.contains("**") && part != "**")),
                "请使用相对目录排除规则"
            );
        }
        Ok(())
    }
    pub fn load(v: &Vault) -> Result<Self> {
        let path = v.area("index-prefs")?.join("settings.json");
        if !path.try_exists()? {
            return Ok(Self::default());
        }
        let p: Self = serde_json::from_value(vault::strict_json(&path)?)?;
        p.validate()?;
        Ok(p)
    }
    pub fn save(&self, v: &Vault) -> Result<()> {
        self.validate()?;
        vault::atomic_json(&v.area("index-prefs")?.join("settings.json"), &json!(self))
    }
    pub fn ignored(&self, folder: &str) -> bool {
        if folder.is_empty() {
            return false;
        }
        let name = folder.to_lowercase();
        if name.split('/').any(|part| {
            part.starts_with('.')
                || (self.dependencies && matches!(part, "node_modules" | "__pycache__"))
                || (self.build
                    && matches!(
                        part,
                        "bin"
                            | "obj"
                            | "dist"
                            | "build"
                            | "release"
                            | "target"
                            | "vendor"
                            | "packages"
                            | "coverage"
                            | "logs"
                            | "temp"
                    ))
        }) {
            return true;
        }
        if self.custom.is_empty() {
            return false;
        }
        let parts: Vec<_> = name.split('/').collect();
        self.custom.iter().any(|s| {
            let s = s.trim().to_lowercase();
            let keys: Vec<_> = s.split('/').collect();
            if keys.len() == 1 {
                return parts.iter().any(|p| glob(keys[0], p));
            }
            let (mut i, mut j, mut last) = (0, 0, None);
            while j < parts.len() {
                if i == keys.len() {
                    return true;
                }
                if keys[i] == "**" {
                    last = Some((i, j));
                    i += 1
                } else if glob(keys[i], parts[j]) {
                    i += 1;
                    j += 1
                } else if let Some((k, n)) = last {
                    last = Some((k, n + 1));
                    i = k + 1;
                    j = n + 1
                } else {
                    return false;
                }
            }
            keys[i..].iter().all(|k| *k == "**")
        })
    }
}
fn glob(pattern: &str, part: &str) -> bool {
    let (p, s) = (pattern.as_bytes(), part.as_bytes());
    let (mut i, mut j, mut last) = (0, 0, None);
    while j < s.len() {
        if p.get(i) == Some(&b'*') {
            last = Some((i, j));
            i += 1
        } else if p.get(i) == s.get(j) {
            i += 1;
            j += 1
        } else if let Some((k, n)) = last {
            last = Some((k, n + 1));
            i = k + 1;
            j = n + 1
        } else {
            return false;
        }
    }
    p[i..].iter().all(|v| *v == b'*')
}
