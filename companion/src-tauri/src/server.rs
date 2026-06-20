use crate::protocol::{listener_addr, validate_hello, Envelope, PROTOCOL_VERSION};
use crate::tray::{apply_event, NativeUiState};
use futures_util::{SinkExt, StreamExt};
use rand::RngCore;
use serde_json::{json, Value};
use std::fs;
use std::path::PathBuf;
use std::process::Command;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter, Manager, Runtime};
use tokio::net::TcpListener;
use tokio::sync::{mpsc, Mutex as AsyncMutex};
use tokio_tungstenite::{accept_async, tungstenite::Message};

pub struct SharedServerState {
    pub token: String,
    pub sender: AsyncMutex<Option<mpsc::UnboundedSender<String>>>,
    pub request_counter: AtomicU64,
}

impl SharedServerState {
    pub fn new(token: String) -> Self {
        Self {
            token,
            sender: AsyncMutex::new(None),
            request_counter: AtomicU64::new(1),
        }
    }
}

pub fn load_or_create_token<R: Runtime>(app: &AppHandle<R>) -> String {
    let path = token_path(app);
    if let Ok(existing) = fs::read_to_string(&path) {
        let token = existing.trim().to_string();
        if token.len() == 64 && token.chars().all(|ch| ch.is_ascii_hexdigit() && ch.is_ascii_lowercase() || ch.is_ascii_digit()) {
            return token;
        }
    }
    let mut bytes = [0_u8; 32];
    rand::rng().fill_bytes(&mut bytes);
    let token = bytes.iter().map(|byte| format!("{byte:02x}")).collect::<String>();
    if let Some(parent) = path.parent() {
        let _ = fs::create_dir_all(parent);
    }
    let _ = fs::write(&path, &token);
    open_pair_url(&token);
    token
}

pub fn spawn_server<R: Runtime + 'static>(
    app: AppHandle<R>,
    state: Arc<SharedServerState>,
    ui_state: Arc<Mutex<NativeUiState>>,
) {
    tauri::async_runtime::spawn(async move {
        let listener = match TcpListener::bind(listener_addr()).await {
            Ok(listener) => listener,
            Err(_) => return,
        };

        loop {
            let Ok((stream, _)) = listener.accept().await else {
                continue;
            };
            let Ok(socket) = accept_async(stream).await else {
                continue;
            };
            let (mut write, mut read) = socket.split();
            let Some(Ok(Message::Text(first_message))) = read.next().await else {
                continue;
            };
            if validate_hello(&first_message, &state.token).is_err() {
                continue;
            }

            let (tx, mut rx) = mpsc::unbounded_channel::<String>();
            {
                let mut sender = state.sender.lock().await;
                *sender = Some(tx);
            }
            let _ = app.emit("companion-state", json!({
                "type": "connection",
                "payload": { "status": "connected" }
            }));
            let _ = apply_event(&app, &ui_state, &json!({
                "type": "connection",
                "payload": { "status": "connected" }
            }));

            let write_task = tauri::async_runtime::spawn(async move {
                while let Some(message) = rx.recv().await {
                    if write.send(Message::Text(message.into())).await.is_err() {
                        break;
                    }
                }
            });

            while let Some(result) = read.next().await {
                let Ok(Message::Text(text)) = result else {
                    continue;
                };
                let parsed: Result<Value, _> = serde_json::from_str(&text);
                if let Ok(payload) = parsed {
                    let _ = app.emit("companion-state", &payload);
                    let _ = apply_event(&app, &ui_state, &payload);
                    sync_window_visibility(&app, &payload);
                }
            }

            write_task.abort();
            {
                let mut sender = state.sender.lock().await;
                *sender = None;
            }
            let _ = app.emit("companion-state", json!({
                "type": "connection",
                "payload": { "status": "disconnected" }
            }));
            let _ = apply_event(&app, &ui_state, &json!({
                "type": "connection",
                "payload": { "status": "disconnected" }
            }));
        }
    });
}

pub async fn send_command(state: &SharedServerState, command_type: &str, payload: Value) -> Result<(), String> {
    let request_id = format!("native-{}", state.request_counter.fetch_add(1, Ordering::Relaxed));
    let envelope = Envelope {
        protocol_version: PROTOCOL_VERSION,
        r#type: command_type.to_string(),
        request_id: Some(request_id),
        payload,
    };
    let encoded = serde_json::to_string(&envelope).map_err(|error| error.to_string())?;
    let sender = state.sender.lock().await;
    let Some(tx) = sender.as_ref() else {
        return Err("No paired DailyFlow connection.".to_string());
    };
    tx.send(encoded).map_err(|_| "Could not send command to DailyFlow.".to_string())
}

pub fn hide_focus_window<R: Runtime>(app: &AppHandle<R>) {
    if let Some(window) = app.get_webview_window("focus") {
        let _ = window.hide();
    }
}

fn sync_window_visibility<R: Runtime>(app: &AppHandle<R>, payload: &Value) {
    #[cfg(target_os = "macos")]
    {
        let _ = payload;
        hide_focus_window(app);
    }

    #[cfg(not(target_os = "macos"))]
    {
        let active = payload
            .get("payload")
            .and_then(|value| value.get("snapshot"))
            .and_then(|value| value.get("activeFocus"))
            .and_then(|value| value.as_object())
            .is_some();
        if let Some(window) = app.get_webview_window("focus") {
            if active {
                let _ = window.show();
                let _ = window.set_focus();
            } else {
                let _ = window.hide();
            }
        }
    }
}

fn token_path<R: Runtime>(app: &AppHandle<R>) -> PathBuf {
    app.path()
        .app_config_dir()
        .unwrap_or_else(|_| PathBuf::from("."))
        .join("focus-companion-token.txt")
}

fn open_pair_url(token: &str) {
    let url = format!("obsidian://dailyflow-companion-pair?token={token}");
    #[cfg(target_os = "macos")]
    let _ = Command::new("open").arg(url).status();
    #[cfg(target_os = "windows")]
    let _ = Command::new("cmd").args(["/C", "start", "", &url]).status();
}
