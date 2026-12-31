//! Keep status information that is safe to display. Never log a response, signed URL or proxy.
use super::*;
use reqwest::{blocking::Response, header::HeaderMap};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Problem {
    Connect,
    Read,
    Missing,
    Forbidden,
    Limited(i64),
    Unavailable,
}
impl std::fmt::Display for Problem {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(match self {
            Self::Connect => "连接更新服务器失败或超时",
            Self::Read => "更新响应读取失败",
            Self::Missing => "缺少发布附件，请前往官方发布页检查版本",
            Self::Forbidden => "GitHub 拒绝了访问，请检查网络或代理设置",
            Self::Limited(_) => "GitHub 请求受限，请稍后重试",
            Self::Unavailable => "更新服务暂不可用，请稍后重试",
        })
    }
}
impl std::error::Error for Problem {}

fn retry_after(headers: &HeaderMap, time: i64) -> Option<i64> {
    let value = headers.get("retry-after")?.to_str().ok()?.trim();
    if let Ok(seconds) = value.parse::<u32>() {
        return Some(time.saturating_add(i64::from(seconds) * 1000));
    }
    chrono::DateTime::parse_from_rfc2822(value)
        .ok()
        .map(|v| v.timestamp_millis())
}

fn limit(headers: &HeaderMap, time: i64) -> Option<i64> {
    let retry = retry_after(headers, time);
    let reset = (headers
        .get("x-ratelimit-remaining")
        .is_some_and(|v| v.as_bytes() == b"0"))
    .then(|| {
        headers
            .get("x-ratelimit-reset")?
            .to_str()
            .ok()?
            .parse::<i64>()
            .ok()?
            .checked_mul(1000)
    })
    .flatten();
    retry.into_iter().chain(reset).max()
}

pub(super) fn response(res: Response) -> Result<Response> {
    let code = res.status().as_u16();
    if res.status().is_success() {
        return Ok(res);
    }
    let error = match code {
        403 | 429 => {
            let time = now();
            let headers = res.headers();
            let until = limit(headers, time);
            let limited = code == 429
                || until.is_some()
                || headers
                    .get("x-ratelimit-remaining")
                    .is_some_and(|v| v.as_bytes() == b"0");
            // Some secondary limits arrive as a plain 403. Inspect only a bounded error message.
            if limited || secondary(res) {
                Problem::Limited(until.filter(|t| *t > time).unwrap_or(time + 60_000))
            } else {
                Problem::Forbidden
            }
        }
        404 => Problem::Missing,
        408 | 500..=599 => Problem::Unavailable,
        _ => bail!("更新服务暂不可用，请稍后重试"),
    };
    Err(error.into())
}

fn secondary(res: Response) -> bool {
    use std::io::Read;
    let mut bytes = Vec::new();
    if res.take(4096).read_to_end(&mut bytes).is_err() {
        return false;
    }
    serde_json::from_slice::<V>(&bytes)
        .ok()
        .and_then(|v| v["message"].as_str().map(str::to_ascii_lowercase))
        .is_some_and(|m| m.contains("rate limit"))
}

pub(super) fn allow_fallback(error: &anyhow::Error) -> bool {
    matches!(
        error.downcast_ref::<Problem>(),
        Some(Problem::Missing | Problem::Connect | Problem::Read | Problem::Unavailable)
    )
}

// An explicit proxy selection is never bypassed. Automatic mode can try the system route once.
pub(super) fn routed<T>(net: &Network, mut send: impl FnMut(&Network) -> Result<T>) -> Result<T> {
    if net.mode != "auto" {
        return send(net);
    }
    let mut route = net.clone();
    route.mode = "direct".into();
    match send(&route) {
        Err(error)
            if matches!(
                error.downcast_ref::<Problem>(),
                Some(Problem::Connect | Problem::Read)
            ) =>
        {
            route.mode = "system".into();
            send(&route)
        }
        result => result,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn distinguishes_quota_reset_seconds_dates_and_unrelated_resets() {
        let mut headers = HeaderMap::new();
        headers.insert("x-ratelimit-reset", "1700000140".parse().unwrap());
        assert_eq!(limit(&headers, 1_700_000_000_000), None);
        headers.insert("retry-after", "60".parse().unwrap());
        assert_eq!(limit(&headers, 1_700_000_000_000), Some(1_700_000_060_000));
        headers.insert("x-ratelimit-remaining", "0".parse().unwrap());
        assert_eq!(limit(&headers, 1_700_000_000_000), Some(1_700_000_140_000));
        headers.remove("x-ratelimit-remaining");
        headers.insert(
            "retry-after",
            "Wed, 21 Oct 2015 07:28:00 GMT".parse().unwrap(),
        );
        assert_eq!(limit(&headers, 0), Some(1_445_412_480_000));
    }
    #[test]
    fn only_connection_failures_can_change_the_automatic_route() {
        for mode in ["direct", "system", "custom", "auto"] {
            let mut tried = vec![];
            let net = Network {
                mode: mode.to_string(),
                ..Network::default()
            };
            let _ = routed::<()>(&net, |route| {
                tried.push(route.mode.clone());
                Err(Problem::Connect.into())
            });
            assert_eq!(
                tried,
                if mode == "auto" {
                    vec!["direct", "system"]
                } else {
                    vec![mode]
                }
            );
        }
        for problem in [Problem::Forbidden, Problem::Limited(12)] {
            let mut count = 0;
            let e = routed::<()>(&Network::default(), |_| {
                count += 1;
                Err(problem.into())
            })
            .unwrap_err();
            assert_eq!(count, 1);
            assert!(!allow_fallback(&e));
        }
        assert!(!allow_fallback(&anyhow!("invalid signature")));
    }
    #[test]
    fn failure_and_cooldown_survive_a_restart_without_faking_success() {
        let mut state: Status = serde_json::from_value(json!({"checked":987})).unwrap();
        state.failed(&Problem::Limited(301000).into(), 1000);
        let mut restored: Status = serde_json::from_value(json!(state)).unwrap();
        assert_eq!(
            (restored.checked, restored.retry_at, restored.limited_until),
            (987, 301000, 301000)
        );
        for _ in 0..50 {
            restored.failed(&Problem::Connect.into(), 500000);
        }
        assert_eq!(restored.retry_at, 4100000);
        restored.clear_retry();
        assert_eq!(
            (restored.failures, restored.retry_at, restored.limited_until),
            (0, 0, 0)
        );
    }
}
