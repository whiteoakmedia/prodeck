//! OpenLP, the free presentation app many smaller churches run in place of
//! ProPresenter, over its own remote API (the one its Web Remote and Stage
//! View use). OpenLP 3.x; 2.4 (2017) has a different API and isn't covered.
//!
//! Protocol (openlp/core/api in OpenLP 3.1):
//!   HTTP on 4316: GET /api/v2/core/system → { websocket_port, login_required }
//!                 GET /api/v2/service/items → [{ id, title, plugin, selected }]
//!                 GET /api/v2/controller/live-items → { id, title, name, slides:[{ tag, text, selected }] }
//!                 POST /api/v2/controller/progress {"action":"next"|"previous"}
//!                 POST /api/v2/service/progress {"action":"next"|"previous"}
//!                 POST /api/v2/controller/show {"id": slide index}
//!                 POST /api/v2/service/show {"id": item uuid}
//!                 POST /api/v2/core/display {"display":"blank"|"theme"|"desktop"|"show"}
//!   WebSocket on 4317: pushes the whole state on connect and on every
//!   change: {"results":{ item, service, slide, blank, theme, display, ... }}.
//!   Frames arrive as BINARY (the server sends encoded bytes), not text.
//!   Auth: off by default. When on, only the POSTs need a token: POST
//!   /api/v2/core/login {username,password} → {token}, sent as a raw
//!   `Authorization: <token>` header. One token per OpenLP launch, so a 401
//!   means log in again.

use futures_util::StreamExt;
use serde_json::{json, Value};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager};

#[derive(Default, Clone, PartialEq, Debug)]
pub struct Slide {
    pub tag: String,
    pub text: String,
}

#[derive(Default)]
pub struct OpenLpInner {
    pub connected: bool,
    pub item_id: String,
    pub item_title: String,
    /// songs, bibles, images, presentations, media, custom.
    pub item_plugin: String,
    pub slide: i64,
    pub slides: Vec<Slide>,
    /// The service order: (id, title, plugin).
    pub items: Vec<(String, String, String)>,
    pub blank: bool,
    pub theme: bool,
    pub desktop: bool,
    /// OpenLP bumps this on any edit to the service.
    pub service: i64,
    pub token: Option<String>,
    pub error: Option<String>,
}

pub type OpenLpState = Arc<Mutex<OpenLpInner>>;

pub fn new_state() -> OpenLpState {
    Arc::new(Mutex::new(OpenLpInner::default()))
}

pub fn snapshot(state: &OpenLpState) -> Value {
    let s = state.lock().unwrap_or_else(|p| p.into_inner());
    json!({
        "connected": s.connected,
        "item": if s.item_id.is_empty() { Value::Null } else {
            json!({ "id": s.item_id, "title": s.item_title, "plugin": s.item_plugin })
        },
        "slide": s.slide,
        "slides": s.slides.iter().map(|x| json!({ "tag": x.tag, "text": x.text })).collect::<Vec<_>>(),
        "items": s.items.iter().map(|(id, t, p)| json!({ "id": id, "title": t, "plugin": p })).collect::<Vec<_>>(),
        "blank": s.blank,
        "theme": s.theme,
        "desktop": s.desktop,
        "error": s.error,
    })
}

#[tauri::command]
pub fn openlp_state(state: tauri::State<'_, OpenLpState>) -> Value {
    snapshot(state.inner())
}

// ------------------------------------------------------------ parsing

/// One WebSocket state push. None when it isn't one.
#[derive(Debug, PartialEq)]
pub struct WsState {
    pub item: String,
    pub service: i64,
    pub slide: i64,
    pub blank: bool,
    pub theme: bool,
    pub desktop: bool,
}

pub fn parse_ws(bytes: &[u8]) -> Option<WsState> {
    let v: Value = serde_json::from_slice(bytes).ok()?;
    let r = v.get("results")?;
    Some(WsState {
        item: r.get("item").and_then(|x| x.as_str()).unwrap_or("").to_string(),
        service: r.get("service").and_then(|x| x.as_i64()).unwrap_or(0),
        slide: r.get("slide").and_then(|x| x.as_i64()).unwrap_or(0),
        blank: r.get("blank").and_then(|x| x.as_bool()).unwrap_or(false),
        theme: r.get("theme").and_then(|x| x.as_bool()).unwrap_or(false),
        desktop: r.get("display").and_then(|x| x.as_bool()).unwrap_or(false),
    })
}

