use anyhow::{bail, Result};
use serde::Serialize;
use serde_json::Value;

#[derive(Copy, Clone, Debug, PartialEq, Eq)]
pub enum Action {
    Status,
    Settings,
    Register,
    Repair,
    Withdraw,
    Default(&'static str),
}

pub const TYPES: [&str; 3] = ["md", "canvas", "base"];

impl Action {
    pub fn parse(args: &[Value]) -> Result<Self> {
        match args {
            [op] if op == "settings" => Ok(Self::Settings),
            [op] if op == "status" => Ok(Self::Status),
            [op] if op == "register" => Ok(Self::Register),
            [op] if op == "repair" => Ok(Self::Repair),
            [op] if op == "unregister" => Ok(Self::Withdraw),
            [op, ext] if op == "default" => Ok(Self::Default(
                *TYPES
                    .iter()
                    .find(|s| ext.as_str() == Some(**s))
                    .ok_or_else(|| anyhow::anyhow!("不支持的文件类型"))?,
            )),
            _ => bail!("无效的文件关联请求"),
        }
    }
}

#[derive(Clone, Copy, Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum State {
    Registered,
    Missing,
    Broken,
    Other,
    #[cfg(target_os = "linux")]
    Unsupported,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Entry {
    pub ext: &'static str,
    pub state: State,
    pub default_app: Option<String>,
    pub is_default: bool,
    pub detected: bool,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    pub system: &'static str,
    pub edition: &'static str,
    pub entries: Vec<Entry>,
    pub can_register: bool,
    pub can_remove: bool,
    pub message: String,
}
#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn only_fixed_operations_and_known_types() {
        for ext in TYPES {
            assert_eq!(
                Action::parse(&[json!("default"), json!(ext)]).unwrap(),
                Action::Default(ext)
            );
        }
        for args in [
            json!([]),
            json!(["default", "exe"]),
            json!(["register", "C:/app"]),
            json!(["default", "../md"]),
            json!(["run"]),
        ] {
            assert!(Action::parse(args.as_array().unwrap()).is_err());
        }
    }
}
