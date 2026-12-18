//! Düşük CPU tüketimli Native Windows Pano Dinleyicisi ve Pano Yazıcısı.
//! - `GetClipboardSequenceNumber` ile yalnızca pano gerçekten değiştiğinde okuma yapar.
//! - Metin (`text`), bağlantı (`link`) ve görselleri (`image`) otomatik sınıflandırır.
//! - Uygulamanın kendi "Kopyala" aksiyonlarından gelen tetiklemeleri `last_sequence` +
//!   `self_copy_hash` / `last_hash` çift katmanlı korumasıyla yoksayar (sonsuz döngü önleme).

use crate::state::AppState;
use chrono::Utc;
use image::{ImageFormat, RgbaImage};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::Ordering;
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager};
use uuid::Uuid;

pub const EVENT_CLIPBOARD_CAPTURED: &str = "kopis://clipboard-captured";

#[cfg(windows)]
const CF_UNICODETEXT_FMT: u32 = 13;
#[cfg(windows)]
const CF_DIB_FMT: u32 = 8;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CapturedClipboardPayload {
    pub id: String,
    pub item_type: String, // "text" | "link" | "image"
    pub content: Option<String>,
    pub file_path: Option<String>,
    pub content_hash: String,
    pub byte_size: u64,
    pub created_at: String,
}

/// Çift geçişli 64-bit FNV-1a ile hızlı ve deterministik içerik özeti (128-bit hex).
pub fn compute_content_hash(prefix: &str, bytes: &[u8]) -> String {
    const FNV_OFFSET_1: u64 = 0xcbf29ce484222325;
    const FNV_OFFSET_2: u64 = 0x84222325cbf29ce4;
    const FNV_PRIME: u64 = 0x00000100000001b3;

    let mut h1 = FNV_OFFSET_1;
    let mut h2 = FNV_OFFSET_2;

    for (idx, &b) in bytes.iter().enumerate() {
        h1 ^= b as u64;
        h1 = h1.wrapping_mul(FNV_PRIME);

        h2 ^= (b as u64).wrapping_add((idx as u64) & 0xff);
        h2 = h2.wrapping_mul(FNV_PRIME);
    }

    format!("{}:{:016x}{:016x}:{}", prefix, h1, h2, bytes.len())
}

fn compute_image_hash(width: u32, height: u32, rgba: &[u8]) -> String {
    let mut header_and_sample = Vec::with_capacity(16 + rgba.len().min(65_536));
    header_and_sample.extend_from_slice(&width.to_le_bytes());
    header_and_sample.extend_from_slice(&height.to_le_bytes());
    header_and_sample.extend_from_slice(&(rgba.len() as u64).to_le_bytes());

    // Büyük görsellerde düşük CPU için tüm pikselleri seyrek adımla örnekle
    let step = (rgba.len() / 32_768).max(1);
    for idx in (0..rgba.len()).step_by(step) {
        header_and_sample.push(rgba[idx]);
    }
    compute_content_hash("img", &header_and_sample)
}

/// Metnin bir URL olup olmadığını tespit eder.
pub fn classify_text_type(raw: &str) -> &'static str {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.chars().any(char::is_whitespace) {
        return "text";
    }

    let lower = trimmed.to_ascii_lowercase();
    let rest = if let Some(r) = lower.strip_prefix("https://") {
        r
    } else if let Some(r) = lower.strip_prefix("http://") {
        r
    } else {
        return "text";
    };

    let host = rest.split('/').next().unwrap_or("");
    if !host.is_empty() && (host.contains('.') || host.starts_with("localhost")) {
        "link"
    } else {
        "text"
    }
}

pub fn clipboard_storage_dir(app: &AppHandle, pinned: bool) -> Result<PathBuf, String> {
    let base = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("app_data_dir alınamadı: {e}"))?;
    let sub = if pinned { "pinned" } else { "temp" };
    let dir = base.join("clipboard").join(sub);
    fs::create_dir_all(&dir).map_err(|e| format!("Klasör oluşturulamadı: {e}"))?;
    Ok(dir)
}

