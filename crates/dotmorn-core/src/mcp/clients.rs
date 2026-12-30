//! Exact, optimistic patches to a fixed set of application-owned client entries.
//! Other client data is never sent to a WebView or copied to plain-text backups.
use super::*;
use dotmorn_storage::secret;
use jsonc_parser::{
    ast::Value as Ast, common::Ranged, parse_to_ast, tokens::Token, CollectOptions, ParseOptions,
};
use std::{collections::HashSet, io::Write};
use toml_edit::{DocumentMut, Item};
pub const NAMES: [&str; 6] = [
    "Codex",
    "Claude Code",
    "Cursor",
    "VS Code",
    "Claude Desktop",
    "Gemini CLI",
];
const ID: &str = "dotmorn-one";
const LEGACY: &str = "dottask";
const BOTH: &str = "新旧节点同时存在，请手动检查";
const CONFLICT: &str = "同名冲突，请手动检查";
const INVALID: &str = "配置异常，请检查格式和权限";

pub struct Locations {
    pub home: PathBuf,
    pub config: PathBuf,
    pub codex: Option<PathBuf>,
    pub search: Vec<PathBuf>,
}
impl Locations {
    pub fn isolated(profile: &Path) -> Self {
        Self {
            home: profile.join("test-home"),
            config: profile.join("test-appdata"),
            codex: None,
            search: vec![],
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
            _ => bail!("未知客户端"),
        };
        ensure!(
            p.is_absolute() && !p.to_string_lossy().starts_with("\\\\"),
            "客户端路径不受支持"
        );
        Ok(p)
    }
    fn installed(&self, name: &str) -> bool {
        let cmds: &[&str] = match name {
            "Codex" => &["codex", "codex.exe", "codex.cmd"],
            "Claude Code" => &["claude", "claude.exe", "claude.cmd"],
            "Cursor" => &["Cursor.exe", "cursor", "cursor.cmd"],
            "VS Code" => &["Code.exe", "code", "code.cmd"],
            "Claude Desktop" => &["Claude.exe", "Claude"],
            _ => &["gemini", "gemini.cmd", "gemini.exe"],
        };
        #[cfg(target_os = "macos")]
        if let Some(bundle) = match name {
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
            .any(|d| d.join(bundle).join("Contents/Info.plist").is_file())
            {
                return true;
            }
        }
        let local = self.home.join("AppData/Local");
        let mut dirs = vec![self.home.join(".local/bin"), self.config.join("npm")];
        if cfg!(windows) {
            dirs.extend([
                local.join("Programs/cursor"),
                local.join("Programs/Microsoft VS Code"),
                local.join("AnthropicClaude"),
            ]);
        } else {
            dirs.extend(
                [
                    "/usr/local/bin",
                    "/opt/homebrew/bin",
                    "/usr/bin",
                    "/snap/bin",
                ]
                .map(PathBuf::from),
            );
        }
        self.search.iter().chain(&dirs).any(|d| {
            d.is_absolute()
                && !d.to_string_lossy().starts_with("\\\\")
                && cmds.iter().any(|c| d.join(c).is_file())
        })
    }
}
pub fn binary(profile: &Path, old: bool) -> PathBuf {
    let file = if old { "DotTask.Mcp" } else { "DotMornOne.Mcp" };
    profile
        .join("MCP")
        .join(format!("{file}{}", std::env::consts::EXE_SUFFIX))
}
fn group(name: &str) -> &'static str {
    match name {
        "Codex" => "mcp_servers",
        "VS Code" => "servers",
        _ => "mcpServers",
    }
}
fn entry(profile: &Path, name: &str, old: bool) -> V {
    let mut result = json!({"command":binary(profile,old),"args":["--stdio"]});
    if matches!(name, "Claude Code" | "VS Code") {
        result["type"] = json!("stdio")
    }
    result
}
fn snippet(profile: &Path, name: &str) -> Result<String> {
    let item = entry(profile, name, false);
    if name == "Codex" {
        return Ok(format!(
            "[mcp_servers.dotmorn-one]\ncommand = {}\nargs = [\"--stdio\"]\n",
            item["command"]
        ));
    }
    Ok(serde_json::to_string_pretty(
        &json!({(group(name)):{(ID):item}}),
    )?)
}
fn object(v: &Ast<'_>, s: &str) -> Result<V> {
    match v {
        Ast::Object(o) => {
            let mut data = serde_json::Map::new();
            for p in &o.properties {
                ensure!(
                    data.insert(p.name.as_str().to_owned(), object(&p.value, s)?)
                        .is_none(),
                    "重复配置键"
                )
            }
            Ok(V::Object(data))
        }
        Ast::Array(a) => Ok(V::Array(
            a.elements
                .iter()
                .map(|i| object(i, s))
                .collect::<Result<_>>()?,
        )),
        _ => Ok(serde_json::from_str(v.text(s))?),
    }
}
fn patch_json(raw: &str, name: &str, profile: &Path, remove: bool) -> Result<(bool, String)> {
    let s = if raw.trim().is_empty() { "{}" } else { raw };
    let vs = name == "VS Code";
    let parse = ParseOptions {
        allow_comments: vs,
        allow_trailing_commas: vs,
        allow_loose_object_property_names: false,
        allow_missing_commas: false,
        allow_single_quoted_strings: false,
        allow_hexadecimal_numbers: false,
        allow_unary_plus_numbers: false,
    };
    let tree = parse_to_ast(
        s,
        &CollectOptions {
            tokens: true,
            ..Default::default()
        },
        &parse,
    )?;
    let top = tree.value.context(INVALID)?;
    let mut value = object(&top, s)?;
    let root = top.as_object().context(INVALID)?;
    let key = group(name);
    let node = root
        .get(key)
        .map(|d| d.value.as_object().context(INVALID))
        .transpose()?;
    let old = node.and_then(|n| n.get(LEGACY)).is_some();
    ensure!(!old || node.unwrap().get(ID).is_none(), BOTH);
    let id = if old { LEGACY } else { ID };
    let existing = node.and_then(|n| n.get(id));
    if existing.is_some() {
        ensure!(value[key][id] == entry(profile, name, old), CONFLICT)
    }
    if existing.is_some() != remove {
        return Ok((existing.is_some(), raw.to_owned()));
    }
    let mut result = s.to_string();
    if let Some(p) = existing {
        let tokens = tree.tokens.unwrap();
        let comma = tokens
            .iter()
            .find(|t| t.start() >= p.end())
            .filter(|t| t.token == Token::Comma)
            .or_else(|| {
                tokens
                    .iter()
                    .rev()
                    .find(|t| t.end() <= p.start())
                    .filter(|t| t.token == Token::Comma)
            });
        if let Some(c) = comma.filter(|c| c.start() >= p.end()) {
            result.replace_range(c.start()..c.end(), "")
        }
        result.replace_range(p.start()..p.end(), "");
        if let Some(c) = comma.filter(|c| c.end() <= p.start()) {
            result.replace_range(c.start()..c.end(), "")
        }
        value[key].as_object_mut().unwrap().remove(id);
    } else {
        let target = node.unwrap_or(root);
        let item = entry(profile, name, false);
        let (k, v) = if node.is_some() {
            (ID, item.clone())
        } else {
            (key, json!({(ID):item}))
        };
        let eol = if s.contains("\r\n") { "\r\n" } else { "\n" };
        let indent = if node.is_some() { "    " } else { "  " };
        let sep = if target.properties.is_empty() {
            eol
        } else {
            ","
        };
        result.insert_str(
            target.start() + 1,
            &format!("{eol}{indent}\"{k}\": {v}{sep}"),
        );
        value[key][ID] = item;
    }
    let test = parse_to_ast(&result, &Default::default(), &parse)?;
    ensure!(
        value == object(&test.value.context(INVALID)?, &result)?,
        "其他节点发生变化"
    );
    Ok((existing.is_some(), result))
}
const MIGRATE: &str = "检测到旧版配置";
const DISABLED: &str = "已配置 · 已停用";

