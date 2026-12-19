//! Çoklu pencere yönetimi (v0.1.1-fix):
//! - `edge-trigger`: Ekranın üst/sağ/sol kenarında yaşayan ince hover alanı
//! - `drawer`: Ana açılır çekmece (yüzen ada; olduğu yerde kalır)
//! - `widget-{widget_id}`: Bireysel widget kartlarından (`media`, `system`, `mascot`)
//!   koparılan kompakt, şeffaf mini yüzen pencereler
//! - `notification-toast`: Hatırlatıcı çaldığında çekmeceyi açmadan ve klavye odağını
//!   çalmadan (`focusable: false`) kenardan beliren küçük bildirim penceresi

use crate::services::fullscreen_guard;
use crate::state::{AppState, EdgePosition};
use serde::{Deserialize, Serialize};
use std::sync::atomic::Ordering;
use std::time::Duration;
use tauri::{
    AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, WebviewUrl, WebviewWindowBuilder,
};

pub const EDGE_TRIGGER_LABEL: &str = "edge-trigger";
pub const DRAWER_LABEL: &str = "drawer";
pub const NOTIFICATION_TOAST_LABEL: &str = "notification-toast";

pub const EVENT_DRAWER_STATE: &str = "kopis://drawer-state";
pub const EVENT_NAVIGATE_MODULE: &str = "kopis://navigate-module";
pub const EVENT_FLOATING_GEOMETRY: &str = "kopis://floating-geometry-changed";
pub const EVENT_FLOATING_CLOSED: &str = "kopis://floating-closed";

/// Çekmece mantıksal boyutları (DPI ölçeği ile çarpılır)
const DRAWER_SIDE_WIDTH: f64 = 480.0;
const DRAWER_SIDE_HEIGHT: f64 = 580.0;
const DRAWER_TOP_WIDTH: f64 = 680.0;
const DRAWER_TOP_HEIGHT: f64 = 420.0;

const TRIGGER_THICKNESS: f64 = 10.0;
const TRIGGER_LENGTH: f64 = 240.0;
const EDGE_MARGIN: f64 = 24.0;

