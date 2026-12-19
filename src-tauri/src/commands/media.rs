//! Dondurmayan (Non-blocking) Windows Medya Kontrolcüsü (v0.1.1-fix):
//! - Tüm WinRT `GlobalSystemMediaTransportControlsSessionManager` çağrıları tek bir ayrılmış
//!   arka plan iş parçacığında (`kopis-media-worker`) yürütülür; Tauri ana thread'i veya
//!   IPC havuzu asla bekletilmez.
//! - Arka arkaya hızlı tıklamalarda kuyruk birikmesini önlemek için `140ms` atomik cooldown
//!   ve `in_flight` kilidi uygulanır.

use serde::Serialize;
use std::sync::{
    atomic::{AtomicBool, AtomicU64, Ordering},
    Condvar, Mutex, OnceLock,
};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

const ACTION_COOLDOWN_MS: u64 = 140;
const REFRESH_THROTTLE_MS: u64 = 350;

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaState {
    pub title: String,
    pub artist: String,
    pub album: String,
    pub is_playing: bool,
    pub has_active_session: bool,
}

#[derive(Default)]
struct WorkerSlot {
    pending_action: Option<String>,
    refresh_requested: bool,
}

struct MediaRuntime {
    cached_state: Mutex<MediaState>,
    slot: Mutex<WorkerSlot>,
    wake: Condvar,
    in_flight_action: AtomicBool,
    last_action_ms: AtomicU64,
    last_refresh_ms: AtomicU64,
}

struct InFlightGuard<'a>(&'a AtomicBool);

impl Drop for InFlightGuard<'_> {
    fn drop(&mut self) {
        self.0.store(false, Ordering::Release);
    }
}

static MEDIA_RUNTIME: OnceLock<MediaRuntime> = OnceLock::new();

fn epoch_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn runtime() -> &'static MediaRuntime {
    MEDIA_RUNTIME.get_or_init(|| {
        let rt = MediaRuntime {
            cached_state: Mutex::new(MediaState::default()),
            slot: Mutex::new(WorkerSlot {
                pending_action: None,
                refresh_requested: true,
            }),
            wake: Condvar::new(),
            in_flight_action: AtomicBool::new(false),
            last_action_ms: AtomicU64::new(0),
            last_refresh_ms: AtomicU64::new(0),
        };

        let _ = std::thread::Builder::new()
            .name("kopis-media-worker".to_string())
            .spawn(media_worker_loop);

        rt
    })
}

fn media_worker_loop() {
    let rt = runtime();

    #[cfg(windows)]
    let mut cached_manager: Option<
        windows::Media::Control::GlobalSystemMediaTransportControlsSessionManager,
    > = None;

    loop {
        let (action_opt, should_refresh) = {
            let mut guard = rt.slot.lock().unwrap();
            while guard.pending_action.is_none() && !guard.refresh_requested {
                let (next_guard, _) = rt.wake.wait_timeout(guard, Duration::from_secs(5)).unwrap();
                guard = next_guard;
                if guard.pending_action.is_none() && !guard.refresh_requested {
                    break;
                }
            }
            let act = guard.pending_action.take();
            let refr = guard.refresh_requested;
            guard.refresh_requested = false;
            (act, refr)
        };

        if let Some(action) = action_opt {
            let _busy = InFlightGuard(&rt.in_flight_action);

            #[cfg(windows)]
            {
                let _ = execute_windows_media_action(&mut cached_manager, &action);
            }
            #[cfg(not(windows))]
            {
                let _ = action;
            }

            // Oynatıcının yeni parça meta verisine geçmesi için kısa bekleme, ardından önbelleği tazele
            std::thread::sleep(Duration::from_millis(180));

            #[cfg(windows)]
            {
                let next_state = query_windows_media_state(&mut cached_manager);
                if let Ok(mut cache) = rt.cached_state.lock() {
                    *cache = next_state;
                }
            }
            continue;
        }

        if should_refresh {
            #[cfg(windows)]
            {
                let next_state = query_windows_media_state(&mut cached_manager);
                if let Ok(mut cache) = rt.cached_state.lock() {
                    *cache = next_state;
                }
            }
        }
    }
}

/// Arayüzü bloklamadan en son önbelleğe alınmış medya bilgisini döndürür ve arka plan yenilemesi tetikler.
#[tauri::command]
pub fn get_media_state() -> Result<MediaState, String> {
    let rt = runtime();
    let now = epoch_ms();
    let prev = rt.last_refresh_ms.load(Ordering::Relaxed);

    if now.saturating_sub(prev) >= REFRESH_THROTTLE_MS {
        rt.last_refresh_ms.store(now, Ordering::Relaxed);
        if let Ok(mut guard) = rt.slot.lock() {
            guard.refresh_requested = true;
            rt.wake.notify_one();
        }
    }

    let snapshot = rt
        .cached_state
        .lock()
        .map(|s| s.clone())
        .unwrap_or_default();
    Ok(snapshot)
}

