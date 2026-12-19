use crate::services::shortcuts::{self, AppliedShortcutsResult, GlobalShortcutsConfig};
use crate::state::{AppState, EdgePosition, RuntimeSettings};
use crate::tray::EVENT_SETTINGS_UPDATED;
use crate::window_manager::{self, FloatingGeometryPayload, FloatingWindowSpec};
use tauri::{AppHandle, Emitter, Manager};

#[tauri::command]
pub fn toggle_drawer(app: AppHandle) -> Result<(), String> {
    window_manager::toggle_drawer(&app).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn show_drawer(app: AppHandle, respect_fullscreen_guard: bool) -> Result<(), String> {
    window_manager::show_drawer(&app, respect_fullscreen_guard).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn hide_drawer(app: AppHandle) -> Result<(), String> {
    window_manager::hide_drawer(&app).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn schedule_hide_drawer(app: AppHandle, delay_ms: Option<u64>) -> Result<(), String> {
    window_manager::schedule_hide_drawer(app, delay_ms.unwrap_or(280));
    Ok(())
}

#[tauri::command]
pub fn cancel_scheduled_hide(app: AppHandle) -> Result<(), String> {
    window_manager::cancel_scheduled_hide(&app);
    Ok(())
}

#[tauri::command]
pub fn create_floating_window(
    app: AppHandle,
    spec: FloatingWindowSpec,
) -> Result<FloatingGeometryPayload, String> {
    window_manager::open_or_focus_floating_window(&app, spec)
}

#[tauri::command]
pub fn dock_floating_window(app: AppHandle, module_id: String) -> Result<(), String> {
    window_manager::dock_floating_to_drawer(&app, &module_id)
}

#[tauri::command]
pub fn show_notification_window(app: AppHandle, item_count: Option<usize>) -> Result<(), String> {
    window_manager::show_notification_toast(&app, item_count.unwrap_or(1))
}

#[tauri::command]
pub fn hide_notification_window(app: AppHandle) -> Result<(), String> {
    window_manager::hide_notification_toast(&app)
}

#[tauri::command]
pub fn set_edge_position(app: AppHandle, position: EdgePosition) -> Result<(), String> {
    {
        let state = app.state::<AppState>();
        let mut settings = state.settings.lock().unwrap();
        settings.edge_position = position;
    }
    window_manager::position_windows_for_edge(&app, position).map_err(|e| e.to_string())
}

/// Frontend SQLite'dan ayarları okuduğunda veya değiştirdiğinde
/// Rust belleğini günceller, pencere pozisyonunu hizalar ve tüm pencerelere yayınlar.
#[tauri::command]
pub fn sync_runtime_settings(app: AppHandle, settings: RuntimeSettings) -> Result<(), String> {
    let edge = settings.edge_position;
    {
        let state = app.state::<AppState>();
        let mut current = state.settings.lock().unwrap();
        *current = settings.clone();
    }

    window_manager::position_windows_for_edge(&app, edge).map_err(|e| e.to_string())?;
    app.emit(EVENT_SETTINGS_UPDATED, &settings)
        .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub fn get_runtime_settings(app: AppHandle) -> Result<RuntimeSettings, String> {
    let state = app.state::<AppState>();
    let settings = state.settings.lock().unwrap();
    Ok(settings.clone())
}

#[tauri::command]
pub fn register_global_shortcuts(
    app: AppHandle,
    config: GlobalShortcutsConfig,
) -> Result<AppliedShortcutsResult, String> {
    shortcuts::apply_global_shortcuts(&app, &config)
}