const TOAST_WIDTH: f64 = 352.0;
const TOAST_SINGLE_HEIGHT: f64 = 142.0;
const TOAST_MULTI_HEIGHT: f64 = 236.0;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FloatingWindowSpec {
    pub module_id: String, // "media" | "system" | "mascot"
    pub pos_x: Option<f64>,
    pub pos_y: Option<f64>,
    pub width: Option<f64>,
    pub height: Option<f64>,
    pub always_on_top: Option<bool>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FloatingGeometryPayload {
    pub module_id: String,
    pub pos_x: f64,
    pub pos_y: f64,
    pub width: f64,
    pub height: f64,
}

/// Her tekil sekme widget'ının kendine özel kompakt mantıksal boyutları:
/// `(default_w, default_h, min_w, min_h)`
fn widget_dimensions(widget_id: &str) -> Option<(f64, f64, f64, f64)> {
    match widget_id {
        "media" => Some((440.0, 215.0, 360.0, 185.0)),
        "mascot" => Some((320.0, 200.0, 260.0, 170.0)),
        "system" => Some((380.0, 265.0, 310.0, 225.0)),
        "calendar" => Some((400.0, 470.0, 340.0, 390.0)),
        "notes" => Some((400.0, 450.0, 330.0, 360.0)),
        "clipboard" => Some((480.0, 450.0, 370.0, 350.0)),
        "tools" => Some((420.0, 470.0, 340.0, 380.0)),
        "settings" => Some((400.0, 500.0, 340.0, 400.0)),
        _ => None,
    }
}

/// Seçilen kenar konumuna göre `edge-trigger`, `drawer` ve `notification-toast` pencerelerini hizalar.
pub fn position_windows_for_edge(app: &AppHandle, edge: EdgePosition) -> tauri::Result<()> {
    let monitor = match app.primary_monitor()? {
        Some(m) => m,
        None => return Ok(()),
    };

    let scale = monitor.scale_factor();
    let mon_pos = monitor.position();
    let mon_size = monitor.size();

    let mx = mon_pos.x as f64;
    let my = mon_pos.y as f64;
    let mw = mon_size.width as f64;
    let mh = mon_size.height as f64;

    // Edge trigger boyut ve konumu
    if let Some(trigger) = app.get_webview_window(EDGE_TRIGGER_LABEL) {
        let (tw, th, tx, ty) = match edge {
            EdgePosition::Right => {
                let tw = (TRIGGER_THICKNESS * scale).round();
                let th = (TRIGGER_LENGTH * scale).round();
                (tw, th, mx + mw - tw, my + (mh - th) / 2.0)
            }
            EdgePosition::Left => {
                let tw = (TRIGGER_THICKNESS * scale).round();
                let th = (TRIGGER_LENGTH * scale).round();
                (tw, th, mx, my + (mh - th) / 2.0)
            }
            EdgePosition::Top => {
                let tw = (TRIGGER_LENGTH * scale).round();
                let th = (TRIGGER_THICKNESS * scale).round();
                (tw, th, mx + (mw - tw) / 2.0, my)
            }
        };

        trigger.set_size(PhysicalSize::new(tw as u32, th as u32))?;
        trigger.set_position(PhysicalPosition::new(tx as i32, ty as i32))?;
    }

    // Drawer boyut ve konumu (yaslı olduğu ekran kenarına 0px tam temas eder)
    if let Some(drawer) = app.get_webview_window(DRAWER_LABEL) {
        let margin = (EDGE_MARGIN * scale).round();
        let (dw, dh, dx, dy) = match edge {
            EdgePosition::Right => {
                let dw = (DRAWER_SIDE_WIDTH * scale).round().min(mw - margin);
                let dh = (DRAWER_SIDE_HEIGHT * scale).round().min(mh - margin * 2.0);
                (dw, dh, mx + mw - dw, my + (mh - dh) / 2.0)
            }
            EdgePosition::Left => {
                let dw = (DRAWER_SIDE_WIDTH * scale).round().min(mw - margin);
                let dh = (DRAWER_SIDE_HEIGHT * scale).round().min(mh - margin * 2.0);
                (dw, dh, mx, my + (mh - dh) / 2.0)
            }
            EdgePosition::Top => {
                let dw = (DRAWER_TOP_WIDTH * scale).round().min(mw - margin * 2.0);
                let dh = (DRAWER_TOP_HEIGHT * scale).round().min(mh - margin);
                (dw, dh, mx + (mw - dw) / 2.0, my)
            }
        };

        drawer.set_size(PhysicalSize::new(dw as u32, dh as u32))?;
        drawer.set_position(PhysicalPosition::new(dx as i32, dy as i32))?;
    }

    Ok(())
}

/// Bağımsız hatırlatıcı bildirim penceresini (`notification-toast`) çekmeceyi açmadan
/// ve kullanıcının klavye odağını çalmadan kenarda konumlandırıp gösterir.
pub fn show_notification_toast(app: &AppHandle, item_count: usize) -> Result<(), String> {
    let edge = {
        let state = app.state::<AppState>();
        let settings = state.settings.lock().unwrap();
        settings.edge_position
    };

    let toast = match app.get_webview_window(NOTIFICATION_TOAST_LABEL) {
        Some(w) => w,
        None => WebviewWindowBuilder::new(
            app,
            NOTIFICATION_TOAST_LABEL,
            WebviewUrl::App("index.html?window=notification".into()),
        )
        .title("Kopis Bildirim")
        .transparent(true)
        .decorations(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .resizable(false)
        .shadow(false)
        .focusable(false)
        .visible(false)
        .inner_size(TOAST_WIDTH, TOAST_SINGLE_HEIGHT)
        .build()
        .map_err(|e| format!("Bildirim penceresi oluşturulamadı: {e}"))?,
    };

    let _ = toast.set_focusable(false);

    if let Ok(Some(monitor)) = app.primary_monitor() {
        let scale = monitor.scale_factor();
        let mon_pos = monitor.position();
        let mon_size = monitor.size();

        let mx = mon_pos.x as f64;
        let my = mon_pos.y as f64;
        let mw = mon_size.width as f64;

        let margin = (14.0 * scale).round();
        let logical_h = if item_count > 1 {
            TOAST_MULTI_HEIGHT
        } else {
            TOAST_SINGLE_HEIGHT
        };
        let tw = (TOAST_WIDTH * scale).round();
        let th = (logical_h * scale).round();

        let (tx, ty) = match edge {
            EdgePosition::Right => (mx + mw - tw - margin, my + margin * 2.0),
            EdgePosition::Left => (mx + margin, my + margin * 2.0),
            EdgePosition::Top => (mx + (mw - tw) / 2.0, my + margin),
        };

        let _ = toast.set_size(PhysicalSize::new(tw as u32, th as u32));
        let _ = toast.set_position(PhysicalPosition::new(tx as i32, ty as i32));
    }

    // set_focus() ÇAĞRILMAZ: aktif uygulamanın klavye odağı korunur
    toast.show().map_err(|e| e.to_string())?;
    Ok(())
}

/// Bildirim penceresini gizler.
pub fn hide_notification_toast(app: &AppHandle) -> Result<(), String> {
    if let Some(toast) = app.get_webview_window(NOTIFICATION_TOAST_LABEL) {
        toast.hide().map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// Çekmeceyi gösterir (hover veya menüden çağrılır).
/// `respect_fullscreen_guard` true ise ve tam ekran uygulama açıksa açmaz.
pub fn show_drawer(app: &AppHandle, respect_fullscreen_guard: bool) -> tauri::Result<()> {
    let state = app.state::<AppState>();
    state.next_hide_generation();

    let (edge, guard_enabled) = {
        let settings = state.settings.lock().unwrap();
        (settings.edge_position, settings.fullscreen_guard)
    };

    if respect_fullscreen_guard && guard_enabled && fullscreen_guard::is_fullscreen_app_active() {
        return Ok(());
    }

    let _ = position_windows_for_edge(app, edge);

    if let Some(drawer) = app.get_webview_window(DRAWER_LABEL) {
        drawer.show()?;
        let _ = drawer.set_focus();
        *state.drawer_visible.lock().unwrap() = true;
        let _ = app.emit(EVENT_DRAWER_STATE, true);
    }

    Ok(())
}

/// Çekmeceyi gizler.
pub fn hide_drawer(app: &AppHandle) -> tauri::Result<()> {
    let state = app.state::<AppState>();
    state.next_hide_generation();

    if let Some(drawer) = app.get_webview_window(DRAWER_LABEL) {
        drawer.hide()?;
        *state.drawer_visible.lock().unwrap() = false;
        let _ = app.emit(EVENT_DRAWER_STATE, false);
    }

    Ok(())
}

/// Çekmecenin görünürlüğünü tersine çevirir.
pub fn toggle_drawer(app: &AppHandle) -> tauri::Result<()> {
    let is_visible = app
        .get_webview_window(DRAWER_LABEL)
        .and_then(|w| w.is_visible().ok())
        .unwrap_or(false);

    if is_visible {
        hide_drawer(app)
    } else {
        show_drawer(app, false)
    }
}

/// Fare `edge-trigger` veya `drawer` üzerinden ayrıldığında küçük bir gecikme ile gizler.
pub fn schedule_hide_drawer(app: AppHandle, delay_ms: u64) {
    let generation = {
        let state = app.state::<AppState>();
        state.next_hide_generation()
    };

    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_millis(delay_ms)).await;
        let state = app.state::<AppState>();
        if state.current_hide_generation() == generation {
            let _ = hide_drawer(&app);
        }
    });
}

/// Bekleyen gecikmeli gizlemeyi iptal eder.
pub fn cancel_scheduled_hide(app: &AppHandle) {
    let state = app.state::<AppState>();
    state.next_hide_generation();
}

/// Çekmeceyi açar ve belirtilen sekmeye geçirir.
pub fn open_module(app: &AppHandle, module_id: &str) -> tauri::Result<()> {
    show_drawer(app, false)?;
    let _ = app.emit(EVENT_NAVIGATE_MODULE, module_id);
    Ok(())
}

struct CreatingWindowGuard {
    app: AppHandle,
    label: String,
}

impl Drop for CreatingWindowGuard {
    fn drop(&mut self) {
        let state = self.app.state::<AppState>();
        if let Ok(mut set) = state.creating_windows.lock() {
            set.remove(&self.label);
        };
    }
}

fn try_acquire_window_creation(app: &AppHandle, label: &str) -> Option<CreatingWindowGuard> {
    let state = app.state::<AppState>();
    let mut set = state.creating_windows.lock().ok()?;
    if !set.insert(label.to_string()) {
        return None;
    }
    Some(CreatingWindowGuard {
        app: app.clone(),
        label: label.to_string(),
    })
}

/// Belirtilen bireysel kart için kompakt mini yüzen pencere (`widget-{widget_id}`) oluşturur.
/// DİKKAT: Windows WebView2 ana-thread kilitlenmesini (deadlock) önlemek için bu fonksiyon
/// her zaman `async` bir Tauri komutu içinden ayrı bir iş parçacığında (`spawn_blocking`) çağrılmalıdır.
pub fn open_or_focus_floating_window(
    app: &AppHandle,
    spec: FloatingWindowSpec,
) -> Result<FloatingGeometryPayload, String> {
    let (def_w, def_h, min_w, min_h) = widget_dimensions(&spec.module_id)
        .ok_or_else(|| format!("Geçersiz widget kart kimliği: {}", spec.module_id))?;

    let label = format!("widget-{}", spec.module_id);
    let always_on_top = spec.always_on_top.unwrap_or(true);

    if let Some(existing) = app.get_webview_window(&label) {
        let _ = existing.set_always_on_top(always_on_top);
        existing.show().map_err(|e| e.to_string())?;
        let _ = existing.set_focus();
        let pos = existing
            .outer_position()
            .unwrap_or(PhysicalPosition::new(120, 120));
        let size = existing
            .inner_size()
            .unwrap_or(PhysicalSize::new(def_w as u32, def_h as u32));
        return Ok(FloatingGeometryPayload {
            module_id: spec.module_id,
            pos_x: pos.x as f64,
            pos_y: pos.y as f64,
            width: size.width as f64,
            height: size.height as f64,
        });
    }

    // Aynı pencere şu an başka bir thread'de oluşturuluyorsa çakışmayı engelle
    let Some(_creation_guard) = try_acquire_window_creation(app, &label) else {
        return Ok(FloatingGeometryPayload {
            module_id: spec.module_id,
            pos_x: spec.pos_x.unwrap_or(160.0),
            pos_y: spec.pos_y.unwrap_or(140.0),
            width: spec.width.unwrap_or(def_w),
            height: spec.height.unwrap_or(def_h),
        });
    };

    let url = format!("index.html?window=widget&widget={}", spec.module_id);
    let win = WebviewWindowBuilder::new(app, &label, WebviewUrl::App(url.into()))
        .title(format!("Kopis • {}", spec.module_id))
        .transparent(true)
        .decorations(false)
        .always_on_top(always_on_top)
        .resizable(true)
        .maximizable(false)
        .minimizable(false)
        .skip_taskbar(true)
        .shadow(false)
        .min_inner_size(min_w, min_h)
        .inner_size(def_w, def_h)
        .visible(false)
        .build()
        .map_err(|e| format!("Mini yüzen pencere oluşturulamadı: {e}"))?;

    // Kaydedilmiş fiziksel boyut varsa uygula
    let scale = app
        .primary_monitor()
        .ok()
        .flatten()
        .map(|m| m.scale_factor())
        .unwrap_or(1.0);
    let min_phys_w = (min_w * scale).round();
    let min_phys_h = (min_h * scale).round();

    if let (Some(w), Some(h)) = (spec.width, spec.height) {
        if w >= min_phys_w && h >= min_phys_h {
            let _ = win.set_size(PhysicalSize::new(w.round() as u32, h.round() as u32));
        }
    }

    let applied_pos = compute_safe_widget_position(app, spec.pos_x, spec.pos_y, &win);
    let _ = win.set_position(applied_pos);

    win.show().map_err(|e| e.to_string())?;
    let _ = win.set_focus();

    let final_pos = win.outer_position().unwrap_or(applied_pos);
    let final_size = win
        .inner_size()
        .unwrap_or(PhysicalSize::new(def_w as u32, def_h as u32));

    let win_clone = win.clone();
    let app_handle = app.clone();
    let widget_key = spec.module_id.clone();

    win.on_window_event(move |event| match event {
        tauri::WindowEvent::Moved(_) | tauri::WindowEvent::Resized(_) => {
            if let (Ok(pos), Ok(size)) = (win_clone.outer_position(), win_clone.inner_size()) {
                if pos.x > -10_000 && pos.y > -10_000 && size.width >= 150 && size.height >= 110 {
                    let payload = FloatingGeometryPayload {
                        module_id: widget_key.clone(),
                        pos_x: pos.x as f64,
                        pos_y: pos.y as f64,
                        width: size.width as f64,
                        height: size.height as f64,
                    };
                    let _ = app_handle.emit(EVENT_FLOATING_GEOMETRY, &payload);
                }
            }
        }
        tauri::WindowEvent::Destroyed => {
            let quitting = app_handle
                .state::<AppState>()
                .is_quitting
                .load(Ordering::SeqCst);
            if !quitting {
                let _ = app_handle.emit(EVENT_FLOATING_CLOSED, &widget_key);
            }
        }
        _ => {}
    });

    Ok(FloatingGeometryPayload {
        module_id: spec.module_id,
        pos_x: final_pos.x as f64,
        pos_y: final_pos.y as f64,
        width: final_size.width as f64,
        height: final_size.height as f64,
    })
}

fn compute_safe_widget_position<R: tauri::Runtime>(
    app: &AppHandle<R>,
    saved_x: Option<f64>,
    saved_y: Option<f64>,
    win: &tauri::WebviewWindow<R>,
) -> PhysicalPosition<i32> {
    let win_size = win.inner_size().unwrap_or(PhysicalSize::new(340, 180));

    if let Ok(Some(mon)) = app.primary_monitor() {
        let mp = mon.position();
        let ms = mon.size();
        let min_x = mp.x;
        let min_y = mp.y;
        let max_x = (mp.x + ms.width as i32 - 120).max(min_x);
        let max_y = (mp.y + ms.height as i32 - 100).max(min_y);

        if let (Some(sx), Some(sy)) = (saved_x, saved_y) {
            let cx = (sx.round() as i32).clamp(min_x, max_x);
            let cy = (sy.round() as i32).clamp(min_y, max_y);
            return PhysicalPosition::new(cx, cy);
        }

        let cx = mp.x + ((ms.width as i32 - win_size.width as i32) / 2).max(40);
        let cy = mp.y + ((ms.height as i32 - win_size.height as i32) / 2).max(40);
        return PhysicalPosition::new(cx, cy);
    }

    PhysicalPosition::new(
        saved_x.unwrap_or(160.0).round() as i32,
        saved_y.unwrap_or(140.0).round() as i32,
    )
}

/// Mini yüzen pencereyi güvenli biçimde kapatır.
pub fn close_floating_window(app: &AppHandle, widget_id: &str) -> Result<(), String> {
    let label = format!("widget-{widget_id}");
    if let Some(win) = app.get_webview_window(&label) {
        win.close().map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// Mini yüzen pencereyi kapatıp ana adayı (`drawer`) ilgili sekmede açar.
pub fn dock_floating_to_drawer(app: &AppHandle, widget_id: &str) -> Result<(), String> {
    let label = format!("widget-{widget_id}");
    if let Some(win) = app.get_webview_window(&label) {
        let _ = win.close();
    }
    open_module(app, widget_id).map_err(|e| e.to_string())
}
