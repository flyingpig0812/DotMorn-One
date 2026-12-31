//! Probe fixed local markers only. No processes are launched or directory trees walked.
use super::client_registry::{local, Locations};
use super::*;
struct Tool {
    name: &'static str,
    commands: &'static [&'static str],
    profiles: &'static [&'static str],
}
macro_rules! tool {
    ($name:literal, [$($cmd:literal),*], [$($profile:literal),*]) => {
        Tool { name: $name, commands: &[$($cmd),*], profiles: &[$($profile),*] }
    }
}
const MANAGED: &[Tool] = &[
    tool!("Codex", ["codex", "Codex"], []),
    tool!("Claude Code", ["claude"], [".claude"]),
    tool!("Cursor", ["cursor", "Cursor"], []),
    tool!("VS Code", ["code", "Code", "Microsoft VS Code"], []),
    tool!("Claude Desktop", ["Claude"], []),
    tool!("Gemini CLI", ["gemini"], []),
    tool!(
        "Qoder CN",
        ["Qoder CN Launcher", "qoder-cn"],
        [".qoder-cn/settings.json"]
    ),
    tool!(
        "Qoder CN IDE",
        ["Qoder CN IDE", "qoder-cn-ide"],
        [".qoder-cn/mcp.json"]
    ),
];
// Profiles only prove that local data exists. They do not imply installation or MCP support.
const OBSERVED: &[Tool] = &[
    tool!("Qoder", ["Qoder Launcher"], [".qoder/settings.json"]),
    tool!("Qoder IDE", ["Qoder IDE", "qoder-ide"], [".qoder/mcp.json"]),
    tool!("TRAE CN", ["Trae CN", "trae-cn"], [".trae-cn"]),
    tool!("TRAE", ["Trae", "trae"], [".trae"]),
    tool!(
        "CodeBuddy CN",
        ["CodeBuddy CN", "codebuddy-cn"],
        [".codebuddycn"]
    ),
    tool!("CodeBuddy", ["CodeBuddy", "codebuddy"], [".codebuddy"]),
    tool!("Lingma", ["Lingma", "lingma"], [".lingma"]),
    tool!("Qwen Code", ["qwen"], [".qwen/settings.json"]),
    tool!(
        "Kimi Code",
        ["kimi", "Kimi Code"],
        [".kimi-code", ".kimi/mcp.json"]
    ),
    tool!("Cherry Studio", ["Cherry Studio", "cherry-studio"], []),
    tool!("DeepChat", ["DeepChat", "deepchat"], []),
    tool!("Doubao", ["Doubao", "豆包"], []),
    tool!("Yuanbao", ["Yuanbao", "腾讯元宝"], []),
    tool!("Windsurf", ["Windsurf", "windsurf"], [".codeium/windsurf"]),
    tool!(
        "Antigravity",
        ["Antigravity", "antigravity"],
        [".gemini/antigravity"]
    ),
    tool!("OpenCode", ["opencode", "OpenCode"], [".config/opencode"]),
    tool!("GitHub Copilot CLI", ["copilot"], [".copilot/config.json"]),
    tool!("Cline", ["cline"], []),
    tool!("Zed", ["zed", "Zed"], []),
    tool!("ChatGPT", ["ChatGPT"], []),
    tool!(
        "LM Studio",
        ["LM Studio", "lm-studio", "lms"],
        [".lmstudio"]
    ),
    tool!("Ollama", ["ollama", "Ollama"], [".ollama"]),
    tool!("Chatbox", ["Chatbox", "chatbox"], []),
];

fn registered(display: &str, name: &str) -> bool {
    let lower = display.trim().to_ascii_lowercase();
    let name = name.to_ascii_lowercase();
    lower == name
        || lower
            .strip_prefix(&name)
            .and_then(|s| s.strip_prefix(' '))
            .and_then(|s| s.chars().next())
            .is_some_and(|c| c.is_ascii_digit())
}