/// Arka plan pano dinleyicisini başlatır.
pub fn start_clipboard_listener(app: AppHandle) {
    #[cfg(windows)]
    {
        // Başlangıçta mevcut sequence numarasını kaydet (açılışta eski panoyu tekrar eklememek için)
        let initial_seq =
            unsafe { windows::Win32::System::DataExchange::GetClipboardSequenceNumber() };
        app.state::<AppState>()
            .clipboard
            .last_sequence
            .store(initial_seq, Ordering::SeqCst);

        tauri::async_runtime::spawn(async move {
            loop {
                tokio::time::sleep(Duration::from_millis(450)).await;

                let current_seq =
                    unsafe { windows::Win32::System::DataExchange::GetClipboardSequenceNumber() };
                if current_seq == 0 {
                    continue;
                }

                let prev_seq = app
                    .state::<AppState>()
                    .clipboard
                    .last_sequence
                    .swap(current_seq, Ordering::SeqCst);

                if current_seq == prev_seq {
                    continue;
                }

                if let Some(payload) = inspect_windows_clipboard(&app) {
                    let _ = app.emit(EVENT_CLIPBOARD_CAPTURED, &payload);
                }
            }
        });
    }

    #[cfg(not(windows))]
    {
        let _ = app;
    }
}

#[cfg(windows)]
struct ClipboardSession;

#[cfg(windows)]
impl ClipboardSession {
    fn open() -> Result<Self, String> {
        use windows::Win32::Foundation::HWND;
        use windows::Win32::System::DataExchange::OpenClipboard;

        for attempt in 0..4 {
            if unsafe { OpenClipboard(HWND::default()) }.is_ok() {
                return Ok(Self);
            }
            if attempt < 3 {
                std::thread::sleep(Duration::from_millis(20));
            }
        }
        Err("Pano başka bir işlem tarafından kullanılıyor".to_string())
    }
}

#[cfg(windows)]
impl Drop for ClipboardSession {
    fn drop(&mut self) {
        unsafe {
            let _ = windows::Win32::System::DataExchange::CloseClipboard();
        }
    }
}

#[cfg(windows)]
struct GlobalLockGuard(windows::Win32::Foundation::HGLOBAL);

#[cfg(windows)]
impl Drop for GlobalLockGuard {
    fn drop(&mut self) {
        unsafe {
            let _ = windows::Win32::System::Memory::GlobalUnlock(self.0);
        }
    }
}

/// Hash kontrolü yapar; uygulama içi kopya veya ardışık aynı içerikse `true` (yoksay) döner.
fn should_skip_hash(state: &AppState, hash: &str) -> bool {
    {
        let mut self_hash = state.clipboard.self_copy_hash.lock().unwrap();
        if self_hash.as_deref() == Some(hash) {
            *self_hash = None;
            let mut last = state.clipboard.last_hash.lock().unwrap();
            *last = Some(hash.to_string());
            return true;
        }
    }

    let mut last = state.clipboard.last_hash.lock().unwrap();
    if last.as_deref() == Some(hash) {
        return true;
    }
    *last = Some(hash.to_string());
    false
}

