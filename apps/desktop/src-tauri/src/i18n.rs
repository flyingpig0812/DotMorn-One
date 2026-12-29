//! Native text shares the desktop's bundled catalogs. The renderer sends only
//! the resolved locale. Menu IDs and notification activation filters never change.
use anyhow::{bail, Result};
use serde_json::Value;
use std::sync::{
    atomic::{AtomicUsize, Ordering},
    LazyLock,
};

const CATALOGS: [&str; 3] = [
    include_str!("../../src/i18n/locales/zh-CN/native.json"),
    include_str!("../../src/i18n/locales/zh-TW/native.json"),
    include_str!("../../src/i18n/locales/en-US/native.json"),
];
static CURRENT: AtomicUsize = AtomicUsize::new(0);
static TEXT: LazyLock<[Value; 3]> =
    LazyLock::new(|| CATALOGS.map(|raw| serde_json::from_str(raw).expect("bundled native locale")));

fn index(language: &str) -> Result<usize> {
    match language {
        "zh-CN" => Ok(0),
        "zh-TW" => Ok(1),
        "en-US" => Ok(2),
        _ => bail!("Unsupported display language"),
    }
}
pub fn select(language: &str) -> Result<()> {
    CURRENT.store(index(language)?, Ordering::Relaxed);
    Ok(())
}
pub fn text(id: &'static str) -> &'static str {
    TEXT[CURRENT.load(Ordering::Relaxed)][id]
        .as_str()
        .or_else(|| TEXT[0][id].as_str())
        .unwrap_or(id)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn bundled_locales_have_identical_native_keys() {
        for locale in ["zh-CN", "zh-TW", "en-US"] {
            for key in TEXT[0].as_object().unwrap().keys() {
                assert!(!TEXT[index(locale).unwrap()][key]
                    .as_str()
                    .unwrap()
                    .trim()
                    .is_empty());
            }
        }
        assert!(index("arbitrary/path").is_err());
        assert_eq!(TEXT[1]["settings"], "設定");
        assert_eq!(TEXT[2]["daily"], "Daily Note");
    }
}
