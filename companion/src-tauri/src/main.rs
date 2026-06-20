mod protocol;
mod server;
mod tray;

use serde_json::json;
use std::sync::{Arc, Mutex};
use tauri::{ActivationPolicy, AppHandle, Manager, State};
use tauri_plugin_autostart::MacosLauncher;
use tauri_plugin_autostart::ManagerExt as AutostartManagerExt;

use server::{hide_focus_window, load_or_create_token, send_command, spawn_server, SharedServerState};
use tray::{refresh_tray, NativeUiState};

#[tauri::command]
async fn start(app: AppHandle, state: State<'_, Arc<SharedServerState>>) -> Result<(), String> {
    hide_focus_window(&app);
    send_command(&state, "open-dailyflow", json!({})).await
}

#[tauri::command]
async fn pause(state: State<'_, Arc<SharedServerState>>) -> Result<(), String> {
    send_command(&state, "pause", json!({})).await
}

#[tauri::command]
async fn resume(state: State<'_, Arc<SharedServerState>>) -> Result<(), String> {
    send_command(&state, "resume", json!({})).await
}

#[tauri::command]
async fn hide(app: AppHandle) -> Result<(), String> {
    hide_focus_window(&app);
    Ok(())
}

#[tauri::command]
async fn menu() -> Result<(), String> {
    Ok(())
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_autostart::init(
            MacosLauncher::LaunchAgent,
            None,
        ))
        .plugin(tauri_plugin_deep_link::init())
        .setup(|app| {
            #[cfg(target_os = "macos")]
            let _ = app.set_activation_policy(ActivationPolicy::Accessory);

            let token = load_or_create_token(app.handle());
            let state = Arc::new(SharedServerState::new(token));
            let ui_state = Arc::new(Mutex::new(NativeUiState {
                autostart_enabled: app.autolaunch().is_enabled().unwrap_or(false),
                ..NativeUiState::default()
            }));
            refresh_tray(app.handle(), &ui_state)?;
            hide_focus_window(app.handle());
            spawn_server(app.handle().clone(), state.clone(), ui_state.clone());
            app.manage(state);
            app.manage(ui_state);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![start, pause, resume, hide, menu])
        .run(tauri::generate_context!())
        .expect("failed to run DailyFlow Companion");
}