impl Locations {
    fn application(&self, tool: &Tool) -> bool {
        let title = match tool.name {
            "VS Code" => "Microsoft Visual Studio Code",
            "Claude Desktop" => "Claude",
            _ => tool.name,
        };
        if self
            .registered
            .iter()
            .any(|display| registered(display, title))
        {
            return true;
        }
        #[cfg(target_os = "macos")]
        if let Some(app) = match tool.name {
            "VS Code" => Some("Visual Studio Code.app"),
            "Claude Desktop" => Some("Claude.app"),
            "Cursor" => Some("Cursor.app"),
            _ => None,
        } {
            if [
                PathBuf::from("/Applications"),
                self.home.join("Applications"),
            ]
            .iter()
            .any(|dir| dir.join(app).join("Contents/Info.plist").is_file())
            {
                return true;
            }
        }
        let local_bin = self.home.join(".local/bin");
        let npm = self.config.join("npm");
        let apps = self.home.join(".local/share/applications");
        let links = self.config.join("Microsoft/Windows/Start Menu/Programs");
        let suffixes: &[&str] = if cfg!(windows) {
            &[".exe", ".cmd", ""]
        } else {
            &[""]
        };
        // Windows filenames are case-insensitive. Do not mistake the Claude desktop binary for its CLI.
        if self
            .search
            .iter()
            .chain([&local_bin, &npm])
            .filter(|p| local(p))
            .any(|dir| {
                tool.commands.iter().any(|cmd| {
                    suffixes.iter().any(|ext| {
                        !(cfg!(windows) && tool.name == "Claude Desktop")
                            && dir.join(format!("{cmd}{ext}")).is_file()
                    })
                })
            })
        {
            return true;
        }
        if tool.name == "Claude Desktop"
            && self
                .home
                .join("AppData/Local/AnthropicClaude/Claude.exe")
                .is_file()
        {
            return true;
        }
        if matches!(tool.name, "Qoder" | "Qoder CN")
            && self.programs.iter().filter(|p| local(p)).any(|base| {
                let launcher = format!("{} Launcher", tool.name);
                base.join(tool.name)
                    .join(&launcher)
                    .join(format!("{launcher}.exe"))
                    .is_file()
            })
        {
            return true;
        }
        let found = self
            .programs
            .iter()
            .chain([&apps, &links])
            .filter(|p| local(p))
            .any(|base| {
                tool.commands.iter().chain([&tool.name]).any(|app| {
                    base.join(format!("{app}.desktop")).is_file()
                        || base.join(format!("{app}.lnk")).is_file()
                        || base.join(app).join(format!("{app}.lnk")).is_file()
                        || base.join(app).join(format!("{app}.exe")).is_file()
                })
            });
        found
    }

    pub(super) fn installed(&self, name: &str) -> bool {
        MANAGED
            .iter()
            .find(|tool| tool.name == name)
            .is_some_and(|tool| {
                self.application(tool)
                    || tool.profiles.iter().any(|p| self.home.join(p).exists())
                    || name == "VS Code"
                        && self
                            .home
                            .join("AppData/Local/Programs/Microsoft VS Code/Code.exe")
                            .is_file()
            })
    }

    pub fn other_tools(&self) -> Vec<V> {
        OBSERVED
            .iter()
            .map(|tool| {
                let evidence = if self.application(tool) {
                    "application"
                } else if tool.profiles.iter().any(|p| self.home.join(p).exists())
                    || !matches!(tool.name, "Qoder" | "Qoder IDE")
                        && tool
                            .commands
                            .iter()
                            .chain([&tool.name])
                            .any(|d| self.config.join(d).is_dir())
                {
                    "profile"
                } else {
                    "none"
                };
                json!({"name":tool.name, "evidence":evidence})
            })
            .collect()
    }
}

