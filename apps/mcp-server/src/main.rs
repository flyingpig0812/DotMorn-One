//! Newline-delimited MCP stdio. No network listener, renderer, Node runtime or desktop process.
use anyhow::{ensure, Context, Result};
use dotmorn_core::{
    mcp::{self, Policy},
    vault,
};
use serde_json::{json, Value as V};
use std::{
    fs,
    io::{self, BufRead, Read, Write},
    path::{Path, PathBuf},
    sync::mpsc,
    thread,
    time::Duration,
};

struct Presence(mpsc::Sender<()>, Option<thread::JoinHandle<()>>);
impl Presence {
    fn start(file: PathBuf, client: String) -> Self {
        let (tx, rx) = mpsc::channel();
        let t = thread::spawn(move || {
            loop {
                let _ = vault::atomic_json(&file, &json!({"client":client,"time":vault::now()}));
                if rx.recv_timeout(Duration::from_secs(8)) != Err(mpsc::RecvTimeoutError::Timeout) {
                    break;
                }
            }
            let _ = fs::remove_file(file);
        });
        Self(tx, Some(t))
    }
}
impl Drop for Presence {
    fn drop(&mut self) {
        let _ = self.0.send(());
        if let Some(t) = self.1.take() {
            let _ = t.join();
        }
    }
}
struct Server<'a> {
    profile: &'a Path,
    client: Option<String>,
    presence: Option<Presence>,
}
impl Server<'_> {
    fn handle(&mut self, m: &V) -> Result<Option<V>> {
        let method = m["method"].as_str().unwrap_or("");
        let params = &m["params"];
        let id = &m["id"];
        let error = |code: i32, message: &str| {
            Some(json!({"jsonrpc":"2.0","id":id,"error":{"code":code,"message":message}}))
        };
        if m["jsonrpc"] != "2.0" || method.is_empty() {
            return Ok(error(-32600, "Invalid request"));
        }
        if m.get("id").is_none() {
            if method == "notifications/initialized" && self.presence.is_none() {
                if let Some(client) = &self.client {
                    let file = mcp::dir(self.profile)?
                        .join(format!("session-{}.json", std::process::id()));
                    self.presence = Some(Presence::start(file, client.clone()));
                }
            }
            return Ok(None);
        }
        if !id.is_i64() && !id.is_u64() && !id.is_string() {
            return Ok(error(-32600, "Invalid request id"));
        }
        let result = match method {
            "initialize" => {
                if self.client.is_some() {
                    return Ok(error(-32600, "Already initialized"));
                }
                let supported = [
                    "2025-11-25",
                    "2025-06-18",
                    "2025-03-26",
                    "2024-11-05",
                    "2024-10-07",
                ];
                let version = params["protocolVersion"]
                    .as_str()
                    .filter(|s| supported.contains(s))
                    .unwrap_or(supported[0]);
                self.client = Some(mcp::client_name(
                    params["clientInfo"]["name"].as_str().unwrap_or("MCP"),
                ));
                json!({"protocolVersion":version,"capabilities":{"tools":{}},"serverInfo":{"name":"dotmorn-one","version":env!("CARGO_PKG_VERSION")}})
            }
            "ping" => json!({}),
            _ if self.client.is_none() => return Ok(error(-32002, "Not initialized")),
            "tools/list" => json!({"tools":Policy::load(self.profile)?.list()}),
            "tools/call" => {
                let Some(name) = params["name"].as_str() else {
                    return Ok(error(-32602, "Expected a tool name"));
                };
                let default = json!({});
                mcp::call(
                    self.profile,
                    self.client.as_deref().unwrap(),
                    name,
                    params.get("arguments").unwrap_or(&default),
                )?
            }
            _ => return Ok(error(-32601, "Method not found")),
        };
        Ok(Some(json!({"jsonrpc":"2.0","id":id,"result":result})))
    }
}
fn run() -> Result<()> {
    let exe = dunce::canonicalize(std::env::current_exe()?)?;
    let dir = exe.parent().context("MCP")?;
    ensure!(
        std::env::args_os().skip(1).eq(["--stdio"]) && dir.file_name().is_some_and(|s| s == "MCP"),
        "请通过设置启动服务"
    );
    let profile = dir.parent().context("MCP")?;
    ensure!(
        profile.parent().is_some() && mcp::dir(profile)? == dir,
        "配置目录无效"
    );
    let mut service = Server {
        profile,
        client: None,
        presence: None,
    };
    let mut input = io::stdin().lock();
    let mut output = io::stdout().lock();
    let mut line = Vec::new();
    loop {
        line.clear();
        if input
            .by_ref()
            .take(32 * 1024 * 1024)
            .read_until(b'\n', &mut line)?
            == 0
        {
            break;
        }
        ensure!(line.last() == Some(&b'\n'), "消息不完整或过大");
        if line.iter().all(u8::is_ascii_whitespace) {
            continue;
        }
        let answer=match serde_json::from_slice::<V>(&line){
            Ok(req)=>service.handle(&req).unwrap_or_else(|_|Some(json!({"jsonrpc":"2.0","id":req["id"],"error":{"code":-32603,"message":"本地服务或授权配置不可用"}}))),
            Err(_)=>Some(json!({"jsonrpc":"2.0","id":null,"error":{"code":-32700,"message":"Parse error"}}))
        };
        if let Some(msg) = answer {
            serde_json::to_writer(&mut output, &msg)?;
            output.write_all(b"\n")?;
            output.flush()?;
        }
    }
    Ok(())
}
fn main() {
    if run().is_err() {
        eprintln!("DotMorn One MCP 运行失败");
        std::process::exit(1)
    }
}