/// GET /api/v2/controller/live-items → (id, title, plugin, slides). An empty
/// object means nothing is live.
pub fn parse_live(v: &Value) -> (String, String, String, Vec<Slide>) {
    let s = |k: &str| v.get(k).and_then(|x| x.as_str()).unwrap_or("").to_string();
    let slides = v
        .get("slides")
        .and_then(|x| x.as_array())
        .map(|a| {
            a.iter()
                .map(|sl| {
                    let tag = match sl.get("tag") {
                        Some(Value::String(t)) => t.clone(),
                        Some(Value::Number(n)) => n.to_string(),
                        _ => String::new(),
                    };
                    let text = sl
                        .get("text")
                        .and_then(|x| x.as_str())
                        .filter(|t| !t.trim().is_empty())
                        .or_else(|| sl.get("title").and_then(|x| x.as_str()))
                        .unwrap_or("")
                        .trim()
                        .to_string();
                    Slide { tag, text }
                })
                .collect()
        })
        .unwrap_or_default();
    (s("id"), s("title"), s("name"), slides)
}

/// GET /api/v2/service/items → [(id, title, plugin)].
pub fn parse_items(v: &Value) -> Vec<(String, String, String)> {
    v.as_array()
        .map(|a| {
            a.iter()
                .map(|it| {
                    let s = |k: &str| it.get(k).and_then(|x| x.as_str()).unwrap_or("").to_string();
                    (s("id"), s("title"), s("plugin"))
                })
                .collect()
        })
        .unwrap_or_default()
}

/// The POST for an action from a tile or the Stream Deck.
pub fn action_request(action: &str) -> Option<(&'static str, Value)> {
    Some(match action {
        "next_slide" => ("/api/v2/controller/progress", json!({ "action": "next" })),
        "prev_slide" => ("/api/v2/controller/progress", json!({ "action": "previous" })),
        "next_item" => ("/api/v2/service/progress", json!({ "action": "next" })),
        "prev_item" => ("/api/v2/service/progress", json!({ "action": "previous" })),
        "blank" => ("/api/v2/core/display", json!({ "display": "blank" })),
        "theme" => ("/api/v2/core/display", json!({ "display": "theme" })),
        "desktop" => ("/api/v2/core/display", json!({ "display": "desktop" })),
        "show" => ("/api/v2/core/display", json!({ "display": "show" })),
        _ => return None,
    })
}

// ------------------------------------------------------------ client

fn settings(app: &AppHandle) -> (bool, String, u16, String, String) {
    let st = app.state::<crate::settings::SettingsState>();
    let s = st.lock().unwrap_or_else(|p| p.into_inner());
    (
        s.openlp_enabled,
        s.openlp_host.trim().to_string(),
        if s.openlp_port == 0 { 4316 } else { s.openlp_port },
        if s.openlp_user.trim().is_empty() { "openlp".to_string() } else { s.openlp_user.trim().to_string() },
        s.openlp_password.clone(),
    )
}

fn http() -> reqwest::Client {
    reqwest::Client::builder()
        .timeout(Duration::from_secs(5))
        .build()
        .unwrap_or_default()
}

fn emit(app: &AppHandle, state: &OpenLpState) {
    app.emit("openlp:state", snapshot(state)).ok();
}

fn set_connected(app: &AppHandle, state: &OpenLpState, up: bool, err: Option<String>) {
    let changed = {
        let mut s = state.lock().unwrap_or_else(|p| p.into_inner());
        let was = s.connected;
        s.connected = up;
        s.error = err;
        if !up {
            // A stale live item would let Follow step Planning Center on old news.
            s.item_id.clear();
            s.item_title.clear();
            s.slides.clear();
        }
        was != up
    };
    if changed {
        app.emit("openlp:status", json!({ "connected": up })).ok();
    }
    emit(app, state);
}

fn friendly(e: &str) -> String {
    let low = e.to_lowercase();
    if low.contains("401") || low.contains("unauthor") {
        "OpenLP refused the password. Check Settings, Remote in OpenLP.".into()
    } else if low.contains("refused") {
        "OpenLP isn't answering. Is OpenLP open on that computer, and is its Remote turned on?".into()
    } else if low.contains("timed out") || low.contains("timeout") {
        "No answer from OpenLP. Check the address and that both computers are on the same network.".into()
    } else {
        format!("Can't reach OpenLP: {e}")
    }
}

static RECONNECT: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

#[tauri::command]
pub fn openlp_reconnect() {
    RECONNECT.store(true, std::sync::atomic::Ordering::Release);
}

