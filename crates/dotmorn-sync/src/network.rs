//! HTTP client shared by object storage, WebDAV and the updater. Never return
//! the request URL, authorization header, response body or proxy details to UI errors.
use super::*;
use reqwest::{blocking::Client, redirect::Policy, Proxy};
use std::{
    net::{IpAddr, Ipv4Addr},
    time::Duration,
};
use url::Url;
#[derive(Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Network {
    pub mode: String,
    pub proxy: String,
    pub bypass_local: bool,
}
impl Default for Network {
    fn default() -> Self {
        Self {
            mode: "auto".into(),
            proxy: String::new(),
            bypass_local: true,
        }
    }
}
fn private(ip: Ipv4Addr) -> bool {
    ip.is_loopback() || ip.is_private() || ip.is_link_local() || ip.octets()[0] == 0
}
pub fn local(host: &str) -> bool {
    let v = host
        .trim_matches(['[', ']'])
        .trim_end_matches('.')
        .to_ascii_lowercase();
    match v.parse::<IpAddr>() {
        Ok(IpAddr::V4(ip)) => private(ip),
        Ok(IpAddr::V6(ip)) => {
            ip.is_loopback()
                || ip.is_unspecified()
                || ip.is_unique_local()
                || ip.is_unicast_link_local()
                || ip.to_ipv4_mapped().is_some_and(private)
        }
        Err(_) => v == "localhost" || v.ends_with(".localhost") || v.ends_with(".local"),
    }
}
impl Network {
    pub fn checked(mut self) -> Result<Self> {
        ensure!(
            matches!(self.mode.as_str(), "custom" | "system" | "direct" | "auto"),
            "网络设置无效"
        );
        if self.mode == "custom" {
            self.proxy = self.proxy.trim().to_owned();
            ensure!(
                self.proxy.len() <= 512
                    && regex::Regex::new(
                        r"(?i)^(https?|socks5)://(\[[a-f\d:]+\]|[a-z\d._-]+):[0-9]{1,5}$"
                    )?
                    .is_match(&self.proxy)
                    && Url::parse(&self.proxy)
                        .is_ok_and(|u| u.host().is_some() && u.port_or_known_default() != Some(0)),
                "请填写有效的 HTTP、HTTPS 或 SOCKS5 代理地址和端口，不含账号或密码。"
            );
        } else {
            self.proxy.clear()
        }
        Ok(self)
    }
    pub fn load(profile: &Path) -> Result<Self> {
        serde_json::from_value::<Self>(read_or(
            &profile.join("network.json"),
            json!(Network::default()),
        )?)
        .context("网络设置无效")?
        .checked()
    }
    pub fn client(&self, url: &Url, timeout: Duration) -> Result<Client> {
        let mut b = Client::builder()
            .redirect(Policy::none())
            .connect_timeout(Duration::from_secs(12))
            .timeout(timeout)
            .user_agent(concat!("DotMorn-One/", env!("CARGO_PKG_VERSION")));
        if self.mode == "direct" || self.bypass_local && url.host_str().is_some_and(local) {
            b = b.no_proxy()
        } else if self.mode == "custom" {
            b = b
                .no_proxy()
                .proxy(Proxy::all(&self.proxy).map_err(|_| anyhow!("代理地址不可用"))?)
        }
        b.build().map_err(|_| anyhow!("无法创建网络连接"))
    }
}