fn patch_toml(s: &str, profile: &Path, remove: bool) -> Result<(bool, String)> {
    // Keep byte spans so that a migration changes only the command and, if
    // needed, the legacy key. Do not reserialize user settings or comments.
    let doc = toml_edit::Document::parse(s)?;
    let key = group("Codex");
    let servers = doc
        .as_table()
        .get(key)
        .map(|v| v.as_table_like().context(INVALID))
        .transpose()?;
    let old = servers.is_some_and(|n| n.get(LEGACY).is_some());
    ensure!(!old || servers.unwrap().get(ID).is_none(), BOTH);
    let id = if old { LEGACY } else { ID };
    let existing = servers.and_then(|t| t.get(id));
    if let Some(item) = existing {
        let obj = item.as_table_like().context(CONFLICT)?;
        let args = obj.get("args").and_then(Item::as_array).context(CONFLICT)?;
        let cmd = obj.get("command").context(CONFLICT)?;
        let path = Path::new(cmd.as_str().context(CONFLICT)?);
        ensure!(
            args.len() == 1
                && args.get(0).and_then(|v| v.as_str()) == Some("--stdio")
                && obj.get("url").is_none()
                && obj.get("type").is_none_or(|v| v.as_str() == Some("stdio"))
                && obj.get("enabled").is_none_or(Item::is_bool),
            CONFLICT
        );
        let current = binary(profile, false);
        let known = |base: &Path| path == binary(base, false) || path == binary(base, true);
        let previous = profile.file_name().is_some_and(|n| n == "app.dotmorn.one")
            && profile
                .parent()
                .is_some_and(|base| known(&base.join("DotTask")));
        ensure!(known(profile) || previous, CONFLICT);
        if !remove {
            if !old && path == current {
                return Ok((true, s.to_owned()));
            }
            let mut next = s.to_owned();
            let span = cmd.span().context(CONFLICT)?;
            next.replace_range(span, &serde_json::to_string(&current)?);
            if old {
                let name = servers
                    .and_then(|t| t.get_key_value(LEGACY))
                    .and_then(|(k, _)| k.span())
                    .context(CONFLICT)?;
                next.replace_range(name, ID);
            }
            let checked = next.parse::<DocumentMut>()?;
            let table = checked
                .get(key)
                .and_then(Item::as_table_like)
                .context(CONFLICT)?;
            ensure!(
                table.get(LEGACY).is_none()
                    && table
                        .get(ID)
                        .and_then(Item::as_table_like)
                        .and_then(|t| t.get("command"))
                        .and_then(Item::as_str)
                        == current.to_str(),
                CONFLICT
            );
            return Ok((true, next));
        }
        // Extra options belong to the user. Never delete them along with the snippet.
        ensure!(
            obj.len() == 2 && path == binary(profile, old),
            "已手动修改，停止移除"
        );
    } else if remove {
        return Ok((false, s.to_owned()));
    }
    if remove {
        // A TOML table can own comments above its header. Restrict removal to the
        // three generated lines so a user's comments and surrounding whitespace survive.
        let mut owned = snippet(profile, "Codex")?;
        if old {
            owned = owned
                .replace("mcp_servers.dotmorn-one", "mcp_servers.dottask")
                .replace("DotMornOne.Mcp", "DotTask.Mcp")
        }
        if s.contains("\r\n") {
            owned = owned.replace('\n', "\r\n")
        }
        let at = s
            .match_indices(&owned)
            .find(|(i, _)| *i == 0 || s[..*i].ends_with('\n'))
            .context("已手动修改，停止移除")?
            .0;
        let mut next = s.to_owned();
        next.replace_range(at..at + owned.len(), "");
        let checked = next.parse::<DocumentMut>()?;
        ensure!(
            checked
                .get(key)
                .and_then(Item::as_table_like)
                .and_then(|x| x.get(id))
                .is_none(),
            "已手动修改，停止移除"
        );
        return Ok((true, next));
    }
    let eol = if s.contains("\r\n") { "\r\n" } else { "\n" };
    let section = snippet(profile, "Codex")?.replace('\n', eol);
    let next = format!(
        "{s}{}{section}",
        if s.is_empty() || s.ends_with('\n') {
            ""
        } else {
            eol
        }
    );
    let _ = next.parse::<DocumentMut>()?;
    Ok((false, next))
}
fn patch(raw: &str, name: &str, profile: &Path, remove: bool) -> Result<(bool, String)> {
    let (prefix, s) = if let Some(s) = raw.strip_prefix('\u{feff}') {
        ("\u{feff}", s)
    } else {
        ("", raw)
    };
    let (exists, next) = if name == "Codex" {
        patch_toml(s, profile, remove)?
    } else {
        patch_json(s, name, profile, remove)?
    };
    Ok((exists, prefix.to_owned() + &next))
}