#[cfg(windows)]
fn inspect_windows_clipboard(app: &AppHandle) -> Option<CapturedClipboardPayload> {
    use windows::Win32::Foundation::HGLOBAL;
    use windows::Win32::Graphics::Gdi::BITMAPINFOHEADER;
    use windows::Win32::System::DataExchange::{GetClipboardData, IsClipboardFormatAvailable};
    use windows::Win32::System::Memory::{GlobalLock, GlobalSize};

    let _session = ClipboardSession::open().ok()?;
    let state = app.state::<AppState>();

    // 1. Önce metin / URL kontrolü
    if unsafe { IsClipboardFormatAvailable(CF_UNICODETEXT_FMT) }.is_ok() {
        let handle = unsafe { GetClipboardData(CF_UNICODETEXT_FMT) }.ok()?;
        if !handle.0.is_null() {
            let hglobal = HGLOBAL(handle.0);
            let byte_len = unsafe { GlobalSize(hglobal) };
            if byte_len >= 2 {
                let ptr = unsafe { GlobalLock(hglobal) } as *const u16;
                if !ptr.is_null() {
                    let _unlock = GlobalLockGuard(hglobal);
                    let u16_len = byte_len / 2;
                    let slice = unsafe { std::slice::from_raw_parts(ptr, u16_len) };
                    let nul_pos = slice.iter().position(|&c| c == 0).unwrap_or(u16_len);
                    let text = String::from_utf16_lossy(&slice[..nul_pos]);

                    if !text.trim().is_empty() {
                        let hash = compute_content_hash("text", text.as_bytes());
                        if should_skip_hash(&state, &hash) {
                            return None;
                        }

                        let item_type = classify_text_type(&text).to_string();
                        let size = text.as_bytes().len() as u64;
                        return Some(CapturedClipboardPayload {
                            id: Uuid::new_v4().to_string(),
                            item_type,
                            content: Some(text),
                            file_path: None,
                            content_hash: hash,
                            byte_size: size,
                            created_at: Utc::now().format("%Y-%m-%d %H:%M:%S").to_string(),
                        });
                    }
                }
            }
        }
    }

    // 2. Görsel (CF_DIB) kontrolü
    if unsafe { IsClipboardFormatAvailable(CF_DIB_FMT) }.is_ok() {
        let handle = unsafe { GetClipboardData(CF_DIB_FMT) }.ok()?;
        if !handle.0.is_null() {
            let hglobal = HGLOBAL(handle.0);
            let total_size = unsafe { GlobalSize(hglobal) };
            if total_size > std::mem::size_of::<BITMAPINFOHEADER>() {
                let base_ptr = unsafe { GlobalLock(hglobal) } as *const u8;
                if !base_ptr.is_null() {
                    let _unlock = GlobalLockGuard(hglobal);
                    let raw_dib = unsafe { std::slice::from_raw_parts(base_ptr, total_size) };
                    let (width, height, rgba) = decode_dib_to_rgba(raw_dib)?;

                    let hash = compute_image_hash(width, height, &rgba);
                    if should_skip_hash(&state, &hash) {
                        return None;
                    }

                    let img = RgbaImage::from_raw(width, height, rgba)?;
                    let dir = clipboard_storage_dir(app, false).ok()?;
                    let id = Uuid::new_v4().to_string();
                    let file_path = dir.join(format!("clip_{id}.png"));
                    img.save_with_format(&file_path, ImageFormat::Png).ok()?;

                    let byte_size = fs::metadata(&file_path).map(|m| m.len()).unwrap_or(0);
                    return Some(CapturedClipboardPayload {
                        id,
                        item_type: "image".to_string(),
                        content: Some(format!("{width}×{height}")),
                        file_path: Some(file_path.to_string_lossy().to_string()),
                        content_hash: hash,
                        byte_size,
                        created_at: Utc::now().format("%Y-%m-%d %H:%M:%S").to_string(),
                    });
                }
            }
        }
    }

    None
}

