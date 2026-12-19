use crate::services::{cleanup_scheduler, screenshot};
use crate::state::AppState;
use crate::window_manager;
use std::time::Duration;
use tauri::{
    menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager,
};

pub const EVENT_SETTINGS_UPDATED: &str = "kopis://settings-updated";
pub const TRAY_FULLSCREEN_GUARD_ID: &str = "toggle_fullscreen_guard";

/// System Tray ikonu ve sağ tık menüsü:
/// - Sol tık: Çekmeceyi aç/kapat
/// - Sağ tık menüsü: Çekmeceyi Göster/Gizle, Ekran Görüntüsü Al, Ayarlar, Tam Ekran Koruması (Toggle), Çıkış
pub fn setup_tray(app: &AppHandle) -> tauri::Result<()> {
    let show_item = MenuItem::with_id(
        app,
        "toggle_drawer",
        "Çekmeceyi Göster / Gizle",
        true,
        None::<&str>,
    )?;
    let screenshot_item =
        MenuItem::with_id(app, "screenshot", "Ekran Görüntüsü Al", true, None::<&str>)?;
    let settings_item = MenuItem::with_id(app, "settings", "Ayarlar", true, None::<&str>)?;
    let initial_guard = {
        let state = app.state::<AppState>();
        let settings = state.settings.lock().unwrap();
        settings.fullscreen_guard
    };
    let fullscreen_guard_item = CheckMenuItem::with_id(
        app,
        TRAY_FULLSCREEN_GUARD_ID,
        "Tam Ekran Koruması",
        true,
        initial_guard,
        None::<&str>,
    )?;
    let separator = PredefinedMenuItem::separator(app)?;
    let quit_item = MenuItem::with_id(app, "quit", "Çıkış", true, None::<&str>)?;

    let menu = Menu::with_items(
        app,
        &[
            &show_item,
            &screenshot_item,
            &settings_item,
            &fullscreen_guard_item,
            &separator,
            &quit_item,
        ],
    )?;

    let guard_item_clone = fullscreen_guard_item.clone();

    let handle_menu = move |app: &AppHandle, event: tauri::menu::MenuEvent| match event.id.as_ref()
    {
        "toggle_drawer" => {
            let app_handle = app.clone();
            tauri::async_runtime::spawn_blocking(move || {
                let _ = window_manager::toggle_drawer(&app_handle);
            });
        }
        "screenshot" => {
            let app_handle = app.clone();
            tauri::async_runtime::spawn(async move {
                let _ = screenshot::capture_screen(app_handle).await;
            });
        }
        "settings" => {
            let app_handle = app.clone();
            tauri::async_runtime::spawn_blocking(move || {
                let _ = window_manager::open_module(&app_handle, "settings");
            });
        }
        TRAY_FULLSCREEN_GUARD_ID => {
            let next_settings = {
                let state = app.state::<AppState>();
                let mut settings = state.settings.lock().unwrap();
                settings.fullscreen_guard = !settings.fullscreen_guard;
                settings.clone()
            };
            let _ = guard_item_clone.set_checked(next_settings.fullscreen_guard);
            let _ = app.emit(EVENT_SETTINGS_UPDATED, &next_settings);
        }
        "quit" => {
            app.state::<AppState>()
                .is_quitting
                .store(true, std::sync::atomic::Ordering::SeqCst);
            cleanup_scheduler::emit_cleanup_request(app, "shutdown");
            let app_handle = app.clone();
            tauri::async_runtime::spawn(async move {
                tokio::time::sleep(Duration::from_millis(250)).await;
                app_handle.exit(0);
            });
        }
        _ => {}
    };

    // tauri.conf.json içinde "kopis-tray" tanımlıysa Tauri otomatik oluşturur;
    // ikinci bir ikon oluşturmamak için mevcut ikonu yapılandırıyoruz.
    if let Some(existing_tray) = app.tray_by_id("kopis-tray") {
        existing_tray.set_menu(Some(menu))?;
        existing_tray.set_show_menu_on_left_click(false)?;
        existing_tray.set_tooltip(Some("Kopis — Masaüstü Verimlilik Merkezi"))?;
        existing_tray.on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                let handle = tray.app_handle().clone();
                tauri::async_runtime::spawn_blocking(move || {
                    let _ = window_manager::toggle_drawer(&handle);
                });
            }
        });
        existing_tray.on_menu_event(handle_menu);
    } else {
        let mut builder = TrayIconBuilder::with_id("kopis-tray")
            .menu(&menu)
            .show_menu_on_left_click(false)
            .tooltip("Kopis — Masaüstü Verimlilik Merkezi");

        if let Some(icon) = app.default_window_icon().cloned() {
            builder = builder.icon(icon);
        }

        let _tray = builder
            .on_tray_icon_event(|tray, event| {
                if let TrayIconEvent::Click {
                    button: MouseButton::Left,
                    button_state: MouseButtonState::Up,
                    ..
                } = event
                {
                    let handle = tray.app_handle().clone();
                    tauri::async_runtime::spawn_blocking(move || {
                        let _ = window_manager::toggle_drawer(&handle);
                    });
                }
            })
            .on_menu_event(handle_menu)
            .build(app)?;
    }

    Ok(())
}
