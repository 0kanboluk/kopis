//! Tam ekran uygulama/oyun algılama servisi.
//! `fullscreen_guard` açıkken ve aktif pencere tam ekrandaysa edge-trigger hover devre dışı kalır.

#[cfg(windows)]
pub fn is_fullscreen_app_active() -> bool {
    use windows::Win32::Foundation::RECT;
    use windows::Win32::Graphics::Gdi::{
        GetMonitorInfoW, MonitorFromWindow, MONITORINFO, MONITOR_DEFAULTTOPRIMARY,
    };
    use windows::Win32::UI::Shell::{
        SHQueryUserNotificationState, QUNS_BUSY, QUNS_RUNNING_D3D_FULL_SCREEN,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        GetDesktopWindow, GetForegroundWindow, GetShellWindow, GetWindowRect, IsWindowVisible,
    };

    unsafe {
        // 1. Direct3D tam ekran oyun veya sunum modu kontrolü
        if let Ok(state) = SHQueryUserNotificationState() {
            if state == QUNS_RUNNING_D3D_FULL_SCREEN || state == QUNS_BUSY {
                return true;
            }
        }

        // 2. Aktif pencere boyutunun monitör boyutunu tamamen kaplayıp kaplamadığını kontrol et
        let hwnd = GetForegroundWindow();
        if hwnd.0.is_null() {
            return false;
        }
        if hwnd == GetDesktopWindow() || hwnd == GetShellWindow() {
            return false;
        }
        if !IsWindowVisible(hwnd).as_bool() {
            return false;
        }

        let mut win_rect = RECT::default();
        if GetWindowRect(hwnd, &mut win_rect).is_err() {
            return false;
        }

        let hmon = MonitorFromWindow(hwnd, MONITOR_DEFAULTTOPRIMARY);
        let mut mon_info = MONITORINFO {
            cbSize: std::mem::size_of::<MONITORINFO>() as u32,
            ..Default::default()
        };
        if !GetMonitorInfoW(hmon, &mut mon_info).as_bool() {
            return false;
        }

        let m = mon_info.rcMonitor;
        win_rect.left <= m.left
            && win_rect.top <= m.top
            && win_rect.right >= m.right
            && win_rect.bottom >= m.bottom
    }
}

#[cfg(not(windows))]
pub fn is_fullscreen_app_active() -> bool {
    false
}