#[cfg(windows)]
fn decode_dib_to_rgba(dib: &[u8]) -> Option<(u32, u32, Vec<u8>)> {
    use windows::Win32::Graphics::Gdi::BITMAPINFOHEADER;

    if dib.len() < std::mem::size_of::<BITMAPINFOHEADER>() {
        return None;
    }

    let header = unsafe { std::ptr::read_unaligned(dib.as_ptr() as *const BITMAPINFOHEADER) };
    let bit_count = header.biBitCount;
    if header.biWidth <= 0 || header.biHeight == 0 || (bit_count != 24 && bit_count != 32) {
        return None;
    }
    // BI_RGB (0) veya BI_BITFIELDS (3)
    if header.biCompression != 0 && header.biCompression != 3 {
        return None;
    }

    let width = header.biWidth as usize;
    let top_down = header.biHeight < 0;
    let height = header.biHeight.unsigned_abs() as usize;
    if width > 16_384 || height > 16_384 {
        return None;
    }

    let mut pixel_offset = header.biSize as usize + (header.biClrUsed as usize * 4);
    if header.biSize == 40 && header.biCompression == 3 {
        pixel_offset += 12; // 3 DWORD renk maskesi
    }

    let stride = ((width * (bit_count as usize) + 31) / 32) * 4;
    let required = pixel_offset.checked_add(stride.checked_mul(height)?)?;
    if dib.len() < required {
        return None;
    }

    let pixels = &dib[pixel_offset..required];
    let mut rgba = vec![255u8; width * height * 4];
    let mut any_non_zero_alpha = false;

    for y in 0..height {
        let src_y = if top_down { y } else { height - 1 - y };
        let src_row = &pixels[src_y * stride..];
        let dst_row = &mut rgba[y * width * 4..(y + 1) * width * 4];

        if bit_count == 32 {
            for x in 0..width {
                let b = src_row[x * 4];
                let g = src_row[x * 4 + 1];
                let r = src_row[x * 4 + 2];
                let a = src_row[x * 4 + 3];
                if a != 0 {
                    any_non_zero_alpha = true;
                }
                dst_row[x * 4] = r;
                dst_row[x * 4 + 1] = g;
                dst_row[x * 4 + 2] = b;
                dst_row[x * 4 + 3] = a;
            }
        } else {
            for x in 0..width {
                dst_row[x * 4] = src_row[x * 3 + 2];
                dst_row[x * 4 + 1] = src_row[x * 3 + 1];
                dst_row[x * 4 + 2] = src_row[x * 3];
                dst_row[x * 4 + 3] = 255;
            }
        }
    }

    // Birçok Win32 uygulaması opak 32-bit DIB'lerde alfa kanalını tamamen 0 bırakır
    if bit_count == 32 && !any_non_zero_alpha {
        for chunk in rgba.chunks_exact_mut(4) {
            chunk[3] = 255;
        }
    }

    Some((width as u32, height as u32, rgba))
}

/// Metni sistem panosuna yazar ve kendi dinleyicimizin mükerrer yakalamasını engeller.
pub fn write_text_to_clipboard(app: &AppHandle, text: &str) -> Result<(), String> {
    #[cfg(windows)]
    {
        use windows::Win32::Foundation::HANDLE;
        use windows::Win32::System::DataExchange::{
            EmptyClipboard, GetClipboardSequenceNumber, SetClipboardData,
        };
        use windows::Win32::System::Memory::{
            GlobalAlloc, GlobalLock, GlobalUnlock, GMEM_MOVEABLE,
        };

        let hash = compute_content_hash("text", text.as_bytes());
        let state = app.state::<AppState>();
        {
            *state.clipboard.self_copy_hash.lock().unwrap() = Some(hash.clone());
            *state.clipboard.last_hash.lock().unwrap() = Some(hash);
        }

        let mut utf16: Vec<u16> = text.encode_utf16().collect();
        utf16.push(0);
        let byte_len = utf16.len() * 2;

        let _session = ClipboardSession::open()?;
        unsafe {
            EmptyClipboard().map_err(|e| format!("EmptyClipboard hatası: {e}"))?;
            let hmem = GlobalAlloc(GMEM_MOVEABLE, byte_len)
                .map_err(|e| format!("GlobalAlloc hatası: {e}"))?;
            let dst = GlobalLock(hmem) as *mut u16;
            if dst.is_null() {
                return Err("GlobalLock başarısız".to_string());
            }
            std::ptr::copy_nonoverlapping(utf16.as_ptr(), dst, utf16.len());
            let _ = GlobalUnlock(hmem);

            SetClipboardData(CF_UNICODETEXT_FMT, HANDLE(hmem.0))
                .map_err(|e| format!("SetClipboardData hatası: {e}"))?;
        }

        let seq = unsafe { GetClipboardSequenceNumber() };
        state.clipboard.last_sequence.store(seq, Ordering::SeqCst);
        Ok(())
    }

    #[cfg(not(windows))]
    {
        let _ = (app, text);
        Err("Bu platform desteklenmiyor".to_string())
    }
}

