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
    pub window_position: Option<(i32, i32)>,
    pub case_view: String,
    pub flash_enabled: bool,
    pub flash_minutes: i64,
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
            window_position: None,
            case_view: "team".into(),
            flash_enabled: true,
            flash_minutes: 10,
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
    pub user_id: Option<i64>,
    pub role: Option<String>,
    pub last_http_status: Option<u16>,
    pub realtime_connected: bool,
    pub realtime_error: Option<String>,
    #[cfg(test)]
    pub test_origin: Option<String>,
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
            user_id: None,
            role: None,
            last_http_status: None,
            realtime_connected: false,
            realtime_error: None,
            #[cfg(test)]
            test_origin: None,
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
        json!({"cases":self.cases,"mode":self.mode,"user":self.user,"userId":self.user_id,"role":self.role,"realtimeConnected":self.realtime_connected,"realtimeError":self.realtime_error,"settings":self.disk.settings,"syncError":self.sync_error,"notificationError":self.notification_error,"lastSync":self.last_sync,"expanded":self.disk.settings.expanded})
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
        #[cfg(not(test))]
        let origin = ORIGIN;
        #[cfg(test)]
        let origin = self.test_origin.as_deref().unwrap_or(ORIGIN);
        let url = format!("{origin}/_api/{route}");
        self.last_http_status = None;
        let mut r = if let Some(b) = body {
            self.http.post(url).json(&json!({"json":b}))
        } else {
            self.http.get(url)
        };
        if let Some(c) = &self.cookie {
            r = r.header("Cookie", c)
        }
        let res = r
            .header("Origin", origin)
            .header("Cache-Control", "no-cache, no-store")
            .header("X-Client", "desktop")
            .send()
            .await
            .map_err(|_| "網路連線失敗，保留最後同步資料")?;
        let status = res.status();
        self.last_http_status = Some(status.as_u16());
        if status.as_u16() == 401 && self.mode == "live" {
            self.user = None;
            self.user_id = None;
            self.role = None;
            self.cases.clear();
            self.realtime_connected = false;
            self.next_sync = 0;
            self.sync_error = Some("登入已失效，請重新登入；已停止正式案件提醒".into());
        }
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
                v.get("error")
                    .and_then(Value::as_str)
                    .unwrap_or("案件可能重複或已被更新，請重新同步後確認")
                    .to_string()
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
        let response = if self.user.is_none() || self.user_id.is_none() {
            match self.request("auth/session", None).await {
                Ok(session) => {
                    self.accept_user(&session["user"]);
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
        let response = response.and_then(|v| {
            let cases = v["cases"]
                .as_array()
                .ok_or("後台案件回應格式不符，保留最後同步資料")?;
            cases
                .iter()
                .map(Self::normalize_case)
                .collect::<Result<Vec<_>, _>>()
        });
        match response {
            Ok(cases) => {
                // Full authoritative replacement: an empty list removes deleted cases too.
                self.cases = cases;
                self.last_sync = Some(iso(now()));
                self.sync_error = None;
                self.failures = 0;
                self.next_sync = now() + self.sync_interval();
                Ok(())
            }
            Err(e) => {
                self.failures = (self.failures + 1).min(5);
                self.next_sync = now() + (45000_i64 * 2_i64.pow(self.failures)).min(600000);
                self.sync_error = Some(e.clone());
                Err(e)
            }
        }
    }
    pub fn sync_interval(&self) -> i64 {
        if self.realtime_connected {
            15 * 60_000
        } else {
            30_000
        }
    }
    pub fn accept_user(&mut self, user: &Value) {
        self.user = user["email"].as_str().map(str::to_string);
        self.user_id = user["id"].as_i64();
        self.role = user["role"].as_str().map(str::to_string);
    }
    fn normalize_case(c: &Value) -> Result<Value, String> {
        if !c.is_object()
            || c["id"].as_i64().is_none_or(|id| id <= 0)
            || c["version"].as_i64().is_none_or(|v| v <= 0)
            || ![
                "pending",
                "in_progress",
                "waiting_warehouse",
                "waiting_manager",
                "waiting_other",
                "completed",
            ]
            .contains(&c["status"].as_str().unwrap_or(""))
        {
            return Err("後台案件回應格式不符，保留最後同步資料".into());
        }
        let mut c = c.clone();
        c["deadlineAt"] = Value::Null; // Floot currently has no separate deadline column.
        Ok(c)
    }
    async fn write(&mut self, route: &str, body: Value) -> Result<Value, String> {
        match self.request(route, Some(body)).await {
            Ok(saved) => Ok(saved),
            Err(error) => {
                // A rejected write is never retried. Refresh the authoritative state on conflict/deletion.
                if matches!(self.last_http_status, Some(404 | 409)) {
                    let _ = self.sync().await;
                }
                Err(error)
            }
        }
    }
    pub async fn delete(&mut self, id: i64, expected: i64) -> Result<(), String> {
        let index = self
            .cases
            .iter()
            .position(|c| c["id"] == id)
            .ok_or("案件不存在")?;
        if self.cases[index]["version"] != expected {
            return Err("案件已更新，請重新整理後確認再刪除".into());
        }
        if self.mode == "live" {
            let saved = self
                .write("cases/delete", json!({"id":id,"expectedVersion":expected}))
                .await?;
            if saved["deletedId"] != id {
                return Err("後台未確認刪除，請立即同步確認".into());
            }
            self.cases.retain(|c| c["id"] != id);
            let _ = self.sync().await;
        } else {
            let previous = self.cases.remove(index);
            if let Err(error) = self.save() {
                self.cases.insert(index, previous);
                self.disk.mock_cases = self.cases.clone();
                return Err(error);
            }
        }
        Ok(())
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
        if self.mode == "mock" {
            self.disk.mock_cases = self.cases.clone();
        }
        self.cases.clear();
        self.accept_user(&v["user"]);
        if self.user.is_none() || self.user_id.is_none() {
            return Err("後台登入身分回應不完整".into());
        }
        self.mode = "live".into();
        self.realtime_connected = false;
        self.realtime_error = None;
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
                .write(
                    "cases/update",
                    json!({"id":id,"expectedVersion":expected,"changes":changes,"note":""}),
                )
                .await?;
            let c = saved.get("case").ok_or("後台未確認儲存，請立即同步確認")?;
            let c = Self::normalize_case(c)?;
            if c["id"] != id {
                return Err("後台回傳案件不符，請立即同步確認".into());
            }
            self.cases[i] = c;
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
            let saved = self.write("cases/create", draft).await?;
            let c = saved
                .get("case")
                .ok_or("後台未確認建立，請立即同步確認，避免重複新增")?;
            self.cases.push(Self::normalize_case(c)?);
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
            if self.mode == "live"
                && (self.user_id.is_none() || c["ownerUserId"].as_i64() != self.user_id)
            {
                continue;
            }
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
    // Wire-level contract fixture. The production origin cannot be overridden in release builds.
    fn server(
        plan: Vec<(&'static str, u16, Value)>,
    ) -> (String, std::sync::Arc<std::sync::Mutex<Vec<Value>>>) {
        use std::io::{Read, Write};
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let origin = format!("http://{}", listener.local_addr().unwrap());
        let bodies = std::sync::Arc::new(std::sync::Mutex::new(Vec::new()));
        let captured = bodies.clone();
        std::thread::spawn(move || {
            for (route, status, response) in plan {
                let (mut stream, _) = listener.accept().unwrap();
                stream
                    .set_read_timeout(Some(std::time::Duration::from_secs(3)))
                    .unwrap();
                let mut bytes = Vec::new();
                let mut buffer = [0; 4096];
                let header_end = loop {
                    let n = stream.read(&mut buffer).unwrap();
                    assert!(n > 0);
                    bytes.extend_from_slice(&buffer[..n]);
                    if let Some(end) = bytes.windows(4).position(|b| b == b"\r\n\r\n") {
                        break end + 4;
                    }
                };
                let header = String::from_utf8_lossy(&bytes[..header_end]).to_string();
                assert!(header
                    .lines()
                    .next()
                    .unwrap()
                    .contains(&format!("/_api/{route} ")));
                let len: usize = header
                    .lines()
                    .find_map(|l| {
                        l.to_lowercase()
                            .strip_prefix("content-length:")
                            .map(|v| v.trim().parse().unwrap())
                    })
                    .unwrap_or(0);
                while bytes.len() < header_end + len {
                    let n = stream.read(&mut buffer).unwrap();
                    assert!(n > 0);
                    bytes.extend_from_slice(&buffer[..n]);
                }
                captured.lock().unwrap().push(if len > 0 {
                    serde_json::from_slice::<Value>(&bytes[header_end..header_end + len]).unwrap()
                        ["json"]
                        .clone()
                } else {
                    Value::Null
                });
                let body = json!({"json":response}).to_string();
                let cookie = if route == "auth/login_with_password" {
                    "Set-Cookie: floot_built_app_session=fixture; HttpOnly; Secure\r\n"
                } else {
                    ""
                };
                write!(stream, "HTTP/1.1 {status} Response\r\nContent-Type: application/json\r\n{cookie}Content-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len()).unwrap();
            }
        });
        (origin, bodies)
    }
    fn live(origin: String) -> Engine {
        let mut e = e();
        e.mode = "live".into();
        e.accept_user(&json!({"email":"qa@example.invalid","id":7,"role":"user"}));
        e.cookie = Some("floot_built_app_session=fixture".into());
        e.test_origin = Some(origin);
        e
    }
    fn live_case() -> Value {
        let mut c = c();
        c["version"] = json!(1);
        c["ownerUserId"] = json!(7);
        c["history"] = json!([]);
        c
    }
    #[tokio::test]
    async fn live_status_write_uses_server_ack_and_expected_version() {
        let mut saved = live_case();
        saved["version"] = json!(2);
        saved["status"] = json!("in_progress");
        let (origin, bodies) = server(vec![
            ("cases/update", 200, json!({"case":saved})),
            ("cases/list", 200, json!({"cases":[saved]})),
        ]);
        let mut e = live(origin);
        e.cases = vec![live_case()];
        e.change(1, 1, json!({"status":"in_progress"}))
            .await
            .unwrap();
        assert_eq!(e.cases[0]["status"], "in_progress");
        assert_eq!(e.cases[0]["version"], 2);
        assert_eq!(bodies.lock().unwrap()[0]["expectedVersion"], 1);
    }
    #[tokio::test]
    async fn live_conflict_refreshes_without_retrying_the_write() {
        let mut saved = live_case();
        saved["version"] = json!(3);
        saved["status"] = json!("waiting_manager");
        let (origin, bodies) = server(vec![
            ("cases/update", 409, json!({"error":"VERSION_CONFLICT"})),
            ("cases/list", 200, json!({"cases":[saved]})),
        ]);
        let mut e = live(origin);
        e.cases = vec![live_case()];
        assert!(e.change(1, 1, json!({"status":"completed"})).await.is_err());
        assert_eq!(e.cases[0]["status"], "waiting_manager");
        assert_eq!(bodies.lock().unwrap().len(), 2);
    }
    #[tokio::test]
    async fn backend_delete_empty_snapshot_removes_local_case_and_notifications() {
        let (origin, _) = server(vec![("cases/list", 200, json!({"cases":[]}))]);
        let mut e = live(origin);
        e.cases = vec![live_case()];
        assert!(!e.due(5000000).is_empty());
        e.sync().await.unwrap();
        assert!(e.cases.is_empty());
        assert!(e.due(5000000).is_empty());
    }
    #[tokio::test]
    async fn desktop_delete_requires_server_confirmation() {
        let (origin, bodies) = server(vec![
            ("cases/delete", 200, json!({"deletedId":1})),
            ("cases/list", 200, json!({"cases":[]})),
        ]);
        let mut e = live(origin);
        e.cases = vec![live_case()];
        e.delete(1, 1).await.unwrap();
        assert!(e.cases.is_empty());
        assert_eq!(
            bodies.lock().unwrap()[0],
            json!({"id":1,"expectedVersion":1})
        );
    }
    #[tokio::test]
    async fn forbidden_delete_keeps_the_case() {
        let (origin, _) = server(vec![(
            "cases/delete",
            403,
            json!({"error":"只有負責人或管理員可刪除"}),
        )]);
        let mut e = live(origin);
        e.cases = vec![live_case()];
        assert!(e.delete(1, 1).await.is_err());
        assert_eq!(e.cases.len(), 1);
    }
    #[tokio::test]
    async fn expired_session_clears_live_cases_and_enables_relogin() {
        let (origin, _) = server(vec![("cases/update", 401, json!({"error":"請先登入"}))]);
        let mut e = live(origin);
        e.cases = vec![live_case()];
        assert!(e.change(1, 1, json!({"status":"completed"})).await.is_err());
        assert!(e.user.is_none());
        assert!(e.user_id.is_none());
        assert!(e.cases.is_empty());
        assert!(e.due(5000000).is_empty());
        assert!(e.sync_error.is_some());
    }
    #[tokio::test]
    async fn malformed_snapshot_keeps_cache_and_sets_visible_error() {
        let (origin, _) = server(vec![("cases/list", 200, json!({"cases":[{"id":1}]}))]);
        let mut e = live(origin);
        e.cases = vec![live_case()];
        assert!(e.sync().await.is_err());
        assert_eq!(e.cases[0]["version"], 1);
        assert!(e.sync_error.is_some());
    }
    #[tokio::test]
    async fn unconfirmed_status_write_cannot_report_success() {
        let (origin, _) = server(vec![("cases/update", 200, json!({"ok":true}))]);
        let mut e = live(origin);
        e.cases = vec![live_case()];
        assert!(e.change(1, 1, json!({"status":"completed"})).await.is_err());
        assert_eq!(e.cases[0]["status"], "pending");
    }
    #[tokio::test]
    async fn acknowledged_write_survives_failed_followup_refresh() {
        let mut saved = live_case();
        saved["version"] = json!(2);
        saved["status"] = json!("completed");
        let (origin, _) = server(vec![
            ("cases/update", 200, json!({"case":saved})),
            ("cases/list", 503, json!({"error":"offline"})),
        ]);
        let mut e = live(origin);
        e.cases = vec![live_case()];
        e.change(1, 1, json!({"status":"completed"})).await.unwrap();
        assert_eq!(e.cases[0]["status"], "completed");
        assert!(e.sync_error.is_some());
    }
    #[test]
    fn team_reminders_only_belong_to_the_assigned_operator() {
        let mut e = live("http://127.0.0.1".into());
        let mut other = live_case();
        other["ownerUserId"] = json!(8);
        e.cases = vec![other];
        assert!(e.due(5000000).is_empty());
        e.cases[0]["ownerUserId"] = json!(7);
        assert_eq!(e.due(5000000).len(), 1);
    }
    #[tokio::test]
    async fn mock_delete_rolls_back_if_persistence_fails() {
        let mut e = e();
        e.cases = vec![live_case()];
        e.path = e.path.join("missing/state.json");
        assert!(e.delete(1, 1).await.is_err());
        assert_eq!(e.cases.len(), 1);
    }
    /// Run only against a scratch Floot database: never accepts the production host.
    #[tokio::test]
    #[ignore = "requires a schema-only Floot scratch branch and ephemeral QA credentials"]
    async fn scratch_backend_sync_smoke() {
        let origin = std::env::var("PCD_QA_ORIGIN").expect("scratch API origin required");
        let url = reqwest::Url::parse(&origin).unwrap();
        assert!(
            url.scheme() == "https" && url.host_str().unwrap_or("").ends_with(".sandbox.floot.app")
        );
        let password = std::env::var("PCD_QA_PASSWORD").expect("ephemeral QA password required");
        let email = format!("sync-qa-{}@example.com", now());
        let mut initial = e();
        initial.test_origin = Some(origin.clone());
        let registered = initial
            .request(
                "auth/register_with_password",
                Some(json!({"email":email,"password":password,"displayName":"虛構同步驗證"})),
            )
            .await
            .unwrap();
        assert!(registered["user"]["id"].as_i64().is_some());
        let shared = std::sync::Arc::new(tokio::sync::Mutex::new(initial));
        let mut created = None;
        let result: Result<(), String> = async {
            let mut e=shared.lock().await;
            e.login(email.clone(),password.clone()).await?;
            let user_id=e.user_id.ok_or("missing identity")?;
            let draft=|suffix: &str| json!({"templateType":"problem","ticketNumber":format!("SYNC-QA-{suffix}-{}",now()),"paymentNumber":"","fb":"虛構同步測試","cart":"","channel":"LINE","caseType":"other","priority":"low","amount":null,"desiredReplyText":"","situation":"排錯專用虛構案件，測試後立即刪除。","status":"pending","deadlineAt":null,"reminderAt":null,"reminderEnabled":false,"rawLineMessage":"","notes":"","nextStep":""});
            e.create(draft("STATUS")).await?;
            let case=e.cases.iter().find(|c|c["ownerUserId"]==user_id && c["fb"]=="虛構同步測試").ok_or("created case missing")?.clone();
            let id=case["id"].as_i64().unwrap(); created=Some(id);
            e.change(id,case["version"].as_i64().unwrap(),json!({"status":"in_progress"})).await?;
            let server=e.request("cases/list",None).await?;
            let web_case=server["cases"].as_array().unwrap().iter().find(|c|c["id"]==id).ok_or("server case missing")?.clone();
            if web_case["status"]!="in_progress" { return Err("desktop status did not reach backend".into()); }
            // Two HTTP clients, sharing an app login but using independent state, mimic web and native.
            let mut web=live(origin); web.cookie=e.cookie.clone();
            drop(e);
            struct AbortTask(tokio::task::JoinHandle<()>);
            impl Drop for AbortTask { fn drop(&mut self) { self.0.abort(); } }
            let _task=AbortTask(tokio::spawn(crate::realtime::run(shared.clone(), |_| {})));
            for _ in 0..30 {
                if shared.lock().await.realtime_connected { break; }
                tokio::time::sleep(std::time::Duration::from_secs(1)).await;
            }
            let is_connected = shared.lock().await.realtime_connected;
            if !is_connected {
                let reason = shared.lock().await.realtime_error.clone();
                return Err(format!("native WSS did not connect: {reason:?}"));
            }
            shared.lock().await.next_sync=i64::MAX;
            web.request("cases/update",Some(json!({"id":id,"expectedVersion":web_case["version"],"changes":{"status":"waiting_manager"},"note":"虛構跨端狀態測試"}))).await?;
            for _ in 0..20 {
                if shared.lock().await.next_sync==0 { break; }
                tokio::time::sleep(std::time::Duration::from_millis(500)).await;
            }
            if shared.lock().await.next_sync!=0 { return Err("web update did not signal native subscription".into()); }
            { let mut e=shared.lock().await; e.sync().await?; if e.cases.iter().find(|c|c["id"]==id).unwrap()["status"]!="waiting_manager" { return Err("web status did not reach desktop".into()); } e.next_sync=i64::MAX; }
            // A stale delete must preserve the colleague's newer status.
            if web.request("cases/delete",Some(json!({"id":id,"expectedVersion":web_case["version"]}))).await.is_ok() { return Err("stale delete unexpectedly succeeded".into()); }
            if web.last_http_status!=Some(409) { return Err("stale deletion did not return 409".into()); }
            web.request("cases/delete",Some(json!({"id":id}))).await?;
            for _ in 0..20 {
                if shared.lock().await.next_sync==0 { break; }
                tokio::time::sleep(std::time::Duration::from_millis(500)).await;
            }
            if shared.lock().await.next_sync!=0 { return Err("web deletion did not signal desktop".into()); }
            let mut e=shared.lock().await; e.sync().await?;
            if e.cases.iter().any(|c|c["id"]==id) { return Err("deleted case survived native sync".into()); }
            created=None;
            e.create(draft("DELETE")).await?;
            let case=e.cases.iter().find(|c|c["ownerUserId"]==user_id && c["fb"]=="虛構同步測試").unwrap().clone();
            let id=case["id"].as_i64().unwrap(); created=Some(id);
            e.delete(id,case["version"].as_i64().unwrap()).await?;
            if e.request("cases/list",None).await?["cases"].as_array().unwrap().iter().any(|c|c["id"]==id) { return Err("desktop deletion did not reach backend".into()); }
            created=None;
            web.request("auth/logout",Some(json!({}))).await?;
            if e.sync().await.is_ok() || e.user.is_some() || !e.cases.is_empty() { return Err("expired session retained live data".into()); }
            e.login(email,password).await?;
            println!("SCRATCH_LIVE_CHECKS=9: login, desktop status -> backend, native WSS, web status -> desktop, stale delete conflict, web delete -> desktop, desktop delete -> backend, expired session clearing, relogin");
            Ok(())
        }.await;
        let mut e = shared.lock().await;
        if let Some(id) = created {
            let _ = e.request("cases/delete", Some(json!({"id":id}))).await;
        }
        let _ = e.request("auth/logout", Some(json!({}))).await;
        let _ = std::fs::remove_file(&e.path);
        result.unwrap();
    }
}