#[cfg(test)]
mod tests {
    use super::super::client_registry::{slot, NAMES};
    use super::*;
    #[test]
    fn slots_are_stable_and_unmanaged_tools_have_no_write_path() -> Result<()> {
        let profile = tempfile::tempdir()?;
        let targets = Locations::isolated(profile.path());
        for (i, name) in [
            "Codex",
            "Claude Code",
            "Cursor",
            "VS Code",
            "Claude Desktop",
            "Gemini CLI",
            "Qoder CN",
            "Qoder CN IDE",
        ]
        .iter()
        .enumerate()
        {
            assert_eq!(slot(name)?, i as u8);
            assert!(NAMES.contains(name));
            assert!(MANAGED.iter().any(|t| t.name == *name));
        }
        for tool in OBSERVED {
            assert!(slot(tool.name).is_err());
            assert!(targets.path(tool.name).is_err());
        }
        Ok(())
    }
    #[test]
    fn qoder_cn_does_not_leak_to_ide_or_global_profiles() -> Result<()> {
        let profile = tempfile::tempdir()?;
        let mut paths = Locations::isolated(profile.path());
        paths.registered.push("Qoder CN 0.6.13".into());
        assert!(paths.installed("Qoder CN"));
        assert!(!paths.installed("Qoder CN IDE"));
        assert!(!registered("Qoder CN 0.6.13", "Qoder"));
        paths.registered.clear();
        let launcher = paths.programs[0].join("Qoder CN/Qoder CN Launcher/Qoder CN Launcher.exe");
        fs::create_dir_all(launcher.parent().unwrap())?;
        fs::write(&launcher, [])?;
        assert!(paths.installed("Qoder CN"));
        fs::remove_file(launcher)?;
        fs::create_dir_all(paths.home.join(".qoder-cn"))?;
        fs::create_dir_all(paths.home.join(".qoder"))?;
        fs::write(paths.home.join(".qoder/settings.json"), "untouched")?;
        assert!(!paths.installed("Qoder CN"));
        assert!(!paths.installed("Qoder CN IDE"));
        fs::write(paths.path("Qoder CN")?, "{}")?;
        assert!(paths.installed("Qoder CN"));
        assert!(!paths.installed("Qoder CN IDE"));
        assert_eq!(
            fs::read_to_string(paths.home.join(".qoder/settings.json"))?,
            "untouched"
        );
        Ok(())
    }
    #[test]
    fn a_single_launcher_does_not_imply_two_qoder_editions() -> Result<()> {
        let profile = tempfile::tempdir()?;
        let paths = Locations::isolated(profile.path());
        let programs = &paths.programs[0];
        fs::create_dir_all(programs)?;
        fs::write(programs.join("Qoder.lnk"), [])?;
        let evidence = |name: &str| {
            paths
                .other_tools()
                .into_iter()
                .find(|row| row["name"] == name)
                .unwrap()["evidence"]
                .clone()
        };
        assert_eq!(evidence("Qoder"), "application");
        assert_eq!(evidence("Qoder IDE"), "none");
        assert!(!paths.installed("Qoder CN"));
        assert!(!paths.installed("Qoder CN IDE"));
        fs::write(programs.join("Qoder IDE.lnk"), [])?;
        assert_eq!(evidence("Qoder IDE"), "application");
        Ok(())
    }

    #[test]
    fn evidence_distinguishes_commands_profiles_and_missing_apps() -> Result<()> {
        let profile = tempfile::tempdir()?;
        let mut paths = Locations::isolated(profile.path());
        fs::create_dir_all(paths.home.join(".trae-cn"))?;
        let bin = paths.home.join("bin");
        fs::create_dir_all(&bin)?;
        fs::write(bin.join("qwen"), "never run")?;
        paths.search.push(bin);
        let reports = paths.other_tools();
        let evidence =
            |name: &str| reports.iter().find(|r| r["name"] == name).unwrap()["evidence"].clone();
        assert_eq!(evidence("TRAE CN"), "profile");
        assert_eq!(evidence("TRAE"), "none");
        assert_eq!(evidence("Qwen Code"), "application");
        assert!(!json!(reports).to_string().contains("test-home"));
        Ok(())
    }
}
