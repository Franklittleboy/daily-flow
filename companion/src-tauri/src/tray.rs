use serde_json::Value;
use std::sync::{Arc, Mutex};
use tauri::{
    menu::{CheckMenuItemBuilder, Menu, MenuItemBuilder, PredefinedMenuItem},
    tray::TrayIconBuilder,
    AppHandle, Manager, Runtime,
};
use tauri_plugin_autostart::ManagerExt as AutostartManagerExt;

use crate::server::{hide_focus_window, send_command, SharedServerState};

const TRAY_ID: &str = "focus-tray";
const MENU_STATUS: &str = "status";
const MENU_DETAIL: &str = "detail";
const MENU_TOGGLE: &str = "toggle";
const MENU_END: &str = "end";
const MENU_OPEN: &str = "open-dailyflow";
const MENU_AUTOSTART: &str = "launch-at-login";
const MENU_QUIT: &str = "quit";

#[derive(Clone, Debug)]
pub struct NativeUiState {
    pub connection_status: String,
    pub task_title: String,
    pub time_text: String,
    pub active: bool,
    pub paused: bool,
    pub session_id: Option<String>,
    pub autostart_enabled: bool,
}

impl Default for NativeUiState {
    fn default() -> Self {
        Self {
            connection_status: "idle".to_string(),
            task_title: "自由专注".to_string(),
            time_text: "25:00".to_string(),
            active: false,
            paused: false,
            session_id: None,
            autostart_enabled: false,
        }
    }
}

impl NativeUiState {
    fn can_control(&self) -> bool {
        self.connection_status == "connected" && self.active
    }

    fn tray_title(&self) -> Option<String> {
        if cfg!(target_os = "macos") && self.connection_status == "connected" && self.active {
            return Some(self.time_text.clone());
        }
        None
    }

    fn status_line(&self) -> String {
        match self.connection_status.as_str() {
            "connected" => self.task_title.clone(),
            "disconnected" => "DailyFlow 未连接".to_string(),
            "update-required" => "DailyFlow 需要更新".to_string(),
            "not-installed" => "DailyFlow 未安装".to_string(),
            _ => "DailyFlow 未连接".to_string(),
        }
    }

    fn detail_line(&self) -> String {
        if self.connection_status != "connected" {
            return self.status_line();
        }
        if !self.active {
            return "当前没有进行中的番茄".to_string();
        }
        if self.paused {
            return format!("已暂停 {}", self.time_text);
        }
        format!("专注中 {}", self.time_text)
    }

    fn toggle_label(&self) -> String {
        if self.paused {
            "继续专注".to_string()
        } else {
            "暂停专注".to_string()
        }
    }
}

pub fn refresh_tray<R: Runtime>(
    app: &AppHandle<R>,
    ui_state: &Arc<Mutex<NativeUiState>>,
) -> Result<(), String> {
    let snapshot = {
        let guard = ui_state.lock().map_err(|_| "Could not lock companion state.".to_string())?;
        guard.clone()
    };

    if let Some(tray) = app.tray_by_id(TRAY_ID) {
        let menu = build_menu(app, &snapshot)?;
        tray.set_menu(Some(menu)).map_err(|error| error.to_string())?;
        tray.set_title(snapshot.tray_title())
            .map_err(|error| error.to_string())?;
        tray.set_tooltip(Some(snapshot.status_line()))
            .map_err(|error| error.to_string())?;
        #[cfg(target_os = "macos")]
        tray.set_icon_as_template(true)
            .map_err(|error| error.to_string())?;
        return Ok(());
    }

    let mut builder = TrayIconBuilder::with_id(TRAY_ID)
        .menu(&build_menu(app, &snapshot)?)
        .tooltip(snapshot.status_line())
        .show_menu_on_left_click(true)
        .on_menu_event(|app, event| {
            handle_menu_event(app, event.id().0.as_ref());
        });
    if let Some(icon) = app.default_window_icon().cloned() {
        builder = builder.icon(icon);
    }
    if let Some(title) = snapshot.tray_title() {
        builder = builder.title(title);
    }
    #[cfg(target_os = "macos")]
    {
        builder = builder.icon_as_template(true);
    }
    builder.build(app).map_err(|error| error.to_string())?;
    Ok(())
}

