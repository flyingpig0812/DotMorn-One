//! Private data stays in the platform credential store or an authenticated, purpose-bound envelope.
//! Fail closed when the current user's provider cannot be opened.
#[cfg(not(target_os = "android"))]
use anyhow::bail;
use anyhow::{ensure, Context, Result};
use base64::{engine::general_purpose::STANDARD as B64, Engine as _};

pub fn seal(purpose: &str, data: &[u8]) -> Result<String> {
    ensure!(
        !purpose.is_empty() && data.len() <= 96 * 1024 * 1024,
        "保护内容过大"
    );
    let bytes = transform(purpose, data, false)?;
    Ok(format!("v1.{}", B64.encode(bytes)))
}
pub fn open(purpose: &str, value: &str) -> Result<Vec<u8>> {
    let s = value
        .strip_prefix("v1.")
        .context("旧版受保护配置需要重新授权")?;
    transform(purpose, &B64.decode(s)?, true)
}

#[cfg(windows)]
fn transform(purpose: &str, data: &[u8], decrypt: bool) -> Result<Vec<u8>> {
    use std::ptr::{null, null_mut};
    use windows_sys::Win32::{
        Foundation::LocalFree,
        Security::Cryptography::{
            CryptProtectData, CryptUnprotectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB,
        },
    };
    let blob = |b: &[u8]| CRYPT_INTEGER_BLOB {
        cbData: b.len() as u32,
        pbData: b.as_ptr().cast_mut(),
    };
    let input = blob(data);
    let entropy = blob(purpose.as_bytes());
    let mut result = CRYPT_INTEGER_BLOB::default();
    // Input slices remain alive throughout the call. Windows owns the output until LocalFree.
    let ok = unsafe {
        if decrypt {
            CryptUnprotectData(
                &input,
                null_mut(),
                &entropy,
                null(),
                null(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut result,
            )
        } else {
            CryptProtectData(
                &input,
                null(),
                &entropy,
                null(),
                null(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut result,
            )
        }
    };
    if ok == 0 || result.pbData.is_null() {
        bail!("无法使用当前系统账户的凭据保护服务")
    }
    let output = unsafe {
        let slice = std::slice::from_raw_parts_mut(result.pbData, result.cbData as usize);
        let output = slice.to_vec();
        for b in slice {
            std::ptr::write_volatile(b, 0)
        }
        LocalFree(result.pbData.cast());
        output
    };
    Ok(output)
}

#[cfg(any(target_os = "macos", target_os = "ios", target_os = "linux"))]
fn transform(purpose: &str, data: &[u8], decrypt: bool) -> Result<Vec<u8>> {
    use chacha20poly1305::{
        aead::{Aead, AeadCore, OsRng, Payload},
        KeyInit, XChaCha20Poly1305, XNonce,
    };
    use zeroize::Zeroizing;
    let entry = keyring::Entry::new(
        "app.dotmorn.one",
        &crate::vault::revision(purpose.as_bytes()),
    )?;
    let key = match entry.get_secret() {
        Ok(k) => Zeroizing::new(k),
        Err(keyring::Error::NoEntry) if !decrypt => {
            let k = Zeroizing::new(XChaCha20Poly1305::generate_key(&mut OsRng).to_vec());
            entry.set_secret(&k)?;
            k
        }
        _ => bail!("系统钥匙串不可用，请重新授权"),
    };
    let cipher =
        XChaCha20Poly1305::new_from_slice(&key).map_err(|_| anyhow::anyhow!("钥匙串记录无效"))?;
    let aad = purpose.as_bytes();
    if decrypt {
        ensure!(data.len() >= 40, "受保护的记录不完整");
        cipher
            .decrypt(
                XNonce::from_slice(&data[..24]),
                Payload {
                    msg: &data[24..],
                    aad,
                },
            )
            .map_err(|_| anyhow::anyhow!("系统钥匙串无法解密该记录"))
    } else {
        let nonce = XChaCha20Poly1305::generate_nonce(&mut OsRng);
        let mut out = nonce.to_vec();
        out.extend(
            cipher
                .encrypt(&nonce, Payload { msg: data, aad })
                .map_err(|_| anyhow::anyhow!("系统钥匙串无法保护该记录"))?,
        );
        Ok(out)
    }
}
#[cfg(target_os = "android")]
type AndroidStore = Box<dyn Fn(serde_json::Value) -> Result<serde_json::Value> + Send + Sync>;
#[cfg(target_os = "android")]
static KEYSTORE: std::sync::OnceLock<AndroidStore> = std::sync::OnceLock::new();
#[cfg(target_os = "android")]
pub fn register_android(
    f: impl Fn(serde_json::Value) -> Result<serde_json::Value> + Send + Sync + 'static,
) -> Result<()> {
    KEYSTORE
        .set(Box::new(f))
        .map_err(|_| anyhow::anyhow!("密钥服务已加载"))
}
#[cfg(target_os = "android")]
fn transform(purpose: &str, data: &[u8], decrypt: bool) -> Result<Vec<u8>> {
    let service = KEYSTORE.get().context("系统密钥服务未初始化")?;
    let result =
        service(serde_json::json!({"purpose":purpose,"data":B64.encode(data),"decrypt":decrypt}))?;
    Ok(B64.decode(result["data"].as_str().context("系统密钥响应无效")?)?)
}
#[cfg(not(any(
    windows,
    target_os = "android",
    target_os = "macos",
    target_os = "ios",
    target_os = "linux"
)))]
fn transform(_: &str, _: &[u8], _: bool) -> Result<Vec<u8>> {
    bail!("此平台尚未提供系统凭据保护服务")
}
#[cfg(all(test, windows))]
mod tests {
    use super::*;
    #[test]
    fn account_and_purpose_bound() -> Result<()> {
        let s = seal("mock-a", b"sample")?;
        assert!(!s.contains("sample"));
        assert_eq!(open("mock-a", &s)?, b"sample");
        assert!(open("mock-b", &s).is_err());
        assert!(open("mock-a", &format!("{s}1")).is_err());
        Ok(())
    }
}