fn source(file: &Path) -> Result<Option<String>> {
    if !file.try_exists()? {
        return Ok(None);
    }
    regular(file)?;
    Ok(Some(String::from_utf8(vault::limited(
        file,
        16 * 1024 * 1024,
    )?)?))
}
fn apply(
    profile: &Path,
    locations: &Locations,
    name: &str,
    action: &str,
    confirmed: Option<&str>,
) -> Result<V> {
    let file = locations.path(name)?;
    let index = NAMES
        .iter()
        .position(|n| *n == name)
        .context("无效客户端")?;
    let backup = dir(profile)?.join(format!("client-{index}.vault"));
    let mut row = json!({"name":name,"file":file,"snippet":snippet(profile,name)?,"status":"未检测到","backup":backup.is_file()});
    let state = (|| -> Result<&str> {
        let before = source(&file)?;
        let raw = before.as_deref().unwrap_or_default();
        let stamp = |s: &Option<String>| revision(&serde_json::to_vec(&(&file, s)).unwrap());
        let parent = file.parent().context("无效配置路径")?;
        let context = format!(
            "mcp-client:{}:{index}",
            revision(vault::path_text(profile)?.as_bytes())
        );
        let after: Option<String> = if action == "restore" {
            let previous = read_or(&backup, V::Null)?;
            ensure!(
                previous["file"] == json!(file) && previous["after"] == stamp(&before),
                "备份不匹配或原文件另有修改"
            );
            let sealed = previous["before"].as_str().context(INVALID)?;
            serde_json::from_slice(&secret::open(&context, sealed)?)?
        } else {
            let (configured, next) = patch(raw, name, profile, action == "remove")?;
            if action.is_empty() {
                return Ok(if configured && name == "Codex" && next != raw {
                    MIGRATE
                } else if configured
                    && name == "Codex"
                    && raw
                        .trim_start_matches('\u{feff}')
                        .parse::<DocumentMut>()?
                        .get("mcp_servers")
                        .and_then(Item::as_table_like)
                        .and_then(|t| t.get(ID))
                        .and_then(Item::as_table_like)
                        .and_then(|t| t.get("enabled"))
                        .and_then(Item::as_bool)
                        == Some(false)
                {
                    DISABLED
                } else if configured {
                    "已配置"
                } else if before.is_some()
                    || name != "Claude Code" && parent.is_dir()
                    || locations.installed(name)
                {
                    "未配置"
                } else {
                    "未检测到"
                });
            }
            if next == raw {
                return Ok("无需变更");
            }
            if configured && action == "install" {
                row["migration"] = true.into();
            }
            Some(next)
        };
        let token = revision(&serde_json::to_vec(&(
            action,
            stamp(&before),
            stamp(&after),
        ))?);
        let Some(confirm) = confirmed else {
            row["token"] = json!(token);
            return Ok(match action {
                "restore" => "将恢复上次备份",
                "remove" => "将移除 DotMorn One",
                _ if row["migration"] == true => "将迁移旧版配置并保留客户端选项",
                _ if before.is_none() => "将创建配置文件",
                _ => "将添加 DotMorn One",
            });
        };
        ensure!(confirm == token, "预览已过期");
        fs::create_dir_all(parent)?;
        ensure!(
            vault::plain(&fs::symlink_metadata(parent)?) && dunce::canonicalize(parent)? == parent,
            "配置目录为链接"
        );
        let sealed = secret::seal(&context, &serde_json::to_vec(&before)?)?;
        let maybe_tmp = if let Some(text) = &after {
            let mut tmp = tempfile::NamedTempFile::new_in(parent)?;
            tmp.write_all(text.as_bytes())?;
            tmp.as_file().sync_all()?;
            Some(tmp)
        } else {
            None
        };
        ensure!(source(&file)? == before, "配置已变化");
        let snapshot = json!({"before":sealed,"file":file,"after":stamp(&after)});
        atomic_json(&backup, &snapshot)?;
        ensure!(source(&file)? == before, "配置已变化");
        if let Some(tmp) = maybe_tmp {
            if before.is_some() {
                tmp.persist(&file)?;
            } else {
                tmp.persist_noclobber(&file)?;
            }
        } else if before.is_some() {
            fs::remove_file(&file)?
        }
        ensure!(source(&file)? == after, "落盘校验失败");
        row["backup"] = true.into();
        Ok("等待重载")
    })();
    let status = match state {
        Ok(s) => s.to_owned(),
        Err(e) => {
            let m = e.to_string();
            if m.starts_with("备份不匹配")
                || [
                    CONFLICT,
                    BOTH,
                    "已手动修改，停止移除",
                    "预览已过期",
                    "配置已变化",
                    "系统钥匙串不可用，请重新授权",
                    "无法使用当前系统账户的凭据保护服务",
                ]
                .contains(&m.as_str())
            {
                m
            } else {
                INVALID.into()
            }
        }
    };
    row["status"] = status.into();
    Ok(row)
}
pub fn reports(profile: &Path, locations: &Locations, r: &V, policy: &Policy) -> Result<Vec<V>> {
    let op = r["op"].as_str().context("操作无效")?;
    if op == "detect" {
        return NAMES
            .iter()
            .map(|s| apply(profile, locations, s, "", None))
            .collect();
    }
    let action = r["action"].as_str().context("未指定操作")?;
    ensure!(
        matches!(op, "preview" | "apply") && matches!(action, "install" | "remove" | "restore"),
        "操作无效"
    );
    if action == "install" {
        ensure!(policy.enabled, "请先启用服务")
    }
    let names: Vec<String> = serde_json::from_value(r["names"].clone())?;
    ensure!(
        names.len() <= NAMES.len()
            && names.iter().all(|name| NAMES.contains(&name.as_str()))
            && names.iter().collect::<HashSet<_>>().len() == names.len(),
        "客户端选择无效"
    );
    let mut rows = vec![];
    for (i, name) in names.iter().enumerate() {
        let token = if op == "apply" {
            Some(
                r["tokens"][i]
                    .as_str()
                    .filter(|s| !s.is_empty())
                    .context("缺少预览")?,
            )
        } else {
            None
        };
        rows.push(apply(profile, locations, name, action, token)?)
    }
    Ok(rows)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn conservative_patches_preserve_foreign_servers_and_comments() -> Result<()> {
        let tmp = tempfile::tempdir()?;
        for name in NAMES {
            let (input, keep) = match name {
                "Codex" => (
                    "\u{feff}# 原注释\r\n[mcp_servers.other]\r\ncommand = 'other'\r\n",
                    "# 原注释\r\n",
                ),
                "VS Code" => (
                    "{// 重要说明\n\"servers\":{\"other\":{\"x\":1},},}",
                    "// 重要说明",
                ),
                _ => (
                    r#"{"user":"保留","mcpServers":{"other":{}}}"#,
                    "\"user\":\"保留\"",
                ),
            };
            let (found, new) = patch(input, name, tmp.path(), false)?;
            assert!(!found);
            assert!(new.contains(keep) && new.contains(ID));
            assert_eq!(patch(&new, name, tmp.path(), false)?, (true, new.clone()));
            let (_, removed) = patch(&new, name, tmp.path(), true)?;
            assert!(removed.contains(keep) && !removed.contains(ID));
            assert!(!patch(&removed, name, tmp.path(), true)?.0);
        }
        assert!(patch(
            r#"{"mcpServers":{"dotmorn-one":{"command":"custom"}}}"#,
            "Cursor",
            tmp.path(),
            false
        )
        .is_err());
        assert!(patch(r#"{"dup":0,"dup":1}"#, "Cursor", tmp.path(), false).is_err());
        assert!(patch("a=1\na=2", "Codex", tmp.path(), false).is_err());
        Ok(())
    }
    #[test]
    fn codex_migration_only_edits_known_stdio_targets() -> Result<()> {
        let tmp = tempfile::tempdir()?;
        let base = dunce::canonicalize(tmp.path())?;
        let profile = base.join("app.dotmorn.one");
        let paths = Locations::isolated(&profile);
        let file = paths.path("Codex")?;
        fs::create_dir_all(file.parent().unwrap())?;
        let previous = base.join("DotTask");
        for id in [ID, LEGACY] {
            let old = serde_json::to_string(&binary(&previous, id == LEGACY))?;
            let current = serde_json::to_string(&binary(&profile, false))?;
            let raw = format!("\u{feff}# keep\r\n[mcp_servers.{id}]\r\ncommand = {old} # keep\r\nargs = ['--stdio']\r\nenabled = false\r\ntool_timeout_sec = 60\r\n[mcp_servers.other]\r\ncommand = 'keep'\r\n");
            let expected = raw
                .replace(&old, &current)
                .replace("mcp_servers.dottask", "mcp_servers.dotmorn-one");
            assert_eq!(patch(&raw, "Codex", &profile, false)?.1, expected);
            assert_eq!(patch(&expected, "Codex", &profile, false)?.1, expected);
            assert!(patch(&expected, "Codex", &profile, true).is_err());
            for bad in [
                raw.replace(&old, "'/custom/DotMornOne.Mcp.exe'"),
                raw.replace("--stdio", "--other"),
                raw.replace("enabled = false", "url = 'https://example.org'"),
                raw.replace("enabled = false", "enabled = 'true'"),
            ] {
                assert!(patch(&bad, "Codex", &profile, false).is_err());
            }
            fs::write(&file, &raw)?;
            assert_eq!(
                apply(&profile, &paths, "Codex", "", None)?["status"],
                MIGRATE
            );
            let preview = apply(&profile, &paths, "Codex", "install", None)?;
            assert!(preview["token"].is_string());
            assert_eq!(fs::read_to_string(&file)?, raw);
            #[cfg(windows)]
            {
                let commit = apply(
                    &profile,
                    &paths,
                    "Codex",
                    "install",
                    preview["token"].as_str(),
                )?;
                assert_eq!(commit["status"], "等待重载");
                assert_eq!(fs::read_to_string(&file)?, expected);
                let restore = apply(&profile, &paths, "Codex", "restore", None)?;
                apply(
                    &profile,
                    &paths,
                    "Codex",
                    "restore",
                    restore["token"].as_str(),
                )?;
                assert_eq!(fs::read_to_string(&file)?, raw);
            }
            fs::write(&file, &expected)?;
            assert_eq!(
                apply(&profile, &paths, "Codex", "", None)?["status"],
                DISABLED
            );
            fs::write(&file, expected.replace("false", "true"))?;
            assert_eq!(
                apply(&profile, &paths, "Codex", "", None)?["status"],
                "已配置"
            );
        }
        Ok(())
    }
    #[cfg(windows)]
    #[test]
    fn isolated_six_clients_preview_stale_backup_restore() -> Result<()> {
        let tmp = tempfile::tempdir()?;
        let profile = dunce::canonicalize(tmp.path())?;
        let paths = Locations::isolated(&profile);
        for name in NAMES {
            let path = paths.path(name)?;
            fs::create_dir_all(path.parent().unwrap())?;
            let text = if name == "Codex" {
                "# 本地说明\n"
            } else {
                r#"{"other":"本地说明"}"#
            };
            fs::write(&path, text)?;
            let preview = apply(&profile, &paths, name, "install", None)?;
            fs::write(&path, format!("{text}\n"))?;
            assert_eq!(
                apply(&profile, &paths, name, "install", preview["token"].as_str())?["status"],
                "预览已过期"
            );
            fs::write(&path, text)?;
            for action in ["install", "remove", "restore"] {
                let preview = apply(&profile, &paths, name, action, None)?;
                let row = apply(
                    &profile,
                    &paths,
                    name,
                    action,
                    Some(preview["token"].as_str().unwrap()),
                )?;
                assert_eq!(row["status"], "等待重载", "{row}");
                let written = fs::read_to_string(&path)?;
                assert!(written.contains("本地说明"));
                assert_eq!(written.contains(ID), action != "remove");
            }
            assert!(!fs::read_to_string(dir(&profile)?.join(format!(
                "client-{}.vault",
                NAMES.iter().position(|n| *n == name).unwrap()
            )))?
            .contains("本地说明"));
        }
        Ok(())
    }
}
