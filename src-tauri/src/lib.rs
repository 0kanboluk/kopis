pub mod commands;
pub mod db;
pub mod phase2;
pub mod services;
pub mod state;
pub mod tray;
pub mod window_manager;

use services::{cleanup_scheduler, clipboard_listener, shortcuts};
use state::AppState;
use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(AppState::default())
        .plugin(
            tauri_plugin_sql::Builder::default()
                .add_migrations("sqlite:kopis.db", db::migrations())
                .build(),
        )
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            Some(vec!["--hidden"]),
        ))
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let handle = app.handle();

            // 1. System Tray başlatma
            tray::setup_tray(handle)?;

            // 2. Başlangıç kenar pozisyonunu uygula (SQLite yüklendikten sonra frontend tekrar senkronlar)
            let initial_edge = {
                let state = handle.state::<AppState>();
                let settings = state.settings.lock().unwrap();
                settings.edge_position
            };
            let _ = window_manager::position_windows_for_edge(handle, initial_edge);

            // 3. Varsayılan global kısayolları kaydet (frontend SQLite'dan kullanıcı kısayollarını okuyunca günceller)
            let _ = shortcuts::apply_global_shortcuts(
                handle,
                &shortcuts::GlobalShortcutsConfig::default(),
            );

            // 4. Drawer penceresi odak kaybettiğinde (dışarı tıklandığında) yumuşak kapanır
            if let Some(drawer) = handle.get_webview_window(window_manager::DRAWER_LABEL) {
                let app_handle = handle.clone();
                drawer.on_window_event(move |event| {
                    if let tauri::WindowEvent::Focused(false) = event {
                        window_manager::schedule_hide_drawer(app_handle.clone(), 160);
                    }
                });
            }

            // 5. Native pano dinleyicisi ve periyodik temizlik planlayıcısını başlat
            clipboard_listener::start_clipboard_listener(handle.clone());
            cleanup_scheduler::start_periodic_cleanup(handle.clone());

            // 6. Beklenmedik kapanmalara karşı açılışta 'on_shutdown' + süresi dolan öğeleri temizle
            cleanup_scheduler::emit_cleanup_request(handle, "startup");

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::system::get_system_metrics,
            commands::window::toggle_drawer,
            commands::window::show_drawer,
            commands::window::hide_drawer,
            commands::window::schedule_hide_drawer,
            commands::window::cancel_scheduled_hide,
            commands::window::create_floating_window,
            commands::window::close_floating_window,
            commands::window::dock_floating_window,
            commands::window::show_notification_window,
            commands::window::hide_notification_window,
            commands::window::set_edge_position,
            commands::window::sync_runtime_settings,
            commands::window::get_runtime_settings,
            commands::window::register_global_shortcuts,
            commands::media::get_media_state,
            commands::media::media_control,
            commands::converter::convert_image,
            commands::converter::convert_images,
            commands::converter::images_to_pdf,
            commands::converter::get_pdf_page_count,
            commands::converter::merge_pdfs,
            commands::converter::split_pdf,
            commands::converter::reveal_in_folder,
            commands::clipboard::trigger_clipboard_cleanup,
            commands::clipboard::copy_text_to_clipboard,
            commands::clipboard::copy_image_to_clipboard,
            commands::clipboard::capture_screenshot,
            commands::clipboard::set_media_file_pinned,
            commands::clipboard::delete_storage_files,
            commands::clipboard::read_image_preview,
        ])
        .run(tauri::generate_context!())
        .expect("Kopis başlatılırken hata oluştu");
}
