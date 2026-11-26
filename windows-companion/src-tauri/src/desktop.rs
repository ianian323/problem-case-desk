use crate::engine::{iso, now, Engine, Settings, ORIGIN};
use serde_json::{json, Value};
use std::sync::Arc;
use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    Emitter, Manager,
};
use tauri_plugin_autostart::ManagerExt;
const APP_ID: &str = "com.problem-case.companion";
pub struct Shared(pub Arc<tokio::sync::Mutex<Engine>>);
fn publish(app: &tauri::AppHandle, e: &Engine) {
    let _ = app.emit("snapshot", e.snapshot());
}
#[cfg(windows)]
fn credential() -> Result<keyring::Entry, String> {
    keyring::Entry::new(APP_ID, "floot-session").map_err(|_| "無法開啟 Windows 認證管理員".into())
}
#[cfg(windows)]
fn remember(cookie: &str) -> Result<(), String> {
    credential()?
        .set_password(cookie)
        .map_err(|_| "無法安全儲存工作階段；本次登入不會保存".into())
}
#[cfg(not(windows))]
fn remember(_: &str) -> Result<(), String> {
    Ok(())
}
#[cfg(windows)]
fn forget() {
    if let Ok(e) = credential() {
        let _ = e.delete_credential();
    }
}
#[cfg(not(windows))]
fn forget() {}
fn open_web(id: Option<i64>) -> Result<(), String> {
    let url = id
        .map(|n| format!("{ORIGIN}/cases?id={n}"))
        .unwrap_or(ORIGIN.into());
    open::that(url).map_err(|_| "無法開啟瀏覽器".into())
}
fn dock(
    app: &tauri::AppHandle,
    expanded: bool,
    monitor_index: usize,
    position: Option<(i32, i32)>,
) -> Result<(), String> {
    let w = app.get_webview_window("main").ok_or("找不到視窗")?;
    let monitors = w.available_monitors().map_err(|_| "無法讀取螢幕")?;
    let chosen = position
        .and_then(|(x, y)| {
            monitors.iter().position(|m| {
                x >= m.position().x
                    && y >= m.position().y
                    && x < m.position().x + m.size().width as i32
                    && y < m.position().y + m.size().height as i32
            })
        })
        .unwrap_or(monitor_index);
    let m = monitors
        .get(chosen)
        .or_else(|| monitors.first())
        .ok_or("找不到螢幕")?;
    let scale = m.scale_factor();
    let (mut left, mut top, mut right, mut bottom) = (
        m.position().x,
        m.position().y,
        m.position().x + m.size().width as i32,
        m.position().y + m.size().height as i32,
    );
    #[cfg(windows)]
    {
        use windows::Win32::{
            Foundation::POINT,
            Graphics::Gdi::{
                GetMonitorInfoW, MonitorFromPoint, MONITORINFO, MONITOR_DEFAULTTONEAREST,
            },
        };
        let mut info = MONITORINFO {
            cbSize: std::mem::size_of::<MONITORINFO>() as u32,
            ..Default::default()
        };
        unsafe {
            let mon = MonitorFromPoint(
                POINT {
                    x: left + 1,
                    y: top + 1,
                },
                MONITOR_DEFAULTTONEAREST,
            );
            if GetMonitorInfoW(mon, &mut info).as_bool() {
                left = info.rcWork.left;
                top = info.rcWork.top;
                right = info.rcWork.right;
                bottom = info.rcWork.bottom;
            }
        }
    }
    let width = if expanded {
        (408.0 * scale) as u32
    } else {
        (52.0 * scale) as u32
    }
    .min((right - left).max(1) as u32);
    let height = if expanded {
        ((780.0 * scale) as u32).min(((bottom - top) as f64 - 24.0 * scale).max(64.0) as u32)
    } else {
        (84.0 * scale) as u32
    };
    let y = if expanded {
        top + (12.0 * scale) as i32
    } else {
        top + (bottom - top - height as i32) / 2
    };
    let (anchor_x, anchor_y) = position
        .map(|(x, y)| {
            (
                x.clamp(left, (right - width as i32).max(left)),
                y.clamp(top, (bottom - height as i32).max(top)),
            )
        })
        .unwrap_or((right - width as i32, y));
    let old = w.outer_size().map_err(|_| "無法取得視窗大小")?;
    for i in 1..=10 {
        let t = i as f64 / 10.0;
        let ease = 1.0 - (1.0 - t).powi(3);
        let wi = (old.width as f64 + (width as f64 - old.width as f64) * ease) as u32;
        w.set_size(tauri::PhysicalSize::new(wi, height))
            .map_err(|_| "無法調整視窗")?;
        w.set_position(tauri::PhysicalPosition::new(anchor_x, anchor_y))
            .map_err(|_| "無法定位視窗")?;
        std::thread::sleep(std::time::Duration::from_millis(12));
    }
    w.show().map_err(|_| "無法顯示視窗")?;
    if expanded {
        let _ = w.set_focus();
    }
    Ok(())
}
#[cfg(windows)]
fn notify(
    app: &tauri::AppHandle,
    id: i64,
    title: &str,
    body: &str,
    sound: bool,
    scope: String,
) -> Result<(), String> {
    use windows::Win32::System::WinRT::{RoInitialize, RoUninitialize, RO_INIT_MULTITHREADED};
    use windows::{
        core::{Interface, HSTRING},
        Data::Xml::Dom::XmlDocument,
        Foundation::TypedEventHandler,
        UI::Notifications::{ToastActivatedEventArgs, ToastNotification, ToastNotificationManager},
    };
    struct ComGuard(bool);
    impl Drop for ComGuard {
        fn drop(&mut self) {
            if self.0 {
                unsafe {
                    RoUninitialize();
                }
            }
        }
    }
    let _com = ComGuard(unsafe { RoInitialize(RO_INIT_MULTITHREADED) }.is_ok());
    fn esc(s: &str) -> String {
        s.replace('&', "&amp;")
            .replace('<', "&lt;")
            .replace('>', "&gt;")
            .replace('"', "&quot;")
            .replace('\'', "&apos;")
    }
    let xml=format!("<toast launch=\"open:{id}\"><visual><binding template=\"ToastGeneric\"><text>{}</text><text>{}</text></binding></visual><actions><action content=\"查看案件\" arguments=\"open:{id}\" activationType=\"foreground\"/><action content=\"延後 10 分\" arguments=\"snooze:{id}:10\" activationType=\"foreground\"/><action content=\"延後 30 分\" arguments=\"snooze:{id}:30\" activationType=\"foreground\"/><action content=\"延後 1 小時\" arguments=\"snooze:{id}:60\" activationType=\"foreground\"/><action content=\"自訂提醒\" arguments=\"custom:{id}\" activationType=\"foreground\"/></actions>{}</toast>",esc(title),esc(body),if sound{""}else{"<audio silent=\"true\"/>"});
    let doc = XmlDocument::new().map_err(|_| "通知 XML 初始化失敗")?;
    doc.LoadXml(&HSTRING::from(xml))
        .map_err(|_| "通知格式錯誤")?;
    let toast =
        ToastNotification::CreateToastNotification(&doc).map_err(|_| "無法建立 Windows 通知")?;
    let handle = app.clone();
    toast
        .Activated(&TypedEventHandler::new(
            move |_, args: windows::core::Ref<'_, windows::core::IInspectable>| {
                if let Some(args) = args.as_ref() {
                    if let Ok(a) = args.cast::<ToastActivatedEventArgs>() {
                        if let Ok(arg) = a.Arguments() {
                            let parts: Vec<String> =
                                arg.to_string().split(':').map(str::to_string).collect();
                            let app = handle.clone();
                            let scope=scope.clone();
                            tauri::async_runtime::spawn(async move {
                                let id = parts
                                    .get(1)
                                    .and_then(|x| x.parse::<i64>().ok())
                                    .unwrap_or(0);
                                let op = parts.first().map(String::as_str).unwrap_or("open");
                                if op == "snooze" {
                                    let n = parts
                                        .get(2)
                                        .and_then(|x| x.parse::<i64>().ok())
                                        .unwrap_or(30);
                                    if let Err(error) =
                                        perform(&app, "snooze", json!({"id":id,"minutes":n,"_scope":scope})).await
                                    {
                                        let _ = app.emit("action-error", error);
                                        let _ = perform(&app, "expand", Value::Null).await;
                                    }
                                } else {
                                    match perform(&app,"expand",json!({"_scope":scope})).await {
                                        Ok(_)=>{let _=app.emit("select-case",json!({"id":id,"custom":op=="custom","scope":scope}));},
                                        Err(error)=>{let _=app.emit("action-error",error);let _=perform(&app,"expand",Value::Null).await;}
                                    }
                                }
                            });
                        }
                    }
                }
                Ok(())
            },
        ))
        .map_err(|_| "通知動作註冊失敗")?;
    let notifier = ToastNotificationManager::CreateToastNotifierWithId(&HSTRING::from(APP_ID))
        .map_err(|_| "Windows 通知服務無法使用")?;
    notifier.Show(&toast).map_err(|error| {
        format!(
            "Windows 拒絕顯示通知；請檢查通知設定（HRESULT {:#010X}）",
            error.code().0
        )
    })?;
    static TOASTS: std::sync::OnceLock<std::sync::Mutex<Vec<(i64, ToastNotification)>>> =
        std::sync::OnceLock::new();
    if let Ok(mut toasts) = TOASTS
        .get_or_init(|| std::sync::Mutex::new(Vec::new()))
        .lock()
    {
        toasts.retain(|(at, _)| *at > now() - 86400000);
        toasts.push((now(), toast));
    }
    Ok(())
}
#[cfg(not(windows))]
fn notify(
    _: &tauri::AppHandle,
    _: i64,
    _: &str,
    _: &str,
    _: bool,
    _: String,
) -> Result<(), String> {
    Err("Windows 原生通知僅在 Windows 安裝版可用".into())
}
async fn perform(app: &tauri::AppHandle, op: &str, mut p: Value) -> Result<Value, String> {
    let state = app.state::<Shared>();
    let mut e = state.0.lock().await;
    e.ensure_scope(p["_scope"].as_str())?;
    if let Some(object) = p.as_object_mut() {
        object.remove("_scope");
    }
    match op {
        "snapshot" => {}
        "drag" => {
            app.get_webview_window("main")
                .ok_or("找不到視窗")?
                .start_dragging()
                .map_err(|_| "無法拖曳視窗")?;
        }
        "expand" | "collapse" => {
            let expanded = op == "expand";
            e.disk.settings.expanded = expanded;
            e.next_sync = e.next_sync.min(now() + e.sync_interval());
            publish(app, &e);
            dock(
                app,
                expanded,
                e.disk.settings.monitor,
                e.disk.settings.window_position,
            )?;
            e.save()?;
            if expanded {
                let _ = e.sync().await;
            }
        }
        "hide" => {
            app.get_webview_window("main")
                .ok_or("找不到視窗")?
                .hide()
                .map_err(|_| "無法隱藏視窗")?;
        }
        "open-web" => {
            open_web(if e.mode == "live" {
                p["id"].as_i64()
            } else {
                None
            })?;
        }
        "sync" => {
            e.next_sync = 0;
            e.sync().await?;
        }
        "login" => {
            e.login(
                p["email"].as_str().unwrap_or("").into(),
                p["password"].as_str().unwrap_or("").into(),
            )
            .await?;
            if let Some(c) = &e.cookie {
                remember(c)?;
            }
        }
        "logout" => {
            if e.mode == "live" {
                let _ = e.request("auth/logout", Some(json!({}))).await;
            }
            forget();
            e.cookie = None;
            e.user = None;
            e.user_id = None;
            e.role = None;
            e.realtime_connected = false;
            e.realtime_error = None;
            e.mode = "mock".into();
            e.cases = e.disk.mock_cases.clone();
            e.last_sync = None;
            e.sync_error = None;
            e.save()?;
        }
        "create" => {
            e.create(p).await?;
        }
        "change" => {
            e.change(
                p["id"].as_i64().ok_or("缺少案件 ID")?,
                p["version"].as_i64().ok_or("缺少版本")?,
                p["changes"].clone(),
            )
            .await?;
        }
        "delete" => {
            e.delete(
                p["id"].as_i64().ok_or("缺少案件 ID")?,
                p["version"].as_i64().ok_or("缺少版本")?,
            )
            .await?;
        }
        "snooze" => {
            let id = p["id"].as_i64().ok_or("缺少案件 ID")?;
            let c = e.cases.iter().find(|c| c["id"] == id).ok_or("找不到案件")?;
            let version = c["version"].as_i64().ok_or("缺少版本")?;
            let minutes = p["minutes"].as_i64().ok_or("缺少延後時間")?;
            if !(1..=1440).contains(&minutes) {
                return Err("延後時間超出範圍".into());
            }
            if c["status"] == "completed" {
                return Err("已完成案件不可延後提醒".into());
            }
            e.change(
                id,
                version,
                json!({"reminderAt":iso(now()+minutes*60000),"reminderEnabled":true}),
            )
            .await?;
        }
        "pause" => {
            e.disk.settings.paused = !e.disk.settings.paused;
            e.save()?;
        }
        "settings" => {
            let s: Settings = serde_json::from_value(p).map_err(|_| "設定格式不符")?;
            if !(1..=1440).contains(&s.flash_minutes)
                || !["team", "personal"].contains(&s.case_view.as_str())
                || s.urgent_minutes.len() > 6
                || s.urgent_minutes.iter().any(|m| *m < 0 || *m > 1440)
                || s.min_gap_seconds < 5
                || s.min_gap_seconds > 3600
                || s.countdown_cases.len() > 100
                || s.countdown_cases
                    .values()
                    .any(|ids| ids.len() > 10000 || ids.iter().any(|id| *id <= 0))
            {
                return Err("提醒設定超出範圍".into());
            }
            if s.autostart != e.disk.settings.autostart {
                if s.autostart {
                    app.autolaunch().enable()
                } else {
                    app.autolaunch().disable()
                }
                .map_err(|_| "無法設定開機啟動")?;
            }
            app.get_webview_window("main")
                .ok_or("找不到視窗")?
                .set_always_on_top(s.topmost)
                .map_err(|_| "無法設定置頂")?;
            let reposition = s.monitor != e.disk.settings.monitor;
            e.disk.settings = s;
            e.save()?;
            if reposition {
                dock(app, e.disk.settings.expanded, e.disk.settings.monitor, None)?;
            }
        }
        "test-notification" => {
            notify(
                app,
                0,
                "問題件工作助手",
                "桌面通知測試。收合或隱藏至系統匣後仍會提醒。",
                e.disk.settings.sound,
                e.scope(),
            )?;
        }
        "sample" => {
            if e.mode != "mock" {
                return Err("示範資料只允許在示範模式建立".into());
            }
            let mut c = json!({"templateType":"shopping_credit","ticketNumber":"","paymentNumber":format!("DEMO-{}",now()),"fb":"示範顧客","cart":"示範直播場次","channel":"LINE","caseType":"shopping_credit","priority":"high","amount":500,"desiredReplyText":"","situation":"這是虛構測試案件，請確認購物金處理進度。","status":"pending","deadlineAt":iso(now()+25*60000),"reminderAt":iso(now()+60000),"reminderEnabled":true,"rawLineMessage":"","notes":"","nextStep":"確認處理進度"});
            e.create(c.take()).await?;
        }
        "diagnostics" => {
            let w = app.get_webview_window("main").ok_or("找不到視窗")?;
            let size = w.outer_size().map_err(|_| "無法讀取視窗")?;
            return Ok(
                json!({"position":w.outer_position().ok().map(|p|[p.x,p.y]),"width":size.width,"height":size.height,"visible":w.is_visible().unwrap_or(false),"topmost":w.is_always_on_top().unwrap_or(false),"sentCount":e.disk.sent.len(),"autostart":app.autolaunch().is_enabled().unwrap_or(false),"notificationError":e.notification_error}),
            );
        }
        "monitors" => {
            let w = app.get_webview_window("main").ok_or("找不到視窗")?;
            return Ok(json!(w
                .available_monitors()
                .map_err(|_| "無法讀取螢幕")?
                .iter()
                .enumerate()
                .map(|(i, m)| json!({"index":i,"name":m.name()}))
                .collect::<Vec<_>>()));
        }
        _ => return Err("不支援的操作".into()),
    }
    publish(app, &e);
    Ok(e.snapshot())
}
#[tauri::command]
async fn act(app: tauri::AppHandle, op: String, payload: Option<Value>) -> Result<Value, String> {
    let r = perform(&app, &op, payload.unwrap_or(Value::Null)).await;
    if r.is_err() {
        let state = app.state::<Shared>();
        let e = state.0.lock().await;
        publish(&app, &e);
    }
    r
}
pub fn run() {
    let mut context = tauri::generate_context!();
    // Explicit opt-in for local installed-build automation. Normal launches have no debug port.
    #[cfg(windows)]
    if std::env::var("PCD_TEST_WEBVIEW_PORT").as_deref() == Ok("9222") {
        context.config_mut().app.windows[0].additional_browser_args =
            Some("--remote-debugging-port=9222".into());
    }
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            let a = app.clone();
            tauri::async_runtime::spawn(async move {
                let _ = perform(&a, "expand", Value::Null).await;
            });
        }))
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(
            tauri_plugin_autostart::Builder::new()
                .app_name("問題件懸浮提醒助手")
                .build(),
        )
        .invoke_handler(tauri::generate_handler![act])
        .setup(|app| {
            let dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&dir)?;
            let mut engine = Engine::load(dir.join("companion-v1.json"));
            #[cfg(windows)]
            {
                use winreg::{enums::HKEY_CURRENT_USER, RegKey};
                if let Ok((key, _)) = RegKey::predef(HKEY_CURRENT_USER)
                    .create_subkey(format!("Software\\Classes\\AppUserModelId\\{APP_ID}"))
                {
                    let _ = key.set_value("DisplayName", &"問題件懸浮提醒助手");
                }
                if let Ok(entry) = credential() {
                    if let Ok(c) = entry.get_password() {
                        engine.cookie = Some(c);
                        engine.mode = "live".into();
                        engine.cases.clear();
                    }
                }
            }
            engine.disk.settings.autostart = app.autolaunch().is_enabled().unwrap_or(false);
            let top = engine.disk.settings.topmost;
            app.manage(Shared(Arc::new(tokio::sync::Mutex::new(engine))));
            let w = app.get_webview_window("main").unwrap();
            w.set_always_on_top(top)?;
            w.on_window_event({
                let w = w.clone();
                let handle = app.handle().clone();
                let sequence = Arc::new(std::sync::atomic::AtomicU64::new(0));
                move |ev| {
                    if let tauri::WindowEvent::Moved(_) = ev {
                        use std::sync::atomic::Ordering;
                        let serial = sequence.fetch_add(1, Ordering::SeqCst) + 1;
                        let sequence = sequence.clone();
                        let app = handle.clone();
                        let window = w.clone();
                        tauri::async_runtime::spawn(async move {
                            tokio::time::sleep(std::time::Duration::from_millis(300)).await;
                            if sequence.load(Ordering::SeqCst) != serial {
                                return;
                            }
                            if let Ok(p) = window.outer_position() {
                                let shared = app.state::<Shared>();
                                let mut e = shared.0.lock().await;
                                if sequence.load(Ordering::SeqCst) != serial {
                                    return;
                                }
                                e.disk.settings.window_position = Some((p.x, p.y));
                                if let Err(error) = e.save() {
                                    let _ = app.emit("action-error", error);
                                }
                                publish(&app, &e);
                            }
                        });
                    }
                    if let tauri::WindowEvent::CloseRequested { api, .. } = ev {
                        api.prevent_close();
                        let _ = w.hide();
                    }
                }
            });
            let items = [
                ("expand", "展開問題件助手"),
                ("collapse", "收合問題件助手"),
                ("open-web", "開啟完整後台"),
                ("pause", "暫停／恢復提醒"),
                ("settings", "設定"),
                ("quit", "結束程式"),
            ]
            .iter()
            .map(|(id, title)| MenuItem::with_id(app, *id, *title, true, None::<&str>))
            .collect::<Result<Vec<_>, _>>()?;
            let menu = Menu::new(app)?;
            for item in &items {
                menu.append(item)?;
            }
            TrayIconBuilder::new()
                .icon(app.default_window_icon().unwrap().clone())
                .tooltip("問題件懸浮提醒助手")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| {
                    let id = event.id.as_ref().to_string();
                    if id == "quit" {
                        app.exit(0);
                        return;
                    }
                    let a = app.clone();
                    tauri::async_runtime::spawn(async move {
                        if id == "settings" {
                            let _ = perform(&a, "expand", Value::Null).await;
                            let _ = a.emit("show-settings", ());
                        } else {
                            let _ = perform(&a, &id, Value::Null).await;
                        }
                    });
                })
                .on_tray_icon_event(|tray, event| {
                    if matches!(
                        event,
                        TrayIconEvent::Click {
                            button: MouseButton::Left,
                            button_state: MouseButtonState::Up,
                            ..
                        }
                    ) {
                        let a = tray.app_handle().clone();
                        tauri::async_runtime::spawn(async move {
                            let _ = perform(&a, "expand", Value::Null).await;
                        });
                    }
                })
                .build(app)?;
            let realtime_app = app.handle().clone();
            let realtime_engine = app.state::<Shared>().0.clone();
            tauri::async_runtime::spawn(crate::realtime::run(realtime_engine, move |e| {
                publish(&realtime_app, e)
            }));
            let a = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                let shared = a.state::<Shared>();
                {
                    let mut e = shared.0.lock().await;
                    if e.mode == "live" {
                        match e.request("auth/session", None).await {
                            Ok(v) => e.accept_user(&v["user"]),
                            Err(err) => e.sync_error = Some(err),
                        }
                    }
                    let _ = dock(
                        &a,
                        e.disk.settings.expanded,
                        e.disk.settings.monitor,
                        e.disk.settings.window_position,
                    );
                    publish(&a, &e);
                }
                loop {
                    tokio::time::sleep(std::time::Duration::from_secs(2)).await;
                    let mut e = shared.0.lock().await;
                    if now() >= e.next_sync {
                        let _ = e.sync().await;
                        e.next_sync = e.next_sync.max(now() + e.sync_interval());
                        publish(&a, &e);
                    }
                    if e.mode == "live" && e.user.is_none() {
                        continue;
                    }
                    if now() - e.last_notice < e.disk.settings.min_gap_seconds * 1000 {
                        continue;
                    }
                    if let Some((key, id, body)) = e.due(now()).into_iter().next() {
                        // Persist claim before notification: prevents repeats after crashes; failed delivery is visible.
                        e.disk.sent.insert(key.clone(), now());
                        if e.save().is_err() {
                            e.disk.sent.remove(&key);
                            e.notification_error =
                                Some("無法保存通知去重紀錄，已暫停此通知".into());
                            publish(&a, &e);
                            continue;
                        }
                        match notify(
                            &a,
                            id,
                            "問題件工作助手",
                            &body,
                            e.disk.settings.sound,
                            e.scope(),
                        ) {
                            Ok(()) => {
                                e.last_notice = now();
                                e.notification_error = None
                            }
                            Err(err) => {
                                e.notification_error = Some(err);
                            }
                        }
                        publish(&a, &e);
                    }
                }
            });
            Ok(())
        })
        .run(context)
        .expect("無法啟動問題件懸浮提醒助手");
}
