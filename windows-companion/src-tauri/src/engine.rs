use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{collections::HashMap, io::Write, path::PathBuf};
pub const ORIGIN: &str = "https://problem-case-desk.floot.app";
#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    pub topmost: bool,
    pub autostart: bool,
    pub notifications: bool,
    pub sound: bool,
    pub paused: bool,
    pub theme: String,
    pub urgent_minutes: Vec<i64>,
    pub min_gap_seconds: i64,
    pub monitor: usize,
    pub expanded: bool,
    pub countdown_cases: HashMap<String, Vec<i64>>,
}
impl Default for Settings {
    fn default() -> Self {
        Self {
            topmost: true,
            autostart: false,
            notifications: true,
            sound: true,
            paused: false,
            theme: "system".into(),
            urgent_minutes: vec![30, 10, 0],
            min_gap_seconds: 10,
            monitor: 0,
            expanded: true,
            countdown_cases: HashMap::new(),
        }
    }
}
#[derive(Serialize, Deserialize, Default)]
#[serde(default)]
pub struct Disk {
    pub settings: Settings,
    pub mock_cases: Vec<Value>,
    pub sent: HashMap<String, i64>,
}
pub struct Engine {
    pub disk: Disk,
    pub path: PathBuf,
    pub cases: Vec<Value>,
    pub mode: String,
    pub user: Option<String>,
    pub cookie: Option<String>,
    pub sync_error: Option<String>,
    pub notification_error: Option<String>,
    pub last_sync: Option<String>,
    pub next_sync: i64,
    pub failures: u32,
    pub last_notice: i64,
    pub http: reqwest::Client,
}
fn ms(v: &Value) -> Option<i64> {
    v.as_str()
        .and_then(|s| DateTime::parse_from_rfc3339(s).ok())
        .map(|d| d.timestamp_millis())
}
pub fn now() -> i64 {
    Utc::now().timestamp_millis()
}
pub fn iso(t: i64) -> String {
    DateTime::<Utc>::from_timestamp_millis(t)
        .unwrap_or_default()
        .to_rfc3339()
}
impl Engine {
    pub fn load(path: PathBuf) -> Self {
        let disk: Disk = std::fs::read(&path)
            .ok()
            .and_then(|s| serde_json::from_slice(&s).ok())
            .unwrap_or_default();
        let cases = disk.mock_cases.clone();
        Self {
            disk,
            path,
            cases,
            mode: "mock".into(),
            user: None,
            cookie: None,
            sync_error: None,
            notification_error: None,
            last_sync: None,
            next_sync: 0,
            failures: 0,
            last_notice: 0,
            http: reqwest::Client::builder()
                .timeout(std::time::Duration::from_secs(20))
                .redirect(reqwest::redirect::Policy::none())
                .build()
                .expect("HTTP client"),
        }
    }
    pub fn save(&mut self) -> Result<(), String> {
        if self.mode == "mock" {
            self.disk.mock_cases = self.cases.clone()
        }
        let mut tmp = tempfile::NamedTempFile::new_in(self.path.parent().ok_or("設定路徑錯誤")?)
            .map_err(|_| "無法建立設定暫存檔")?;
        tmp.write_all(&serde_json::to_vec(&self.disk).map_err(|_| "無法儲存設定")?)
            .map_err(|_| "無法寫入設定")?;
        tmp.as_file().sync_all().map_err(|_| "無法同步設定檔")?;
        tmp.persist(&self.path).map_err(|_| "無法安全儲存設定")?;
        Ok(())
    }
    pub fn snapshot(&self) -> Value {
        json!({"cases":self.cases,"mode":self.mode,"user":self.user,"settings":self.disk.settings,"syncError":self.sync_error,"notificationError":self.notification_error,"lastSync":self.last_sync,"expanded":self.disk.settings.expanded})
    }
    pub fn scope(&self) -> String {
        format!("{}:{}", self.mode, self.user.as_deref().unwrap_or("demo"))
    }
    pub fn ensure_scope(&self, expected: Option<&str>) -> Result<(), String> {
        if expected.is_some_and(|scope| scope != self.scope()) {
            Err("這則操作屬於其他模式或帳號，已取消；請重新開啟案件。".into())
        } else {
            Ok(())
        }
    }
    pub async fn request(&mut self, route: &str, body: Option<Value>) -> Result<Value, String> {
        let url = format!("{ORIGIN}/_api/{route}");
        let mut r = if let Some(b) = body {
            self.http.post(url).json(&json!({"json":b}))
        } else {
            self.http.get(url)
        };
        if let Some(c) = &self.cookie {
            r = r.header("Cookie", c)
        }
        let res = r
            .header("Origin", ORIGIN)
            .send()
            .await
            .map_err(|_| "網路連線失敗，保留最後同步資料")?;
        let status = res.status();
        let cookie = res
            .headers()
            .get_all("set-cookie")
            .iter()
            .filter_map(|v| v.to_str().ok())
            .find(|s| s.starts_with("floot_built_app_session="))
            .map(|s| s.split(';').next().unwrap_or("").to_string());
        let v: Value = res.json().await.map_err(|_| "後台回應格式不符")?;
        let v = v.get("json").cloned().unwrap_or(v);
        if !status.is_success() {
            return Err(if status.as_u16() == 401 {
                "登入已失效，請重新登入".into()
            } else if status.as_u16() == 409 {
                "案件可能重複或已被更新，請重新同步後確認".into()
            } else {
                v.get("error")
                    .or(v.get("message"))
                    .and_then(Value::as_str)
                    .unwrap_or("後台拒絕操作")
                    .to_string()
            });
        }
        if let Some(c) = cookie {
            self.cookie = Some(c);
        }
        Ok(v)
    }
    pub async fn sync(&mut self) -> Result<(), String> {
        if self.mode == "mock" {
            self.last_sync = Some(iso(now()));
            return Ok(());
        }
        let response = if self.user.is_none() {
            match self.request("auth/session", None).await {
                Ok(session) => {
                    self.user = session["user"]["email"].as_str().map(str::to_string);
                    if self.user.is_some() {
                        self.request("cases/list", None).await
                    } else {
                        Err("請重新登入".into())
                    }
                }
                Err(error) => Err(error),
            }
        } else {
            self.request("cases/list", None).await
        };
        match response {
            Ok(v) => {
                let cases = v["cases"].as_array().ok_or("案件格式不符")?;
                self.cases = cases
                    .iter()
                    .map(|c| {
                        let mut c = c.clone();
                        if c.get("deadlineAt").is_none() {
                            c["deadlineAt"] = Value::Null
                        }
                        c
                    })
                    .collect();
                self.last_sync = Some(iso(now()));
                self.sync_error = None;
                self.failures = 0;
                self.next_sync = now() + 45000;
                Ok(())
            }
            Err(e) => {
                if e.contains("登入") {
                    self.user = None;
                }
                self.failures = (self.failures + 1).min(5);
                self.next_sync = now() + (45000_i64 * 2_i64.pow(self.failures)).min(600000);
                self.sync_error = Some(e.clone());
                Err(e)
            }
        }
    }
    pub async fn login(&mut self, email: String, password: String) -> Result<(), String> {
        let previous = self.cookie.take();
        let v = match self
            .request(
                "auth/login_with_password",
                Some(json!({"email":email,"password":password})),
            )
            .await
        {
            Ok(v) => v,
            Err(e) => {
                self.cookie = previous;
                return Err(e);
            }
        };
        if self.cookie.is_none() {
            return Err("登入未取得安全工作階段".into());
        }
        self.disk.mock_cases = self.cases.clone();
        self.cases.clear();
        self.user = Some(v["user"]["email"].as_str().unwrap_or(&email).into());
        self.mode = "live".into();
        self.last_sync = None;
        self.sync_error = None;
        self.save()?;
        self.sync().await
    }
    pub async fn change(&mut self, id: i64, expected: i64, changes: Value) -> Result<(), String> {
        let i = self
            .cases
            .iter()
            .position(|c| c["id"] == id)
            .ok_or("案件不存在")?;
        for field in ["reminderAt", "deadlineAt"] {
            if let Some(v) = changes.get(field) {
                if !v.is_null() && ms(v).is_none() {
                    return Err("時間必須包含時區".into());
                }
            }
        }
        if self.cases[i]["version"] != expected {
            return Err("案件已更新，請重新整理".into());
        }
        if self.mode == "live" {
            if changes.get("deadlineAt").is_some() {
                return Err("網站尚無獨立 deadlineAt 欄位，無法同步期限".into());
            }
            let saved = self
                .request(
                    "cases/update",
                    Some(json!({"id":id,"expectedVersion":expected,"changes":changes,"note":""})),
                )
                .await?;
            if let Some(c) = saved.get("case") {
                let mut c = c.clone();
                c["deadlineAt"] = Value::Null;
                self.cases[i] = c;
            }
            let _ = self.sync().await;
        } else {
            let mut c = self.cases[i].clone();
            let was_done = c["status"] == "completed";
            for (k, v) in changes.as_object().ok_or("修改格式錯誤")? {
                if ![
                    "status",
                    "reminderAt",
                    "reminderEnabled",
                    "deadlineAt",
                    "priority",
                    "nextStep",
                ]
                .contains(&k.as_str())
                {
                    return Err("不可修改此欄位".into());
                }
                c[k] = v.clone()
            }
            if was_done && c["status"] == "completed" {
                return Err("已完成案件不可延後提醒".into());
            }
            if c["status"] == "completed" {
                c["reminderEnabled"] = json!(false)
            }
            c["completedAt"] = if c["status"] == "completed" {
                json!(iso(now()))
            } else {
                Value::Null
            };
            c["version"] = json!(expected + 1);
            c["updatedAt"] = json!(iso(now()));
            let h = json!({"at":iso(now()),"source":"desktop","changes":changes});
            c["history"].as_array_mut().ok_or("歷程格式錯誤")?.push(h);
            let previous = std::mem::replace(&mut self.cases[i], c);
            if let Err(err) = self.save() {
                self.cases[i] = previous;
                self.disk.mock_cases = self.cases.clone();
                return Err(err);
            }
        }
        Ok(())
    }
    pub async fn create(&mut self, mut draft: Value) -> Result<(), String> {
        for field in ["reminderAt", "deadlineAt"] {
            if let Some(v) = draft.get(field) {
                if !v.is_null() && ms(v).is_none() {
                    return Err("時間必須包含時區".into());
                }
            }
        }
        let meaningful = [
            "ticketNumber",
            "paymentNumber",
            "fb",
            "cart",
            "situation",
            "rawLineMessage",
        ]
        .iter()
        .any(|k| draft[k].as_str().is_some_and(|s| !s.trim().is_empty()));
        if !meaningful {
            return Err("請填寫案件內容".into());
        }
        if self.mode == "live" {
            if !draft["deadlineAt"].is_null() {
                return Err("網站尚無 deadlineAt，請先清除截止時間再建立".into());
            }
            draft.as_object_mut().unwrap().remove("deadlineAt");
            draft["allowDuplicate"] = json!(false);
            let saved = self.request("cases/create", Some(draft)).await?;
            if let Some(c) = saved.get("case") {
                let mut c = c.clone();
                c["deadlineAt"] = Value::Null;
                self.cases.push(c);
            }
            let _ = self.sync().await;
        } else {
            if self.cases.iter().any(|c| {
                ["ticketNumber", "paymentNumber"].iter().any(|k| {
                    draft[k]
                        .as_str()
                        .is_some_and(|s| !s.is_empty() && c[k] == draft[k])
                })
            }) {
                return Err("已有相同工單或付款編號，請先查看原案件".into());
            }
            let id = self
                .cases
                .iter()
                .filter_map(|c| c["id"].as_i64())
                .max()
                .unwrap_or(0)
                + 1;
            draft["id"] = json!(id);
            draft["caseCode"] = json!(format!("DEMO-{id:04}"));
            draft["version"] = json!(1);
            draft["createdAt"] = json!(iso(now()));
            draft["updatedAt"] = json!(iso(now()));
            draft["history"] = json!([{ "at":iso(now()),"source":"desktop","action":"created"}]);
            self.cases.push(draft);
            if let Err(err) = self.save() {
                self.cases.pop();
                self.disk.mock_cases = self.cases.clone();
                return Err(err);
            }
        }
        Ok(())
    }
    pub fn due(&self, t: i64) -> Vec<(String, i64, String)> {
        if self.disk.settings.paused || !self.disk.settings.notifications {
            return vec![];
        }
        let mut found = vec![];
        for c in &self.cases {
            if c["status"] == "completed" {
                continue;
            }
            let id = c["id"].as_i64().unwrap_or(0);
            let mut ev = vec![];
            if c["reminderEnabled"] == true {
                if let Some(at) = ms(&c["reminderAt"]) {
                    ev.push((at, "reminder".to_string()))
                }
            }
            if c["priority"] == "high" {
                if let Some(at) = ms(&c["deadlineAt"]) {
                    for m in &self.disk.settings.urgent_minutes {
                        let time = at - m * 60000;
                        if time >= ms(&c["createdAt"]).unwrap_or(t) {
                            ev.push((time, format!("deadline-{m}")))
                        }
                    }
                }
            } // On wake, send only the latest crossed event for this case, never a burst.
            ev.retain(|(at, _)| *at <= t);
            ev.sort_by_key(|e| e.0);
            if let Some((at, kind)) = ev.last() {
                let key = format!(
                    "{}:{}:{id}:{kind}:{at}",
                    self.mode,
                    self.user.as_deref().unwrap_or("demo")
                );
                if !self.disk.sent.contains_key(&key) {
                    let label = match c["caseType"].as_str().unwrap_or("") {
                        "shopping_credit" => "購物金急件",
                        "resend" => "商品補寄",
                        "shipping_status" => "貨況查詢",
                        "exchange" => "換貨",
                        "return" => "退貨",
                        "refund" => "退款",
                        _ => "問題件",
                    };
                    let identifier = ["ticketNumber", "paymentNumber", "caseCode"]
                        .iter()
                        .find_map(|field| c[field].as_str().filter(|value| !value.is_empty()))
                        .unwrap_or("");
                    let detail = if kind == "reminder" {
                        "待辦提醒時間已到".to_string()
                    } else {
                        let remaining = ms(&c["deadlineAt"]).unwrap_or(t) - t;
                        if remaining > 0 {
                            format!("距離回覆期限剩下 {} 分鐘", (remaining + 59999) / 60000)
                        } else {
                            format!("已逾期 {} 分鐘", -remaining / 60000)
                        }
                    };
                    found.push((key, id, format!("{label} · {identifier}\n{detail}")))
                }
            }
        }
        found
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    fn e() -> Engine {
        static COUNTER: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
        Engine::load(std::env::temp_dir().join(format!(
            "pcd-test-{}-{}-{}.json",
            std::process::id(),
            now(),
            COUNTER.fetch_add(1, std::sync::atomic::Ordering::Relaxed)
        )))
    }
    fn c() -> Value {
        json!({"id":1,"status":"pending","priority":"high","reminderEnabled":true,"reminderAt":iso(2000000),"deadlineAt":iso(4000000),"createdAt":iso(0),"paymentNumber":"TEST"})
    }
    #[test]
    fn completed_stops() {
        let mut e = e();
        let mut x = c();
        x["status"] = json!("completed");
        e.cases = vec![x];
        assert!(e.due(5000000).is_empty())
    }
    #[test]
    fn dedup_and_wake_coalesce() {
        let mut e = e();
        e.cases = vec![c()];
        let d = e.due(5000000);
        assert_eq!(d.len(), 1);
        e.disk.sent.insert(d[0].0.clone(), 5000000);
        assert!(e.due(5000001).is_empty())
    }
    #[test]
    fn no_fake_deadline() {
        let mut e = e();
        let mut x = c();
        x["deadlineAt"] = Value::Null;
        x["reminderEnabled"] = json!(false);
        e.cases = vec![x];
        assert!(e.due(5000000).is_empty())
    }
    #[test]
    fn no_past_milestone_burst() {
        let mut e = e();
        let mut x = c();
        x["createdAt"] = json!(iso(3500000));
        x["reminderEnabled"] = json!(false);
        e.cases = vec![x];
        assert!(e.due(3600000).is_empty());
        assert_eq!(e.due(4000000).len(), 1)
    }
    #[test]
    fn normal_reminder() {
        let mut e = e();
        let mut x = c();
        x["priority"] = json!("low");
        e.cases = vec![x];
        assert_eq!(e.due(2000000).len(), 1)
    }
    #[tokio::test]
    async fn snooze_preserves_deadline() {
        let mut e = e();
        let mut x = c();
        x["version"] = json!(1);
        x["history"] = json!([]);
        e.cases = vec![x];
        e.change(1, 1, json!({"reminderAt":iso(9000000)}))
            .await
            .unwrap();
        assert_eq!(e.cases[0]["deadlineAt"], iso(4000000));
        let _ = std::fs::remove_file(e.path);
    }

    #[test]
    fn restart_keeps_dedup_and_settings() {
        let mut e = e();
        let mut x = c();
        x["reminderAt"] = json!(iso(now() - 1000));
        x["deadlineAt"] = Value::Null;
        e.cases = vec![x];
        let d = e.due(now());
        assert_eq!(d.len(), 1);
        e.disk.sent.insert(d[0].0.clone(), now());
        e.disk.settings.topmost = false;
        e.save().unwrap();
        let restored = Engine::load(e.path.clone());
        assert!(restored.due(now()).is_empty());
        assert!(!restored.disk.settings.topmost);
        let _ = std::fs::remove_file(e.path);
    }
    #[tokio::test]
    async fn rejects_stale_version() {
        let mut e = e();
        let mut x = c();
        x["version"] = json!(3);
        e.cases = vec![x];
        assert!(e.change(1, 2, json!({"status":"completed"})).await.is_err());
        assert_eq!(e.cases[0]["status"], "pending");
    }
    #[tokio::test]
    async fn rejects_timezone_less_date() {
        let mut e = e();
        let mut x = c();
        x["version"] = json!(1);
        e.cases = vec![x];
        assert!(e
            .change(1, 1, json!({"reminderAt":"2026-11-24T16:00:00"}))
            .await
            .is_err());
    }

    #[test]
    fn old_open_reminder_claim_survives_save() {
        let mut e = e();
        let mut x = c();
        x["deadlineAt"] = Value::Null;
        x["reminderAt"] = json!(iso(now() - 40 * 86400000));
        e.cases = vec![x];
        let key = e.due(now())[0].0.clone();
        e.disk.sent.insert(key.clone(), now() - 40 * 86400000);
        e.save().unwrap();
        let restored = Engine::load(e.path.clone());
        assert!(restored.disk.sent.contains_key(&key));
        assert!(restored.due(now()).is_empty());
        let _ = std::fs::remove_file(e.path);
    }

    #[tokio::test]
    async fn offline_keeps_cache_and_backs_off() {
        let mut e = e();
        e.mode = "live".into();
        e.user = Some("isolated-test".into());
        e.cases = vec![c()];
        e.http = reqwest::Client::builder()
            .no_proxy()
            .resolve(
                "problem-case-desk.floot.app",
                "127.0.0.1:1".parse().unwrap(),
            )
            .timeout(std::time::Duration::from_millis(300))
            .build()
            .unwrap();
        assert!(e.sync().await.is_err());
        assert_eq!(e.cases.len(), 1);
        assert!(e.sync_error.is_some());
        assert!(e.next_sync > now() + 30000);
        assert_eq!(e.failures, 1);
    }
    #[tokio::test]
    async fn failed_save_does_not_create_success() {
        let mut e = e();
        e.path = e.path.join("missing").join("state.json");
        let result = e
            .create(json!({"situation":"虛構儲存失敗測試","deadlineAt":null,"reminderAt":null}))
            .await;
        assert!(result.is_err());
        assert!(e.cases.is_empty());
    }
    #[test]
    fn stale_demo_and_account_actions_are_rejected() {
        let mut e = e();
        let demo = e.scope();
        e.mode = "live".into();
        e.user = Some("a@example.invalid".into());
        assert!(e.ensure_scope(Some(&demo)).is_err());
        let a = e.scope();
        e.user = Some("b@example.invalid".into());
        assert!(e.ensure_scope(Some(&a)).is_err());
        assert!(e.ensure_scope(Some(&e.scope())).is_ok());
    }

    #[test]
    fn countdown_preferences_migrate_and_persist() {
        let legacy: Settings = serde_json::from_value(json!({"topmost":false})).unwrap();
        assert!(!legacy.topmost);
        assert!(legacy.countdown_cases.is_empty());
        let mut e = e();
        e.cases = vec![c()];
        let profile = e.scope();
        e.disk
            .settings
            .countdown_cases
            .insert(profile.clone(), vec![1, 2]);
        e.disk
            .settings
            .countdown_cases
            .insert("live:other@example.invalid".into(), vec![3]);
        e.save().unwrap();
        let restored = Engine::load(e.path.clone());
        assert_eq!(restored.disk.settings.countdown_cases[&profile], vec![1, 2]);
        assert_eq!(restored.cases.len(), 1);
        let _ = std::fs::remove_file(e.path);
    }
}