pub fn spawn_client(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        let state: OpenLpState = app.state::<OpenLpState>().inner().clone();
        loop {
            let cfg = settings(&app);
            if !cfg.0 || cfg.1.is_empty() {
                set_connected(&app, &state, false, None);
                tokio::time::sleep(Duration::from_secs(3)).await;
                continue;
            }
            if let Err(e) = run_session(&app, &state, &cfg).await {
                crate::diag::log(format!("[openlp] {e}"));
                set_connected(&app, &state, false, Some(friendly(&e)));
            }
            tokio::time::sleep(Duration::from_secs(4)).await;
        }
    });
}

async fn get_json(base: &str, path: &str) -> Result<Value, String> {
    let r = http().get(format!("{base}{path}")).send().await.map_err(|e| e.to_string())?;
    if !r.status().is_success() {
        return Err(format!("{} from {path}", r.status()));
    }
    r.json::<Value>().await.map_err(|e| e.to_string())
}

async fn refresh_live(base: &str, app: &AppHandle, state: &OpenLpState) {
    if let Ok(v) = get_json(base, "/api/v2/controller/live-items").await {
        let (id, title, plugin, slides) = parse_live(&v);
        let mut s = state.lock().unwrap_or_else(|p| p.into_inner());
        s.item_id = id;
        s.item_title = title;
        s.item_plugin = plugin;
        s.slides = slides;
    }
    emit(app, state);
}

async fn refresh_items(base: &str, app: &AppHandle, state: &OpenLpState) {
    if let Ok(v) = get_json(base, "/api/v2/service/items").await {
        state.lock().unwrap_or_else(|p| p.into_inner()).items = parse_items(&v);
    }
    emit(app, state);
}

async fn run_session(app: &AppHandle, state: &OpenLpState, cfg: &(bool, String, u16, String, String)) -> Result<(), String> {
    let base = format!("http://{}:{}", cfg.1, cfg.2);
    let sys = get_json(&base, "/api/v2/core/system").await?;
    let ws_port = sys.get("websocket_port").and_then(|x| x.as_u64()).unwrap_or(4317);
    state.lock().unwrap_or_else(|p| p.into_inner()).token = None;

    let url = format!("ws://{}:{}/", cfg.1, ws_port);
    let (mut ws, _) = tokio::time::timeout(Duration::from_secs(6), tokio_tungstenite::connect_async(&url))
        .await
        .map_err(|_| "timed out".to_string())?
        .map_err(|e| e.to_string())?;
    set_connected(app, state, true, None);
    refresh_items(&base, app, state).await;
    refresh_live(&base, app, state).await;

    let mut cfg_check = tokio::time::interval(Duration::from_secs(2));
    cfg_check.tick().await;
    loop {
        tokio::select! {
            msg = ws.next() => {
                let Some(msg) = msg else { return Err("OpenLP closed the connection".into()) };
                let msg = msg.map_err(|e| e.to_string())?;
                if msg.is_close() {
                    return Err("OpenLP closed the connection".into());
                }
                let Some(ws_state) = parse_ws(&msg.into_data()) else { continue };
                let (item_changed, service_changed) = {
                    let mut s = state.lock().unwrap_or_else(|p| p.into_inner());
                    let ic = s.item_id != ws_state.item;
                    let sc = s.service != ws_state.service;
                    s.service = ws_state.service;
                    s.slide = ws_state.slide;
                    s.blank = ws_state.blank;
                    s.theme = ws_state.theme;
                    s.desktop = ws_state.desktop;
                    if ws_state.item.is_empty() {
                        s.item_id.clear();
                        s.item_title.clear();
                        s.slides.clear();
                    }
                    (ic && !ws_state.item.is_empty(), sc)
                };
                if service_changed { refresh_items(&base, app, state).await; }
                if item_changed { refresh_live(&base, app, state).await; } else { emit(app, state); }
            }
            _ = cfg_check.tick() => {
                if RECONNECT.swap(false, std::sync::atomic::Ordering::AcqRel) {
                    return Ok(());
                }
                if &settings(app) != cfg {
                    return Ok(());
                }
            }
        }
    }
}

async fn login(base: &str, user: &str, password: &str) -> Result<String, String> {
    let r = http()
        .post(format!("{base}/api/v2/core/login"))
        .json(&json!({ "username": user, "password": password }))
        .send()
        .await
        .map_err(|e| friendly(&e.to_string()))?;
    if r.status().as_u16() == 401 {
        return Err(friendly("401"));
    }
    let v: Value = r.json().await.map_err(|e| e.to_string())?;
    v.get("token").and_then(|t| t.as_str()).map(String::from).ok_or_else(|| "OpenLP sent no login token".into())
}

