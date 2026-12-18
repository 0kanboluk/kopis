//! Ekran görüntüsü yakalama ve geçici / kalıcı medya dosyası yaşam döngüsü servisi.
//! - Geçici görüntüler `app_data_dir/screenshots/temp/` dizinine kaydedilir.
//! - "Kalıcı Yap" aksiyonunda dosya `app_data_dir/screenshots/pinned/` dizinine taşınır.
//! - Silme ve otomatik temizlik işlemlerinde yalnızca `app_data_dir` altındaki dosyalar silinir.

use crate::window_manager;
use base64::{engine::general_purpose::STANDARD as BASE64_STANDARD, Engine as _};
use chrono::Utc;
use image::{DynamicImage, ImageFormat, RgbaImage};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager};
use uuid::Uuid;

pub const EVENT_SCREENSHOT_CAPTURED: &str = "kopis://screenshot-captured";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CapturedScreenshotPayload {
    pub id: String,
    pub file_path: String,
    pub thumbnail_path: String,
    pub width: u32,
    pub height: u32,
    pub byte_size: u64,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RelocatedMediaPaths {
    pub file_path: String,
    pub thumbnail_path: Option<String>,
}

pub fn media_storage_dir(app: &AppHandle, category: &str, pinned: bool) -> Result<PathBuf, String> {
    let folder = match category {
        "screenshots" | "screenshot" => "screenshots",
        "clipboard" => "clipboard",
        other => return Err(format!("Geçersiz medya kategorisi: {other}")),
    };

    let base = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("app_data_dir alınamadı: {e}"))?;
    let bucket = if pinned { "pinned" } else { "temp" };
    let dir = base.join(folder).join(bucket);
    fs::create_dir_all(&dir).map_err(|e| format!("Dizin oluşturulamadı: {e}"))?;
    Ok(dir)
}

/// Güvenlik sınırı: yalnızca uygulamanın kendi `app_data_dir` dizini içindeki dosyalara izin verir.
fn ensure_inside_app_data(app: &AppHandle, target: &Path) -> Result<PathBuf, String> {
    let base = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("app_data_dir alınamadı: {e}"))?;
    fs::create_dir_all(&base).map_err(|e| format!("app_data_dir oluşturulamadı: {e}"))?;

    let canon_base = fs::canonicalize(&base).unwrap_or(base);
    let canon_target = fs::canonicalize(target).map_err(|e| format!("Dosya bulunamadı: {e}"))?;

    if !canon_target.starts_with(&canon_base) {
        return Err("Güvenlik engeli: app_data_dir dışındaki dosyaya erişilemez".to_string());
    }
    Ok(canon_target)
}

/// Birincil ekranın görüntüsünü yakalar, PNG + küçük önizleme kaydeder ve olayı yayınlar.
pub async fn capture_screen(app: AppHandle) -> Result<CapturedScreenshotPayload, String> {
    // Çekmece açıksa ekran görüntüsüne girmemesi için geçici olarak gizle
    let was_drawer_visible = app
        .get_webview_window(window_manager::DRAWER_LABEL)
        .and_then(|w| w.is_visible().ok())
        .unwrap_or(false);

    if was_drawer_visible {
        let _ = window_manager::hide_drawer(&app);
        tokio::time::sleep(Duration::from_millis(150)).await;
    }

    let capture_result = capture_primary_monitor_rgba(&app);

    if was_drawer_visible {
        let _ = window_manager::show_drawer(&app, false);
    }

    let (width, height, rgba) = capture_result?;
    let img = RgbaImage::from_raw(width, height, rgba)
        .ok_or_else(|| "Ekran görüntüsü tamponu oluşturulamadı".to_string())?;

    let temp_dir = media_storage_dir(&app, "screenshots", false)?;
    let id = Uuid::new_v4().to_string();
    let short_id = &id[..8];
    let stamp = Utc::now().format("%Y%m%d_%H%M%S");

    let file_path = temp_dir.join(format!("shot_{stamp}_{short_id}.png"));
    let thumb_path = temp_dir.join(format!("shot_{stamp}_{short_id}_thumb.png"));

    let dyn_img = DynamicImage::ImageRgba8(img);
    dyn_img
        .save_with_format(&file_path, ImageFormat::Png)
        .map_err(|e| format!("Ekran görüntüsü kaydedilemedi: {e}"))?;

    let thumb = dyn_img.thumbnail(360, 240);
    thumb
        .save_with_format(&thumb_path, ImageFormat::Png)
        .map_err(|e| format!("Önizleme kaydedilemedi: {e}"))?;

    let byte_size = fs::metadata(&file_path).map(|m| m.len()).unwrap_or(0);

    let payload = CapturedScreenshotPayload {
        id,
        file_path: file_path.to_string_lossy().to_string(),
        thumbnail_path: thumb_path.to_string_lossy().to_string(),
        width,
        height,
        byte_size,
        created_at: Utc::now().format("%Y-%m-%d %H:%M:%S").to_string(),
    };

    let _ = app.emit(EVENT_SCREENSHOT_CAPTURED, &payload);
    Ok(payload)
}

