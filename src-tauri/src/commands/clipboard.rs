use crate::services::{
    cleanup_scheduler, clipboard_listener,
    screenshot::{self, CapturedScreenshotPayload, RelocatedMediaPaths},
};
use std::path::Path;
use tauri::AppHandle;

/// Temizlik isteğini aktif WebView SQLite katmanına yayınlar.
/// `reason`: `"startup"` | `"shutdown"` | `"scheduled"` | `"manual"`
#[tauri::command]
pub fn trigger_clipboard_cleanup(app: AppHandle, reason: Option<String>) -> Result<bool, String> {
    let trigger_reason = reason.unwrap_or_else(|| "manual".to_string());
    cleanup_scheduler::emit_cleanup_request(&app, &trigger_reason);
    Ok(true)
}

#[tauri::command]
pub fn copy_text_to_clipboard(app: AppHandle, text: String) -> Result<(), String> {
    clipboard_listener::write_text_to_clipboard(&app, &text)
}

#[tauri::command]
pub fn copy_image_to_clipboard(app: AppHandle, file_path: String) -> Result<(), String> {
    clipboard_listener::write_image_to_clipboard(&app, Path::new(&file_path))
}

#[tauri::command]
pub async fn capture_screenshot(app: AppHandle) -> Result<CapturedScreenshotPayload, String> {
    screenshot::capture_screen(app).await
}

#[tauri::command]
pub fn set_media_file_pinned(
    app: AppHandle,
    file_path: String,
    thumbnail_path: Option<String>,
    category: String,
    pinned: bool,
) -> Result<RelocatedMediaPaths, String> {
    screenshot::relocate_media_file(
        &app,
        &file_path,
        thumbnail_path.as_deref(),
        &category,
        pinned,
    )
}

#[tauri::command]
pub fn delete_storage_files(app: AppHandle, paths: Vec<String>) -> Result<u32, String> {
    screenshot::delete_managed_files(&app, &paths)
}

#[tauri::command]
pub fn read_image_preview(app: AppHandle, file_path: String) -> Result<String, String> {
    screenshot::read_image_as_data_url(&app, &file_path)
}
