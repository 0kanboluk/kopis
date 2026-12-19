import React, { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { ArrowDown, ArrowUp, Cpu, HardDrive } from "lucide-react";
import { tauriApi } from "@/services/tauri";
import type { SystemMetrics } from "@/types";

const EVENT_DRAWER_STATE = "kopis://drawer-state";
const POLL_INTERVAL_MS = 2000;

interface SystemModuleProps {
  isFloatingWidget?: boolean;
}

const INITIAL_METRICS: SystemMetrics = {
  cpuUsage: 0,
  ramUsedMb: 0,
  ramTotalMb: 0,
  ramUsagePercent: 0,
  networkRxKbps: 0,
  networkTxKbps: 0,
};

function formatRamGb(usedMb: number, totalMb: number): string {
  if (totalMb <= 0) return "-- / -- GB";
  return `${(usedMb / 1024).toFixed(1)} / ${(totalMb / 1024).toFixed(1)} GB`;
}

function formatNetSpeed(kbps: number): string {
  if (!Number.isFinite(kbps) || kbps < 0.1) return "0.0 KB/s";
  if (kbps >= 1024) {
    return `${(kbps / 1024).toFixed(2)} MB/s`;
  }
  return `${kbps.toFixed(1)} KB/s`;
}

export const SystemModule: React.FC<SystemModuleProps> = ({
  isFloatingWidget = false,
}) => {
  const { t } = useTranslation();
  const [metrics, setMetrics] = useState<SystemMetrics>(INITIAL_METRICS);
  const [isWindowVisible, setIsWindowVisible] = useState(true);

  useEffect(() => {
    if (isFloatingWidget) {
      setIsWindowVisible(true);
      return;
    }

    let mounted = true;
    void getCurrentWindow()
      .isVisible()
      .then((vis) => {
        if (mounted) setIsWindowVisible(vis);
      })
      .catch(() => {});

    const unlisten = listen<boolean>(EVENT_DRAWER_STATE, (event) => {
      if (mounted) setIsWindowVisible(event.payload);
    });

    return () => {
      mounted = false;
      void unlisten.then((u) => u());
    };
  }, [isFloatingWidget]);

  const pollMetrics = useCallback(async () => {
    try {
      const sys = await tauriApi.getSystemMetrics();
      setMetrics(sys);
    } catch (err) {
      console.warn("Sistem metrikleri okunamadı:", err);
    }
  }, []);

  useEffect(() => {
    if (!isWindowVisible) return;
    void pollMetrics();
    const timer = window.setInterval(() => {
      if (!document.hidden) {
        void pollMetrics();
      }
    }, POLL_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [isWindowVisible, pollMetrics]);

  return (
    <div className="h-full flex flex-col justify-center space-y-3.5 py-1">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {/* CPU */}
        <div className="glass-card p-3.5 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-2 text-xs font-medium text-text-muted">
              <Cpu size={15} className="text-accent" />
              <span>{t("home.system.cpu")}</span>
            </span>
            <span className="metric-value text-base font-semibold">
              {metrics.cpuUsage.toFixed(1)}%
            </span>
          </div>
          <div className="h-2 w-full rounded-full bg-secondary/55 overflow-hidden">
            <div
              className="h-full rounded-full bg-accent island-transition"
              style={{
                width: `${Math.min(100, Math.max(3, metrics.cpuUsage))}%`,
              }}
            />
          </div>
        </div>

        {/* RAM */}
        <div className="glass-card p-3.5 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-2 text-xs font-medium text-text-muted">
              <HardDrive size={15} className="text-accent" />
              <span>{t("home.system.ram")}</span>
            </span>
            <span className="metric-value text-base font-semibold">
              {metrics.ramUsagePercent.toFixed(0)}%
            </span>
          </div>
          <div className="h-2 w-full rounded-full bg-secondary/55 overflow-hidden">
            <div
              className="h-full rounded-full bg-primary island-transition"
              style={{
                width: `${Math.min(
                  100,
                  Math.max(3, metrics.ramUsagePercent)
                )}%`,
              }}
            />
          </div>
          <p className="metric-value text-[11px] text-text-muted/80 text-right">
            {formatRamGb(metrics.ramUsedMb, metrics.ramTotalMb)}
          </p>
        </div>
      </div>

      {/* Ağ Hızları */}
      <div className="grid grid-cols-2 gap-3">
        <div className="glass-card px-3.5 py-2.5 flex items-center justify-between">
          <span className="inline-flex items-center gap-1.5 text-xs text-text-muted">
            <ArrowDown size={14} className="text-success" />
            <span>{t("home.system.download")}</span>
          </span>
          <span className="metric-value text-xs font-semibold">
            {formatNetSpeed(metrics.networkRxKbps)}
          </span>
        </div>

        <div className="glass-card px-3.5 py-2.5 flex items-center justify-between">
          <span className="inline-flex items-center gap-1.5 text-xs text-text-muted">
            <ArrowUp size={14} className="text-accent" />
            <span>{t("home.system.upload")}</span>
          </span>
          <span className="metric-value text-xs font-semibold">
            {formatNetSpeed(metrics.networkTxKbps)}
          </span>
        </div>
      </div>
    </div>
  );
};
