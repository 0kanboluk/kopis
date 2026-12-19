use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::sync::{
    atomic::{AtomicBool, AtomicU32, AtomicU64, Ordering},
    Mutex,
};
use std::time::Instant;
use sysinfo::{Networks, System};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum EdgePosition {
    Top,
    Right,
    Left,
}

impl Default for EdgePosition {
    fn default() -> Self {
        Self::Right
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ThemeMode {
    Light,
    Dark,
}

impl Default for ThemeMode {
    fn default() -> Self {
        Self::Light
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum LanguageCode {
    Tr,
    En,
}

impl Default for LanguageCode {
    fn default() -> Self {
        Self::Tr
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RuntimeSettings {
    pub edge_position: EdgePosition,
    pub theme: ThemeMode,
    pub language: LanguageCode,
    pub fullscreen_guard: bool,
    pub clipboard_retention: String,
}

impl Default for RuntimeSettings {
    fn default() -> Self {
        Self {
            edge_position: EdgePosition::Right,
            theme: ThemeMode::Light,
            language: LanguageCode::Tr,
            fullscreen_guard: true,
            clipboard_retention: "24h".to_string(),
        }
    }
}

/// Pano dinleyicisinin mükerrer kayıt ve sonsuz döngüye girmesini önleyen durum izleyicisi.
pub struct ClipboardTracker {
    pub last_sequence: AtomicU32,
    pub last_hash: Mutex<Option<String>>,
    /// Uygulama içi "Kopyala" aksiyonu sırasında ayarlanır; dinleyici bu hash'i bir kez yoksayar.
    pub self_copy_hash: Mutex<Option<String>>,
}

impl Default for ClipboardTracker {
    fn default() -> Self {
        Self {
            last_sequence: AtomicU32::new(0),
            last_hash: Mutex::new(None),
            self_copy_hash: Mutex::new(None),
        }
    }
}

/// Düşük bellek tüketimli kalıcı `sysinfo` örneği (yalnızca CPU, RAM ve ağ arayüzlerini izler).
pub struct SystemMonitorState {
    pub system: System,
    pub networks: Networks,
    pub last_sampled_at: Instant,
}

impl Default for SystemMonitorState {
    fn default() -> Self {
        let mut system = System::new();
        system.refresh_cpu_usage();
        system.refresh_memory();
        let networks = Networks::new_with_refreshed_list();
        Self {
            system,
            networks,
            last_sampled_at: Instant::now(),
        }
    }
}

pub struct AppState {
    pub settings: Mutex<RuntimeSettings>,
    pub drawer_visible: Mutex<bool>,
    /// Gecikmeli gizleme zamanlayıcısını iptal etmek için artan sayaç
    pub hide_generation: AtomicU64,
    pub clipboard: ClipboardTracker,
    pub monitor: Mutex<SystemMonitorState>,
    /// Uygulama tamamen kapatılırken yüzen pencerelerin `is_open = 1` kaydını korumak için bayrak
    pub is_quitting: AtomicBool,
    /// Eşzamanlı aynı label ile WebView2 penceresi oluşturulmasını engelleyen kilit kümesi
    pub creating_windows: Mutex<HashSet<String>>,
}

impl Default for AppState {
    fn default() -> Self {
        Self {
            settings: Mutex::new(RuntimeSettings::default()),
            drawer_visible: Mutex::new(false),
            hide_generation: AtomicU64::new(0),
            clipboard: ClipboardTracker::default(),
            monitor: Mutex::new(SystemMonitorState::default()),
            is_quitting: AtomicBool::new(false),
            creating_windows: Mutex::new(HashSet::new()),
        }
    }
}

impl AppState {
    pub fn next_hide_generation(&self) -> u64 {
        self.hide_generation.fetch_add(1, Ordering::SeqCst) + 1
    }

    pub fn current_hide_generation(&self) -> u64 {
        self.hide_generation.load(Ordering::SeqCst)
    }
}
