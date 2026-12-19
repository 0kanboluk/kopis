//! Global kısayol kayıt ve yönetim servisi (`tauri-plugin-global-shortcut`).
//! Varsayılan kısayollar:
//! - Çekmeceyi Aç/Kapat: `Alt+Space` (çakışma olursa otomatik `Ctrl+Alt+K` yedeği)
//! - Ekran Görüntüsü Al: `Alt+Shift+S`
//! - Pano Sekmesini Doğrudan Aç: `Alt+Shift+V`

use crate::services::screenshot;
use crate::window_manager;
use serde::{Deserialize, Serialize};
use tauri::AppHandle;
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};

pub const FALLBACK_TOGGLE_SHORTCUT: &str = "Ctrl+Alt+K";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GlobalShortcutsConfig {
    pub toggle_drawer: String,
    pub screenshot: String,
    pub clipboard: String,
}

impl Default for GlobalShortcutsConfig {
    fn default() -> Self {
        Self {
            toggle_drawer: "Alt+Space".to_string(),
            screenshot: "Alt+Shift+S".to_string(),
            clipboard: "Alt+Shift+V".to_string(),
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppliedShortcutsResult {
    pub toggle_drawer: String,
    pub screenshot: String,
    pub clipboard: String,
    pub fallback_used: bool,
    pub warnings: Vec<String>,
}

pub fn apply_global_shortcuts(
    app: &AppHandle,
    config: &GlobalShortcutsConfig,
) -> Result<AppliedShortcutsResult, String> {
    let gs = app.global_shortcut();
    let _ = gs.unregister_all();

    let mut effective_toggle = config.toggle_drawer.trim().to_string();
    let mut fallback_used = false;
    let mut warnings = Vec::new();

    // 1. Çekmeceyi Aç / Kapat
    if !effective_toggle.is_empty() {
        let reg_res = gs.on_shortcut(effective_toggle.as_str(), |app_handle, _sc, event| {
            if event.state == ShortcutState::Pressed {
                let handle = app_handle.clone();
                tauri::async_runtime::spawn_blocking(move || {
                    let _ = window_manager::toggle_drawer(&handle);
                });
            }
        });

        if let Err(err) = reg_res {
            if effective_toggle.eq_ignore_ascii_case("Alt+Space") {
                // Alt+Space sistem tarafından tutuluyorsa Ctrl+Alt+K yedeğine geç
                match gs.on_shortcut(FALLBACK_TOGGLE_SHORTCUT, |app_handle, _sc, event| {
                    if event.state == ShortcutState::Pressed {
                        let handle = app_handle.clone();
                        tauri::async_runtime::spawn_blocking(move || {
                            let _ = window_manager::toggle_drawer(&handle);
                        });
                    }
                }) {
                    Ok(()) => {
                        effective_toggle = FALLBACK_TOGGLE_SHORTCUT.to_string();
                        fallback_used = true;
                        warnings.push(format!(
                            "Alt+Space çakıştığı için {FALLBACK_TOGGLE_SHORTCUT} atandı"
                        ));
                    }
                    Err(fb_err) => {
                        return Err(format!("Çekmece kısayolu kaydedilemedi: {fb_err}"));
                    }
                }
            } else {
                return Err(format!(
                    "'{effective_toggle}' kısayolu kullanılamıyor veya başka bir uygulamayla çakışıyor ({err})"
                ));
            }
        }
    }

    // 2. Ekran Görüntüsü Al
    let shot_sc = config.screenshot.trim().to_string();
    if !shot_sc.is_empty() {
        gs.on_shortcut(shot_sc.as_str(), |app_handle, _sc, event| {
            if event.state == ShortcutState::Pressed {
                let handle = app_handle.clone();
                tauri::async_runtime::spawn(async move {
                    let _ = screenshot::capture_screen(handle).await;
                });
            }
        })
        .map_err(|err| format!("'{shot_sc}' ekran görüntüsü kısayolu kaydedilemedi ({err})"))?;
    }

    // 3. Pano Sekmesini Doğrudan Aç
    let clip_sc = config.clipboard.trim().to_string();
    if !clip_sc.is_empty() {
        gs.on_shortcut(clip_sc.as_str(), |app_handle, _sc, event| {
            if event.state == ShortcutState::Pressed {
                let handle = app_handle.clone();
                tauri::async_runtime::spawn_blocking(move || {
                    let _ = window_manager::open_module(&handle, "clipboard");
                });
            }
        })
        .map_err(|err| format!("'{clip_sc}' pano kısayolu kaydedilemedi ({err})"))?;
    }

    Ok(AppliedShortcutsResult {
        toggle_drawer: effective_toggle,
        screenshot: shot_sc,
        clipboard: clip_sc,
        fallback_used,
        warnings,
    })
}