pub fn apply_event<R: Runtime>(
    app: &AppHandle<R>,
    ui_state: &Arc<Mutex<NativeUiState>>,
    payload: &Value,
) -> Result<(), String> {
    {
        let mut state = ui_state.lock().map_err(|_| "Could not lock companion state.".to_string())?;
        match payload.get("type").and_then(Value::as_str) {
            Some("state") => {
                state.connection_status = if state.connection_status == "update-required" {
                    "update-required".to_string()
                } else {
                    "connected".to_string()
                };
                if let Some(snapshot) = payload.get("payload").and_then(|value| value.get("snapshot")) {
                    state.time_text = snapshot
                        .get("formattedDisplay")
                        .and_then(Value::as_str)
                        .unwrap_or("25:00")
                        .to_string();
                    if let Some(active_focus) = snapshot.get("activeFocus") {
                        state.active = active_focus.is_object();
                        state.paused = active_focus
                            .get("status")
                            .and_then(Value::as_str)
                            .map(|status| status == "paused")
                            .unwrap_or(false);
                        state.task_title = active_focus
                            .get("taskTitle")
                            .and_then(Value::as_str)
                            .unwrap_or("自由专注")
                            .to_string();
                        state.session_id = active_focus
                            .get("sessionId")
                            .and_then(Value::as_str)
                            .map(str::to_string);
                    } else {
                        state.active = false;
                        state.paused = false;
                        state.task_title = "自由专注".to_string();
                        state.session_id = None;
                    }
                }
            }
            Some("connection") => {
                state.connection_status = payload
                    .get("payload")
                    .and_then(|value| value.get("status"))
                    .and_then(Value::as_str)
                    .unwrap_or("disconnected")
                    .to_string();
                if state.connection_status != "connected" {
                    state.active = false;
                    state.paused = false;
                    state.session_id = None;
                }
            }
            Some("autostart-status") => {
                state.autostart_enabled = payload
                    .get("payload")
                    .and_then(|value| value.get("enabled"))
                    .and_then(Value::as_bool)
                    .unwrap_or(false);
            }
            _ => {}
        }
    }
    refresh_tray(app, ui_state)
}

fn build_menu<R: Runtime>(app: &AppHandle<R>, state: &NativeUiState) -> Result<Menu<R>, String> {
    let status = MenuItemBuilder::with_id(MENU_STATUS, state.status_line())
        .enabled(false)
        .build(app)
        .map_err(|error| error.to_string())?;
    let detail = MenuItemBuilder::with_id(MENU_DETAIL, state.detail_line())
        .enabled(false)
        .build(app)
        .map_err(|error| error.to_string())?;
    let toggle = MenuItemBuilder::with_id(MENU_TOGGLE, state.toggle_label())
        .enabled(state.can_control())
        .build(app)
        .map_err(|error| error.to_string())?;
    let end = MenuItemBuilder::with_id(MENU_END, "结束专注")
        .enabled(state.can_control())
        .build(app)
        .map_err(|error| error.to_string())?;
    let open = MenuItemBuilder::with_id(MENU_OPEN, "打开 DailyFlow")
        .enabled(true)
        .build(app)
        .map_err(|error| error.to_string())?;
    let autostart = CheckMenuItemBuilder::with_id(MENU_AUTOSTART, "开机启动")
        .enabled(true)
        .checked(state.autostart_enabled)
        .build(app)
        .map_err(|error| error.to_string())?;
    let quit = MenuItemBuilder::with_id(MENU_QUIT, "退出 Companion")
        .enabled(true)
        .build(app)
        .map_err(|error| error.to_string())?;
    let separator_one = PredefinedMenuItem::separator(app).map_err(|error| error.to_string())?;
    let separator_two = PredefinedMenuItem::separator(app).map_err(|error| error.to_string())?;

    Menu::with_items(
        app,
        &[
            &status,
            &detail,
            &separator_one,
            &toggle,
            &end,
            &open,
            &autostart,
            &separator_two,
            &quit,
        ],
    )
    .map_err(|error| error.to_string())
}

fn handle_menu_event<R: Runtime>(app: &AppHandle<R>, id: &str) {
    match id {
        MENU_TOGGLE => {
            let ui_state = app.state::<Arc<Mutex<NativeUiState>>>().inner().clone();
            let shared = app.state::<Arc<SharedServerState>>().inner().clone();
            let paused = ui_state
                .lock()
                .ok()
                .map(|state| state.paused)
                .unwrap_or(false);
            tauri::async_runtime::spawn(async move {
                let payload = serde_json::json!({});
                let _ = if paused {
                    send_command(shared.as_ref(), "resume", payload).await
                } else {
                    send_command(shared.as_ref(), "pause", payload).await
                };
            });
        }
        MENU_END => {
            let ui_state = app.state::<Arc<Mutex<NativeUiState>>>().inner().clone();
            let shared = app.state::<Arc<SharedServerState>>().inner().clone();
            let expected = ui_state
                .lock()
                .ok()
                .map(|state| {
                    serde_json::json!({
                        "completed": false,
                        "sessionId": state.session_id,
                    })
                })
                .unwrap_or_else(|| serde_json::json!({ "completed": false }));
            tauri::async_runtime::spawn(async move {
                let _ = send_command(shared.as_ref(), "end", expected).await;
            });
        }
        MENU_OPEN => {
            let shared = app.state::<Arc<SharedServerState>>().inner().clone();
            tauri::async_runtime::spawn(async move {
                let _ = send_command(shared.as_ref(), "open-dailyflow", serde_json::json!({})).await;
            });
        }
        MENU_AUTOSTART => {
            let enabled = app
                .autolaunch()
                .is_enabled()
                .unwrap_or(false);
            let result = if enabled {
                app.autolaunch().disable()
            } else {
                app.autolaunch().enable()
            };
            if result.is_ok() {
                let current = app.autolaunch().is_enabled().unwrap_or(false);
                if let Ok(mut state) = app.state::<Arc<Mutex<NativeUiState>>>().lock() {
                    state.autostart_enabled = current;
                }
                let ui_state = app.state::<Arc<Mutex<NativeUiState>>>().inner().clone();
                let _ = refresh_tray(app, &ui_state);
            }
        }
        MENU_QUIT => {
            hide_focus_window(app);
            app.exit(0);
        }
        _ => {}
    }
}
