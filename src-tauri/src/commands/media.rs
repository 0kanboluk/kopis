use serde::Serialize;

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaState {
    pub title: String,
    pub artist: String,
    pub album: String,
    pub is_playing: bool,
    pub has_active_session: bool,
}

#[tauri::command]
pub async fn get_media_state() -> Result<MediaState, String> {
    tokio::task::spawn_blocking(read_platform_media_state)
        .await
        .map_err(|e| format!("Medya durumu görev hatası: {e}"))?
}

#[tauri::command]
pub async fn media_control(action: String) -> Result<(), String> {
    tokio::task::spawn_blocking(move || trigger_platform_media_action(&action))
        .await
        .map_err(|e| format!("Medya kontrol görev hatası: {e}"))?
}

#[cfg(windows)]
fn read_platform_media_state() -> Result<MediaState, String> {
    use windows::Media::Control::{
        GlobalSystemMediaTransportControlsSessionManager,
        GlobalSystemMediaTransportControlsSessionPlaybackStatus,
    };

    let manager = match GlobalSystemMediaTransportControlsSessionManager::RequestAsync()
        .and_then(|op| op.get())
    {
        Ok(m) => m,
        Err(_) => return Ok(MediaState::default()),
    };

    let session = match manager.GetCurrentSession() {
        Ok(s) => s,
        Err(_) => return Ok(MediaState::default()),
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

    Ok(MediaState {
        title,
        artist,
        album,
        is_playing,
        has_active_session,
    })
}

#[cfg(not(windows))]
fn read_platform_media_state() -> Result<MediaState, String> {
    Ok(MediaState::default())
}

#[cfg(windows)]
fn trigger_platform_media_action(action: &str) -> Result<(), String> {
    use windows::Media::Control::GlobalSystemMediaTransportControlsSessionManager;
    use windows::Win32::UI::Input::KeyboardAndMouse::{
        keybd_event, KEYBD_EVENT_FLAGS, KEYEVENTF_KEYUP, VIRTUAL_KEY, VK_MEDIA_NEXT_TRACK,
        VK_MEDIA_PLAY_PAUSE, VK_MEDIA_PREV_TRACK,
    };

    // 1. Aktif GSMTC oturumu varsa doğrudan oturum üzerinden çalıştır
    if let Ok(manager) =
        GlobalSystemMediaTransportControlsSessionManager::RequestAsync().and_then(|op| op.get())
    {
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
                _ => return Err(format!("Bilinmeyen medya komutu: {action}")),
            };

            if handled {
                return Ok(());
            }
        }
    }

    // 2. Yedek: Win32 donanım medya tuşu simülasyonu (GSMTC desteklemeyen oynatıcılar için)
    let vk: VIRTUAL_KEY = match action {
        "play_pause" => VK_MEDIA_PLAY_PAUSE,
        "next" => VK_MEDIA_NEXT_TRACK,
        "previous" => VK_MEDIA_PREV_TRACK,
        _ => return Err(format!("Bilinmeyen medya komutu: {action}")),
    };

    unsafe {
        keybd_event(vk.0 as u8, 0, KEYBD_EVENT_FLAGS(0), 0);
        keybd_event(vk.0 as u8, 0, KEYEVENTF_KEYUP, 0);
    }

    Ok(())
}

#[cfg(not(windows))]
fn trigger_platform_media_action(_action: &str) -> Result<(), String> {
    Ok(())
}
