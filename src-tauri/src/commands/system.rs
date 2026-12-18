use crate::state::AppState;
use serde::Serialize;
use std::time::Instant;
use tauri::{AppHandle, Manager};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemMetrics {
    pub cpu_usage: f32,
    pub ram_used_mb: u64,
    pub ram_total_mb: u64,
    pub ram_usage_percent: f32,
    pub network_rx_kbps: f64,
    pub network_tx_kbps: f64,
}

#[tauri::command]
pub fn get_system_metrics(app: AppHandle) -> Result<SystemMetrics, String> {
    let state = app.state::<AppState>();
    let mut monitor = state
        .monitor
        .lock()
        .map_err(|_| "Sistem monitörü kilidi alınamadı".to_string())?;

    let now = Instant::now();
    let elapsed_secs = now
        .saturating_duration_since(monitor.last_sampled_at)
        .as_secs_f64()
        .max(0.25);
    monitor.last_sampled_at = now;

    monitor.system.refresh_cpu_usage();
    monitor.system.refresh_memory();
    monitor.networks.refresh(true);

    let cpu_usage = monitor.system.global_cpu_usage().clamp(0.0, 100.0);
    let used_bytes = monitor.system.used_memory();
    let total_bytes = monitor.system.total_memory();

    let ram_used_mb = used_bytes / (1024 * 1024);
    let ram_total_mb = total_bytes / (1024 * 1024);
    let ram_usage_percent = if total_bytes > 0 {
        ((used_bytes as f64 / total_bytes as f64) * 100.0).clamp(0.0, 100.0) as f32
    } else {
        0.0
    };

    let mut delta_rx_bytes: u64 = 0;
    let mut delta_tx_bytes: u64 = 0;

    for (iface_name, data) in &monitor.networks {
        let lower = iface_name.to_ascii_lowercase();
        if lower == "lo" || lower.contains("loopback") {
            continue;
        }
        delta_rx_bytes = delta_rx_bytes.saturating_add(data.received());
        delta_tx_bytes = delta_tx_bytes.saturating_add(data.transmitted());
    }

    let network_rx_kbps = (delta_rx_bytes as f64) / (1024.0 * elapsed_secs);
    let network_tx_kbps = (delta_tx_bytes as f64) / (1024.0 * elapsed_secs);

    Ok(SystemMetrics {
        cpu_usage,
        ram_used_mb,
        ram_total_mb,
        ram_usage_percent,
        network_rx_kbps,
        network_tx_kbps,
    })
}
