//! Arka plan servisleri (Faz 1):
//! - clipboard_listener: Native Windows pano değişiklik dinleyicisi (metin, link, görsel)
//! - screenshot: Ekran görüntüsü yakalama ve geçici kova yönetimi
//! - fullscreen_guard: Tam ekran uygulama/oyun algılayıcı (hover tetiklemeyi durdurur)
//! - cleanup_scheduler: Retention politikasına göre periyodik temizlik
//! - shortcuts: Global kısayol kayıt ve çakışma yedekleme yöneticisi

pub mod cleanup_scheduler;
pub mod clipboard_listener;
pub mod fullscreen_guard;
pub mod screenshot;
pub mod shortcuts;