#[cfg(windows)]
fn capture_primary_monitor_rgba(app: &AppHandle) -> Result<(u32, u32, Vec<u8>), String> {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::Graphics::Gdi::{
        BitBlt, CreateCompatibleBitmap, CreateCompatibleDC, DeleteDC, DeleteObject, GetDC,
        GetDIBits, ReleaseDC, SelectObject, BITMAPINFO, BITMAPINFOHEADER, BI_RGB, DIB_RGB_COLORS,
        HGDIOBJ, SRCCOPY,
    };
    use windows::Win32::UI::WindowsAndMessaging::{GetSystemMetrics, SM_CXSCREEN, SM_CYSCREEN};

    let (x, y, width, height) = match app.primary_monitor().ok().flatten() {
        Some(mon) => {
            let pos = mon.position();
            let size = mon.size();
            (pos.x, pos.y, size.width as i32, size.height as i32)
        }
        None => unsafe {
            (
                0,
                0,
                GetSystemMetrics(SM_CXSCREEN),
                GetSystemMetrics(SM_CYSCREEN),
            )
        },
    };

    if width <= 0 || height <= 0 {
        return Err("Geçersiz ekran boyutu".to_string());
    }

    unsafe {
        let hdc_screen = GetDC(HWND::default());
        if hdc_screen.is_invalid() {
            return Err("Ekran DC alınamadı".to_string());
        }

        let hdc_mem = CreateCompatibleDC(hdc_screen);
        if hdc_mem.is_invalid() {
            let _ = ReleaseDC(HWND::default(), hdc_screen);
            return Err("Bellek DC oluşturulamadı".to_string());
        }

        let hbitmap = CreateCompatibleBitmap(hdc_screen, width, height);
        if hbitmap.is_invalid() {
            let _ = DeleteDC(hdc_mem);
            let _ = ReleaseDC(HWND::default(), hdc_screen);
            return Err("Bitmap oluşturulamadı".to_string());
        }

        let old_obj = SelectObject(hdc_mem, HGDIOBJ(hbitmap.0));

        let blt_res = BitBlt(hdc_mem, 0, 0, width, height, hdc_screen, x, y, SRCCOPY);

        let mut bmi = BITMAPINFO {
            bmiHeader: BITMAPINFOHEADER {
                biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                biWidth: width,
                biHeight: -height, // Top-down DIB (ters çevirme gerektirmez)
                biPlanes: 1,
                biBitCount: 32,
                biCompression: BI_RGB.0,
                biSizeImage: (width * height * 4) as u32,
                ..Default::default()
            },
            ..Default::default()
        };

        let mut buffer = vec![0u8; (width as usize) * (height as usize) * 4];
        let lines = if blt_res.is_ok() {
            GetDIBits(
                hdc_mem,
                hbitmap,
                0,
                height as u32,
                Some(buffer.as_mut_ptr() as *mut core::ffi::c_void),
                &mut bmi,
                DIB_RGB_COLORS,
            )
        } else {
            0
        };

        // GDI kaynaklarını her koşulda serbest bırak
        let _ = SelectObject(hdc_mem, old_obj);
        let _ = DeleteObject(HGDIOBJ(hbitmap.0));
        let _ = DeleteDC(hdc_mem);
        let _ = ReleaseDC(HWND::default(), hdc_screen);

        if blt_res.is_err() || lines == 0 {
            return Err("Ekran pikselleri kopyalanamadı".to_string());
        }

        // BGRA -> RGBA dönüşümü
        for pixel in buffer.chunks_exact_mut(4) {
            pixel.swap(0, 2);
            pixel[3] = 255;
        }

        Ok((width as u32, height as u32, buffer))
    }
}

