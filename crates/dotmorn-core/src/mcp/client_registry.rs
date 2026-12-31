//! Configuration targets have permanent backup slots. Never recycle a slot when a client moves.
use super::*;

pub const NAMES: [&str; 8] = [
    "Codex",
    "Claude Code",
    "Cursor",
    "VS Code",
    "Claude Desktop",
    "Gemini CLI",
    "Qoder CN",
    "Qoder CN IDE",
];
pub(super) fn slot(name: &str) -> Result<u8> {
    Ok(match name {
        "Codex" => 0,
        "Claude Code" => 1,
        "Cursor" => 2,
        "VS Code" => 3,
        "Claude Desktop" => 4,
        "Gemini CLI" => 5,
        "Qoder CN" => 6,
        "Qoder CN IDE" => 7,
        _ => bail!("未知客户端"),
    })
}

pub struct Locations {
    pub home: PathBuf,
    pub config: PathBuf,
    pub codex: Option<PathBuf>,
    pub search: Vec<PathBuf>,
    pub programs: Vec<PathBuf>,
    pub registered: Vec<String>,
}
impl Locations {
    pub fn isolated(profile: &Path) -> Self {
        Self {
            home: profile.join("test-home"),
            config: profile.join("test-appdata"),
            codex: None,
            search: vec![],
            programs: vec![profile.join("test-programs")],
            registered: vec![],
        }
    }

    pub fn path(&self, name: &str) -> Result<PathBuf> {
        let p = match name {
            "Codex" => self
                .codex
                .clone()
                .unwrap_or_else(|| self.home.join(".codex"))
                .join("config.toml"),
            "Claude Code" => self.home.join(".claude.json"),
            "Cursor" => self.home.join(".cursor/mcp.json"),
            "VS Code" => self.config.join("Code/User/mcp.json"),
            "Claude Desktop" => self.config.join("Claude/claude_desktop_config.json"),
            "Gemini CLI" => self.home.join(".gemini/settings.json"),
            "Qoder CN" => self.home.join(".qoder-cn/settings.json"),
            "Qoder CN IDE" => self.home.join(".qoder-cn/mcp.json"),
            _ => bail!("未知客户端"),
        };
        ensure!(local(&p), "客户端路径不受支持");
        Ok(p)
    }
}

pub(super) fn local(path: &Path) -> bool {
    path.is_absolute() && !path.to_string_lossy().starts_with("\\\\")
}
