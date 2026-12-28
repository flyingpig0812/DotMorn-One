//! Workspace-local reminder state. Only a successful write consumes a day.
//! The summary is kept in the session so it cannot follow a vault switch.
use super::*;
use crate::workspace::{lock, Session};
use chrono::{DateTime, Local};

fn defaults() -> V {
    json!({"version":1,"settings":{"enabled":false,"time":"09:00"},"lastDate":null})
}
fn validated(v: &V) -> Result<V> {
    let time = v["time"].as_str().context("请输入提醒时间。")?;
    ensure!(
        v["enabled"].is_boolean()
            && time.len() == 5
            && time.is_ascii()
            && time.as_bytes()[2] == b':'
            && chrono::NaiveTime::parse_from_str(time, "%H:%M")
                .is_ok_and(|t| t.format("%H:%M").to_string() == time)
            && v.get("systemNotification").is_none_or(V::is_boolean),
        "请输入有效的提醒时间。"
    );
    let mut settings = json!({"enabled":v["enabled"],"time":time});
    if v["systemNotification"] == true {
        settings["systemNotification"] = true.into();
    }
    Ok(settings)
}
pub struct Check {
    pub state: V,
    pub changed: bool,
    pub notify: bool,
}

impl Session {
    pub fn reminder(&self, action: &str, value: &V, now: DateTime<Local>) -> Result<Check> {
        self.check()?;
        let mut guard = lock(&self.reminder_summary)?;
        let file = vault::checked_dir(&self.vault.profile, "workspace-task-reminders")?
            .join(format!("{}.json", self.vault.key));
        let mut record = if file.try_exists()? {
            vault::regular(&file)?;
            let stored: V = serde_json::from_slice(&vault::limited(&file, 4096)?)
                .context("提醒配置损坏，已保留原件")?;
            ensure!(stored["version"] == 1, "提醒配置版本不受支持");
            validated(&stored["settings"])?;
            stored
        } else {
            defaults()
        };
        let original = record.clone();
        let date = now.date_naive().to_string();
        let mut summary = if guard["date"] == date {
            guard.clone()
        } else {
            V::Null
        };
        match action {
            "set" => {
                record["settings"] = validated(value)?;
                if record["settings"]["enabled"] != true {
                    record["snoozeUntil"] = V::Null;
                    summary = V::Null
                }
            }
            "dismiss" | "snooze" => {
                if summary["date"] == date && *value == date {
                    if action == "snooze" {
                        record["snoozeUntil"] = json!(now.timestamp_millis() + 900000);
                    }
                    summary = V::Null;
                }
            }
            "tick" | "get" => {}
            _ => bail!("未知任务提醒操作"),
        }
        let pending = record["lastDate"] == date && record["snoozeUntil"].is_i64();
        let due = if pending {
            record["snoozeUntil"].as_i64().unwrap() <= now.timestamp_millis()
        } else {
            record["lastDate"] != date
                && now.format("%H:%M").to_string().as_str()
                    >= record["settings"]["time"].as_str().unwrap()
        };
        let mut notify = false;
        if record["settings"]["enabled"] == true
            && (due || !summary.is_null())
            && matches!(action, "tick" | "set" | "get")
        {
            if let Some([today, over]) = self.deadlines(&date) {
                if today + over == 0 {
                    summary = V::Null
                } else {
                    if summary.is_null() {
                        record["lastDate"] = json!(date);
                        record["snoozeUntil"] = V::Null;
                        notify = record["settings"]["systemNotification"] == true;
                    }
                    summary = json!({"date":date,"dueToday":today,"overdue":over});
                }
            }
        }
        self.check()?;
        if record != original {
            vault::atomic_json(&file, &record)?;
        }
        let changed = *guard != summary || original["settings"] != record["settings"];
        *guard = summary.clone();
        Ok(Check {
            state: json!({"root":self.vault.root,"settings":record["settings"],"summary":summary}),
            notify,
            changed,
        })
    }
}
