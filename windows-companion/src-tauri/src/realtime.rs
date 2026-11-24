//! Native subscription to Floot's existing case invalidation channel.
//! Session cookies stay in Rust; only a short-lived, read-only scoped token reaches WSS.
use crate::engine::{now, Engine};
use futures_util::{SinkExt, StreamExt};
use serde_json::{json, Value};
use std::{sync::Arc, time::Duration};
use tokio::sync::Mutex;
use tokio_tungstenite::{
    tungstenite::{
        handshake::{client::generate_key, derive_accept_key},
        protocol::Role,
        Message,
    },
    WebSocketStream,
};

pub const CASES_CHANNEL: &str = "q:problem-cases";
pub fn case_signal(value: &Value) -> bool {
    value["channel"] == CASES_CHANNEL && value.get("data").is_some()
}
fn token_url(creds: &Value) -> Result<String, String> {
    let token = creds["token"]
        .as_str()
        .filter(|s| !s.is_empty())
        .ok_or("即時同步權杖回應不完整")?;
    let mut url = reqwest::Url::parse(creds["wssEndpoint"].as_str().unwrap_or(""))
        .map_err(|_| "即時同步位址格式錯誤")?;
    if url.scheme() != "wss"
        || url.host_str().is_none()
        || !url.username().is_empty()
        || url.password().is_some()
    {
        return Err("即時同步只接受安全 WSS 連線".into());
    }
    url.query_pairs_mut().append_pair("token", token);
    Ok(url.to_string())
}

async fn connected(
    url: &str,
    engine: &Arc<Mutex<Engine>>,
    scope: &str,
    cookie: &Option<String>,
    changed: &impl Fn(&Engine),
) -> Result<(), String> {
    // Reuse reqwest's proxy and Windows trust-store support for the WSS upgrade.
    // Only the scoped realtime token is sent; never forward the session cookie.
    let http = engine.lock().await.http.clone();
    let mut http_url = reqwest::Url::parse(url).map_err(|_| "即時同步位址格式錯誤")?;
    http_url
        .set_scheme("https")
        .map_err(|_| "即時同步位址格式錯誤")?;
    let key = generate_key();
    let response = http
        .get(http_url)
        .version(reqwest::Version::HTTP_11)
        .header("Connection", "Upgrade")
        .header("Upgrade", "websocket")
        .header("Sec-WebSocket-Version", "13")
        .header("Sec-WebSocket-Key", &key)
        .send()
        .await
        .map_err(|_| "即時同步連線失敗，請確認網路或系統 Proxy")?;
    let expected = derive_accept_key(key.as_bytes());
    if response.status().as_u16() != 101
        || response
            .headers()
            .get("Sec-WebSocket-Accept")
            .and_then(|v| v.to_str().ok())
            != Some(expected.as_str())
    {
        return Err(format!(
            "即時同步交握失敗（HTTP {}）",
            response.status().as_u16()
        ));
    }
    let stream = response
        .upgrade()
        .await
        .map_err(|_| "即時同步升級連線失敗")?;
    let mut socket = WebSocketStream::from_raw_socket(stream, Role::Client, None).await;
    socket
        .send(Message::text(
            json!({"action":"subscribe","channel":CASES_CHANNEL}).to_string(),
        ))
        .await
        .map_err(|_| "即時同步訂閱失敗")?;
    socket
        .send(Message::text(json!({"action":"ping","id":1}).to_string()))
        .await
        .map_err(|_| "即時同步連線失敗")?;
    {
        let mut e = engine.lock().await;
        if e.scope() != scope || e.cookie != *cookie {
            return Ok(());
        }
        e.realtime_connected = true;
        e.realtime_error = None;
        e.next_sync = 0; // Catch every change missed while disconnected, including deletions.
        changed(&e);
    }
    let started = now();
    let mut received = now();
    let mut ping_at = now();
    let mut tick = tokio::time::interval(Duration::from_secs(2));
    loop {
        tokio::select! {
            message = socket.next() => {
                received = now();
                match message {
                    Some(Ok(Message::Text(text))) => {
                        let value: Value = serde_json::from_str(&text).unwrap_or(Value::Null);
                        if value["subscription"]["channel"] == CASES_CHANNEL && value["subscription"]["status"] == "refused" {
                            return Err("後台拒絕案件即時訂閱，已改用定期同步".into());
                        }
                        if case_signal(&value) {
                            let mut e = engine.lock().await;
                            if e.scope() != scope || e.cookie != *cookie { break; }
                            e.next_sync = 0; // Coalesce bursts in the background engine's two-second tick.
                        }
                    }
                    Some(Ok(Message::Ping(bytes))) => { let _ = socket.send(Message::Pong(bytes)).await; }
                    Some(Ok(Message::Close(_))) | Some(Err(_)) | None => return Err("即時連線中斷，正在重新連線".into()),
                    _ => {}
                }
            }
            _ = tick.tick() => {
                {
                    let e = engine.lock().await;
                    if e.mode != "live" || e.user_id.is_none() || e.scope() != scope || e.cookie != *cookie { break; }
                }
                if now() - received > 90_000 { return Err("即時連線未回應，正在重新連線".into()); }
                if now() - started > 50 * 60_000 { break; } // Renew the one-hour token before expiry.
                if now() - ping_at > 30_000 {
                    socket.send(Message::text(json!({"action":"ping","id":now()}).to_string())).await.map_err(|_| "即時同步連線中斷")?;
                    ping_at = now();
                }
            }
        }
    }
    let _ = socket.close(None).await;
    Ok(())
}

pub async fn run(engine: Arc<Mutex<Engine>>, changed: impl Fn(&Engine) + Send + Sync + 'static) {
    let mut delay = 2;
    loop {
        tokio::time::sleep(Duration::from_secs(2)).await;
        let (scope, cookie, url) = {
            let mut e = engine.lock().await;
            if e.mode != "live" || e.user_id.is_none() || e.cookie.is_none() {
                continue;
            }
            let scope = e.scope();
            let creds = e.request("_realtime/token", Some(json!({}))).await;
            let url = creds.and_then(|c| token_url(&c));
            changed(&e); // Token requests can invalidate the login; publish that transition too.
            (scope, e.cookie.clone(), url)
        };
        let result = match url {
            Ok(url) => connected(&url, &engine, &scope, &cookie, &changed).await,
            Err(error) => Err(error),
        };
        {
            let mut e = engine.lock().await;
            if e.scope() == scope && e.cookie == cookie {
                e.realtime_connected = false;
                e.realtime_error = result.err();
                e.next_sync = e.next_sync.min(now() + 30_000);
                changed(&e);
            }
        }
        // Bounded retry; account changes interrupt the wait and never reuse a previous token.
        for _ in 0..delay {
            tokio::time::sleep(Duration::from_secs(1)).await;
            let e = engine.lock().await;
            if e.scope() != scope || e.cookie != cookie {
                delay = 2;
                break;
            }
        }
        delay = (delay * 2).min(60);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn query_events_are_narrow_and_tokens_only_use_wss() {
        assert!(case_signal(
            &json!({"channel":CASES_CHANNEL,"data":{"type":"invalidate"}})
        ));
        assert!(!case_signal(&json!({"channel":"q:other","data":{}})));
        assert!(!case_signal(&json!({"pong":1})));
        assert!(token_url(&json!({"wssEndpoint":"http://localhost","token":"secret"})).is_err());
        let url =
            token_url(&json!({"wssEndpoint":"wss://example.com/socket","token":"a+b"})).unwrap();
        assert!(url.contains("token=a%2Bb"));
    }
}
