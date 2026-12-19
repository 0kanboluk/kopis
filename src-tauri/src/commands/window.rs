//! Pencere ve Global Kısayol IPC Komutları.
//!
//! ÖNEMLİ (Windows WebView2 Deadlock Koruması):
//! Tauri v2'de senkron (`pub fn`) komutlar ana Win32 UI iş parçacığı üzerinde çalışır.
//! Ana thread üzerinde `WebviewWindowBuilder::build()` veya pencere yaşam döngüsü
//! çağrıları yapmak `run_on_main_thread_with_event_loop_blocking` nedeniyle uygulamayı
//! tamamen kilitler (bkz. wry#583). Bu nedenle tüm pencere komutları `pub async fn`
//! olarak tanımlanmış ve pencere oluşturma/kapatma işlemleri `tauri::async_runtime::spawn_blocking`
//! ile ayrı iş parçacığına taşınmıştır.

use crate::services::shortcuts::{self, AppliedShortcutsResult, GlobalShortcutsConfig};
use crate::state::{AppState, EdgePosition, RuntimeSettings};
use crate::tray::EVENT_SETTINGS_UPDATED;
use crate::window_manager::{self, FloatingGeometryPayload, FloatingWindowSpec};
use tauri::{AppHandle, Emitter, Manager};

#[tauri::command]
pub async fn toggle_drawer(app: AppHandle) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        window_manager::toggle_drawer(&app).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| format!("Görev hatası: {e}"))?
}

#[tauri::command]
pub async fn show_drawer(app: AppHandle, respect_fullscreen_guard: bool) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        window_manager::show_drawer(&app, respect_fullscreen_guard).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| format!("Görev hatası: {e}"))?
}

#[tauri::command]
pub async fn hide_drawer(app: AppHandle) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        window_manager::hide_drawer(&app).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| format!("Görev hatası: {e}"))?
}

#[tauri::command]
pub async fn schedule_hide_drawer(app: AppHandle, delay_ms: Option<u64>) -> Result<(), String> {
    window_manager::schedule_hide_drawer(app, delay_ms.unwrap_or(280));
    Ok(())
}

#[tauri::command]
pub async fn cancel_scheduled_hide(app: AppHandle) -> Result<(), String> {
    window_manager::cancel_scheduled_hide(&app);
    Ok(())
}

#[tauri::command]
pub async fn create_floating_window(
    app: AppHandle,
    spec: FloatingWindowSpec,
) -> Result<FloatingGeometryPayload, String> {
    tauri::async_runtime::spawn_blocking(move || {
        window_manager::open_or_focus_floating_window(&app, spec)
    })
    .await
    .map_err(|e| format!("Yüzen pencere görev hatası: {e}"))?
}

#[tauri::command]
pub async fn close_floating_window(app: AppHandle, module_id: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        window_manager::close_floating_window(&app, &module_id)
    })
    .await
    .map_err(|e| format!("Pencere kapatma görev hatası: {e}"))?
}

#[tauri::command]
pub async fn dock_floating_window(app: AppHandle, module_id: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        window_manager::dock_floating_to_drawer(&app, &module_id)
    })
    .await
    .map_err(|e| format!("Adaya geri döndürme görev hatası: {e}"))?
}

#[tauri::command]
pub async fn show_notification_window(
    app: AppHandle,
    item_count: Option<usize>,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        window_manager::show_notification_toast(&app, item_count.unwrap_or(1))
    })
    .await
    .map_err(|e| format!("Bildirim penceresi görev hatası: {e}"))?
}

#[tauri::command]
pub async fn hide_notification_window(app: AppHandle) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || window_manager::hide_notification_toast(&app))
        .await
        .map_err(|e| format!("Bildirim gizleme görev hatası: {e}"))?
}

#[tauri::command]
pub async fn set_edge_position(app: AppHandle, position: EdgePosition) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        {
            let state = app.state::<AppState>();
            let mut settings = state.settings.lock().unwrap();
            settings.edge_position = position;
        }
        window_manager::position_windows_for_edge(&app, position).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| format!("Kenar hizalama görev hatası: {e}"))?
}

/// Frontend SQLite'dan ayarları okuduğunda veya değiştirdiğinde
/// Rust belleğini günceller, pencere pozisyonunu hizalar ve tüm pencerelere yayınlar.
#[tauri::command]
pub async fn sync_runtime_settings(
    app: AppHandle,
    settings: RuntimeSettings,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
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
    })
    .await
    .map_err(|e| format!("Ayar senkronizasyon görev hatası: {e}"))?
}

#[tauri::command]
pub fn get_runtime_settings(app: AppHandle) -> Result<RuntimeSettings, String> {
    let state = app.state::<AppState>();
    let settings = state.settings.lock().unwrap();
    Ok(settings.clone())
}

#[tauri::command]
pub async fn register_global_shortcuts(
    app: AppHandle,
    config: GlobalShortcutsConfig,
) -> Result<AppliedShortcutsResult, String> {
    tauri::async_runtime::spawn_blocking(move || shortcuts::apply_global_shortcuts(&app, &config))
        .await
        .map_err(|e| format!("Kısayol kayıt görev hatası: {e}"))?
}