/// Medya komutunu (`play_pause` | `next` | `previous`) ana thread'i bekletmeden arka plana iletir.
#[tauri::command]
pub fn media_control(action: String) -> Result<(), String> {
    if !matches!(action.as_str(), "play_pause" | "next" | "previous") {
        return Err(format!("Bilinmeyen medya komutu: {action}"));
    }

    let rt = runtime();
    let now = epoch_ms();
    let last = rt.last_action_ms.load(Ordering::Acquire);

    // Cooldown veya devam eden işlem varsa kuyruk oluşturmadan düşür
    if now.saturating_sub(last) < ACTION_COOLDOWN_MS {
        return Ok(());
    }
    if rt
        .in_flight_action
        .compare_exchange(false, true, Ordering::AcqRel, Ordering::Acquire)
        .is_err()
    {
        return Ok(());
    }

    rt.last_action_ms.store(now, Ordering::Release);

    // İyimser (optimistic) play/pause durumu güncellemesi
    if action == "play_pause" {
        if let Ok(mut cache) = rt.cached_state.lock() {
            if cache.has_active_session {
                cache.is_playing = !cache.is_playing;
            }
        }
    }

    if let Ok(mut guard) = rt.slot.lock() {
        guard.pending_action = Some(action);
        rt.wake.notify_one();
    } else {
        rt.in_flight_action.store(false, Ordering::Release);
    }

    Ok(())
}

#[cfg(windows)]
fn ensure_session_manager(
    cached: &mut Option<windows::Media::Control::GlobalSystemMediaTransportControlsSessionManager>,
) -> Option<windows::Media::Control::GlobalSystemMediaTransportControlsSessionManager> {
    use windows::Media::Control::GlobalSystemMediaTransportControlsSessionManager;

    if let Some(mgr) = cached {
        return Some(mgr.clone());
    }

    let mgr = GlobalSystemMediaTransportControlsSessionManager::RequestAsync()
        .and_then(|op| op.get())
        .ok()?;
    *cached = Some(mgr.clone());
    Some(mgr)
}

#[cfg(windows)]
fn query_windows_media_state(
    cached_manager: &mut Option<
        windows::Media::Control::GlobalSystemMediaTransportControlsSessionManager,
    >,
) -> MediaState {
    use windows::Media::Control::GlobalSystemMediaTransportControlsSessionPlaybackStatus;

    let Some(manager) = ensure_session_manager(cached_manager) else {
        return MediaState::default();
    };

    let Ok(session) = manager.GetCurrentSession() else {
        return MediaState::default();
    };

    let is_playing = session
        .GetPlaybackInfo()
        .and_then(|info| info.PlaybackStatus())
        .map(|status| status == GlobalSystemMediaTransportControlsSessionPlaybackStatus::Playing)
        .unwrap_or(false);

    let (title, artist, album) = match session.TryGetMediaPropertiesAsync().and_then(|op| op.get())
    {
        Ok(props) => {
            let t = props
                .Title()
                .map(|s| s.to_string_lossy())
                .unwrap_or_default();
            let a = props
                .Artist()
                .map(|s| s.to_string_lossy())
                .unwrap_or_default();
            let al = props
                .AlbumTitle()
                .map(|s| s.to_string_lossy())
                .unwrap_or_default();
            (t, a, al)
        }
        Err(_) => (String::new(), String::new(), String::new()),
    };

    let has_active_session = !title.trim().is_empty() || !artist.trim().is_empty() || is_playing;

    MediaState {
        title,
        artist,
        album,
        is_playing,
        has_active_session,
    }
}

#[cfg(windows)]
fn execute_windows_media_action(
    cached_manager: &mut Option<
        windows::Media::Control::GlobalSystemMediaTransportControlsSessionManager,
    >,
    action: &str,
) -> Result<(), String> {
    use windows::Win32::UI::Input::KeyboardAndMouse::{
        keybd_event, KEYBD_EVENT_FLAGS, KEYEVENTF_KEYUP, VIRTUAL_KEY, VK_MEDIA_NEXT_TRACK,
        VK_MEDIA_PLAY_PAUSE, VK_MEDIA_PREV_TRACK,
    };

    if let Some(manager) = ensure_session_manager(cached_manager) {
        if let Ok(session) = manager.GetCurrentSession() {
            let handled = match action {
                "play_pause" => session
                    .TryTogglePlayPauseAsync()
                    .and_then(|op| op.get())
                    .unwrap_or(false),
                "next" => session
                    .TrySkipNextAsync()
                    .and_then(|op| op.get())
                    .unwrap_or(false),
                "previous" => session
                    .TrySkipPreviousAsync()
                    .and_then(|op| op.get())
                    .unwrap_or(false),
                _ => false,
            };

            if handled {
                return Ok(());
            }
        }
    }

    let vk: VIRTUAL_KEY = match action {
        "play_pause" => VK_MEDIA_PLAY_PAUSE,
        "next" => VK_MEDIA_NEXT_TRACK,
        "previous" => VK_MEDIA_PREV_TRACK,
        _ => return Ok(()),
    };

    unsafe {
        keybd_event(vk.0 as u8, 0, KEYBD_EVENT_FLAGS(0), 0);
        keybd_event(vk.0 as u8, 0, KEYEVENTF_KEYUP, 0);
    }

    Ok(())
}