/// POST a command, logging in first if OpenLP asks for it.
async fn post(app: &AppHandle, path: &str, body: Value) -> Result<(), String> {
    let (enabled, host, port, user, password) = settings(app);
    if !enabled || host.is_empty() {
        return Err("OpenLP isn't set up".into());
    }
    let base = format!("http://{host}:{port}");
    let state: OpenLpState = app.state::<OpenLpState>().inner().clone();
    for attempt in 0..2 {
        let token = state.lock().unwrap_or_else(|p| p.into_inner()).token.clone();
        let mut req = http().post(format!("{base}{path}")).json(&body);
        if let Some(t) = &token {
            req = req.header("Authorization", t);
        }
        let r = req.send().await.map_err(|e| friendly(&e.to_string()))?;
        let code = r.status().as_u16();
        if code == 401 && attempt == 0 {
            if password.is_empty() {
                return Err("OpenLP has its Remote password turned on. Type it in Settings, Connections, OpenLP.".into());
            }
            let t = login(&base, &user, &password).await?;
            state.lock().unwrap_or_else(|p| p.into_inner()).token = Some(t);
            continue;
        }
        if !(200..300).contains(&code) {
            return Err(format!("OpenLP said {code}"));
        }
        return Ok(());
    }
    Err(friendly("401"))
}

/// Next or previous slide or item, blank, theme, desktop, show.
#[tauri::command]
pub async fn openlp_action(action: String, app: AppHandle) -> Result<(), String> {
    let (path, body) = action_request(&action).ok_or("unknown OpenLP action")?;
    post(&app, path, body).await
}

/// Put a service item live, by its id.
#[tauri::command]
pub async fn openlp_go_item(id: String, app: AppHandle) -> Result<(), String> {
    // By id, never by index: OpenLP reads index 0 as missing and refuses it.
    post(&app, "/api/v2/service/show", json!({ "id": id })).await
}

/// Jump to a slide of the live item (0 based).
#[tauri::command]
pub async fn openlp_go_slide(index: u32, app: AppHandle) -> Result<(), String> {
    post(&app, "/api/v2/controller/show", json!({ "id": index })).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_a_state_push() {
        let raw = br#"{"results":{"counter":4,"service":7,"slide":2,"item":"abc","twelve":false,"blank":true,"theme":false,"display":false,"version":3,"isSecure":false,"chordNotation":"english"}}"#;
        assert_eq!(
            parse_ws(raw),
            Some(WsState { item: "abc".into(), service: 7, slide: 2, blank: true, theme: false, desktop: false })
        );
        assert_eq!(parse_ws(br#"{"plugin":"x"}"#), None);
    }

    #[test]
    fn reads_the_live_item() {
        let v: Value = serde_json::from_str(
            r#"{"id":"u1","title":"Amazing Grace","name":"songs","slides":[{"tag":"V1","text":"Amazing grace","selected":false},{"tag":2,"text":"","title":"slide.png","selected":true}]}"#,
        )
        .unwrap();
        let (id, title, plugin, slides) = parse_live(&v);
        assert_eq!((id.as_str(), title.as_str(), plugin.as_str()), ("u1", "Amazing Grace", "songs"));
        assert_eq!(slides, vec![Slide { tag: "V1".into(), text: "Amazing grace".into() }, Slide { tag: "2".into(), text: "slide.png".into() }]);
        assert_eq!(parse_live(&json!({})).0, "");
    }

    #[test]
    fn reads_the_service_order() {
        let v = json!([{"id":"a","title":"Welcome","plugin":"custom","selected":false},{"id":"b","title":"John 3","plugin":"bibles","selected":true}]);
        assert_eq!(parse_items(&v)[1], ("b".to_string(), "John 3".to_string(), "bibles".to_string()));
    }

    #[test]
    fn maps_actions_to_the_published_endpoints() {
        assert_eq!(action_request("next_slide"), Some(("/api/v2/controller/progress", json!({ "action": "next" }))));
        assert_eq!(action_request("prev_item"), Some(("/api/v2/service/progress", json!({ "action": "previous" }))));
        assert_eq!(action_request("blank"), Some(("/api/v2/core/display", json!({ "display": "blank" }))));
        assert_eq!(action_request("format_disk"), None);
    }
}