/// Diskteki görseli (pano görseli veya ekran görüntüsü) sistem panosuna yazar.
pub fn write_image_to_clipboard(app: &AppHandle, file_path: &Path) -> Result<(), String> {
    #[cfg(windows)]
    {
        use windows::Win32::Foundation::HANDLE;
        use windows::Win32::Graphics::Gdi::{BITMAPINFOHEADER, BI_RGB};
        use windows::Win32::System::DataExchange::{
            EmptyClipboard, GetClipboardSequenceNumber, SetClipboardData,
        };
        use windows::Win32::System::Memory::{
            GlobalAlloc, GlobalLock, GlobalUnlock, GMEM_MOVEABLE,
        };

        let dyn_img = image::open(file_path)
            .map_err(|e| format!("Görsel okunamadı ({}): {e}", file_path.display()))?;
        let rgba_img = dyn_img.to_rgba8();
        let (width, height) = rgba_img.dimensions();
        let rgba = rgba_img.as_raw();

        let hash = compute_image_hash(width, height, rgba);
        let state = app.state::<AppState>();
        {
            *state.clipboard.self_copy_hash.lock().unwrap() = Some(hash.clone());
            *state.clipboard.last_hash.lock().unwrap() = Some(hash);
        }

        let header = BITMAPINFOHEADER {
            biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
            biWidth: width as i32,
            biHeight: height as i32, // Standart bottom-up DIB
            biPlanes: 1,
            biBitCount: 32,
            biCompression: BI_RGB.0,
            biSizeImage: width * height * 4,
            biXPelsPerMeter: 0,
            biYPelsPerMeter: 0,
            biClrUsed: 0,
            biClrImportant: 0,
        };

        let header_size = std::mem::size_of::<BITMAPINFOHEADER>();
        let pixel_bytes = (width as usize) * (height as usize) * 4;
        let total_bytes = header_size + pixel_bytes;

        let _session = ClipboardSession::open()?;
        unsafe {
            EmptyClipboard().map_err(|e| format!("EmptyClipboard hatası: {e}"))?;
            let hmem = GlobalAlloc(GMEM_MOVEABLE, total_bytes)
                .map_err(|e| format!("GlobalAlloc hatası: {e}"))?;
            let dst = GlobalLock(hmem) as *mut u8;
            if dst.is_null() {
                return Err("GlobalLock başarısız".to_string());
            }

            std::ptr::copy_nonoverlapping(
                &header as *const BITMAPINFOHEADER as *const u8,
                dst,
                header_size,
            );

            // RGBA (top-down) -> BGRA (bottom-up) dönüşümü
            let pixel_dst = std::slice::from_raw_parts_mut(dst.add(header_size), pixel_bytes);
            let w = width as usize;
            let h = height as usize;
            for y in 0..h {
                let src_row = &rgba[y * w * 4..(y + 1) * w * 4];
                let dst_y = h - 1 - y;
                let dst_row = &mut pixel_dst[dst_y * w * 4..(dst_y + 1) * w * 4];
                for x in 0..w {
                    dst_row[x * 4] = src_row[x * 4 + 2]; // B
                    dst_row[x * 4 + 1] = src_row[x * 4 + 1]; // G
                    dst_row[x * 4 + 2] = src_row[x * 4]; // R
                    dst_row[x * 4 + 3] = src_row[x * 4 + 3]; // A
                }
            }

            let _ = GlobalUnlock(hmem);
            SetClipboardData(CF_DIB_FMT, HANDLE(hmem.0))
                .map_err(|e| format!("SetClipboardData hatası: {e}"))?;
        }

        let seq = unsafe { GetClipboardSequenceNumber() };
        state.clipboard.last_sequence.store(seq, Ordering::SeqCst);
        Ok(())
    }

    #[cfg(not(windows))]
    {
        let _ = (app, file_path);
        Err("Bu platform desteklenmiyor".to_string())
    }
}
