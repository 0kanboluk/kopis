//! Pano ve ekran görüntüsü otomatik temizleme planlayıcısı.
//!
//! Kural:
//! - `is_pinned = 1` olan öğeler ASLA otomatik silinmez.
//! - `clipboard_retention = 'on_shutdown'` seçiliyse:
//!     1) Normal uygulama kapanışında (System Tray -> Çıkış / exit isteği) temizlenir.
//!     2) Beklenmedik kapanmalara karşı uygulama HER AÇILDIĞINDA da temizlenir.
//! - Diğer süre seçeneklerinde (`1h`, `3h`, `8h`, `12h`, `24h`) süresi dolan öğeler
//!   arka planda periyodik olarak temizlenir.

use std::time::Duration;
use tauri::{AppHandle, Emitter};

pub const EVENT_RUN_CLEANUP: &str = "kopis://run-clipboard-cleanup";

/// Frontend SQLite yöneticisine temizlik sinyali gönderir.
/// `reason`: `"startup"` | `"shutdown"` | `"scheduled"` | `"manual"`
pub fn emit_cleanup_request(app: &AppHandle, reason: &str) {
    let _ = app.emit(EVENT_RUN_CLEANUP, reason);
}

/// Dakikada bir süresi dolan (`expires_at <= now` ve `is_pinned = 0`) öğeleri temizletir.
pub fn start_periodic_cleanup(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        loop {
            tokio::time::sleep(Duration::from_secs(60)).await;
            emit_cleanup_request(&app, "scheduled");
        }
    });
}