#[cfg(not(windows))]
fn capture_primary_monitor_rgba(_app: &AppHandle) -> Result<(u32, u32, Vec<u8>), String> {
    Err("Ekran görüntüsü yakalama şu an yalnızca Windows üzerinde destekleniyor".to_string())
}

fn move_single_file(src: &Path, target_dir: &Path) -> Result<PathBuf, String> {
    let file_name = src
        .file_name()
        .ok_or_else(|| "Geçersiz dosya adı".to_string())?;
    let dst = target_dir.join(file_name);
    if src == dst {
        return Ok(dst);
    }

    if fs::rename(src, &dst).is_err() {
        fs::copy(src, &dst).map_err(|e| format!("Dosya kopyalanamadı: {e}"))?;
        let _ = fs::remove_file(src);
    }
    Ok(dst)
}

/// Öğe "Kalıcı Yap" veya "Sabitlemeyi Kaldır" olarak işaretlendiğinde dosyayı
/// `temp/` <-> `pinned/` klasörleri arasında taşır.
pub fn relocate_media_file(
    app: &AppHandle,
    file_path: &str,
    thumbnail_path: Option<&str>,
    category: &str,
    pinned: bool,
) -> Result<RelocatedMediaPaths, String> {
    let safe_src = ensure_inside_app_data(app, Path::new(file_path))?;
    let target_dir = media_storage_dir(app, category, pinned)?;
    let new_main = move_single_file(&safe_src, &target_dir)?;

    let new_thumb = match thumbnail_path {
        Some(tp) if !tp.is_empty() => {
            if let Ok(safe_thumb) = ensure_inside_app_data(app, Path::new(tp)) {
                move_single_file(&safe_thumb, &target_dir)
                    .ok()
                    .map(|p| p.to_string_lossy().to_string())
            } else {
                None
            }
        }
        _ => None,
    };

    Ok(RelocatedMediaPaths {
        file_path: new_main.to_string_lossy().to_string(),
        thumbnail_path: new_thumb,
    })
}

/// Veritabanından silinen geçici/kalıcı öğelerin diskteki dosyalarını güvenle temizler.
pub fn delete_managed_files(app: &AppHandle, paths: &[String]) -> Result<u32, String> {
    let mut removed = 0u32;
    for raw in paths {
        if raw.trim().is_empty() {
            continue;
        }
        if let Ok(safe_path) = ensure_inside_app_data(app, Path::new(raw)) {
            if fs::remove_file(safe_path).is_ok() {
                removed += 1;
            }
        }
    }
    Ok(removed)
}

/// WebView önizlemesi için yerel görseli güvenli biçimde `data:image/png;base64,...` olarak okur.
pub fn read_image_as_data_url(app: &AppHandle, file_path: &str) -> Result<String, String> {
    let safe_path = ensure_inside_app_data(app, Path::new(file_path))?;
    let bytes = fs::read(&safe_path).map_err(|e| format!("Görsel okunamadı: {e}"))?;
    let encoded = BASE64_STANDARD.encode(&bytes);
    Ok(format!("data:image/png;base64,{encoded}"))
}
