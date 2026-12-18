import React, { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  Activity,
  ArrowDown,
  ArrowUp,
  Cpu,
  HardDrive,
  Music2,
  Pause,
  Play,
  SkipBack,
  SkipForward,
} from "lucide-react";
import { EVENT_MASCOT_MOOD_OVERRIDE, tauriApi } from "@/services/tauri";
import { MascotCompanion } from "@/modules/home/MascotCompanion";
import type { MascotMood, MediaState, SystemMetrics } from "@/types";

const EVENT_DRAWER_STATE = "kopis://drawer-state";
const POLL_INTERVAL_MS = 2000;

interface HomeModuleProps {
  mascotVisible?: boolean;
  hasActiveNotification?: boolean;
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

const INITIAL_MEDIA: MediaState = {
  title: "",
  artist: "",
  album: "",
  isPlaying: false,
  hasActiveSession: false,
};

function formatRamGb(usedMb: number, totalMb: number): string {
  if (totalMb <= 0) return "-- / -- GB";
  const usedGb = (usedMb / 1024).toFixed(1);
  const totalGb = (totalMb / 1024).toFixed(1);
  return `${usedGb} / ${totalGb} GB`;
}

function formatNetSpeed(kbps: number): string {
  if (!Number.isFinite(kbps) || kbps < 0.1) return "0.0 KB/s";
  if (kbps >= 1024) {
    return `${(kbps / 1024).toFixed(2)} MB/s`;
  }
  return `${kbps.toFixed(1)} KB/s`;
}

export const HomeModule: React.FC<HomeModuleProps> = ({
  mascotVisible = true,
  hasActiveNotification = false,
  isFloatingWidget = false,
}) => {
  const { t } = useTranslation();

  const [metrics, setMetrics] = useState<SystemMetrics>(INITIAL_METRICS);
  const [media, setMedia] = useState<MediaState>(INITIAL_MEDIA);
  const [isWindowVisible, setIsWindowVisible] = useState<boolean>(true);
  const [mascotHovered, setMascotHovered] = useState(false);
  const [mascotSleeping, setMascotSleeping] = useState(false);
  const [externalMood, setExternalMood] = useState<MascotMood | null>(null);
  const [mediaBusy, setMediaBusy] = useState(false);

  // Dosya dönüştürücü gibi diğer modüllerden gelen geçici maskot durumu (working / success)
  useEffect(() => {
    const unlisten = listen<MascotMood | null>(
      EVENT_MASCOT_MOOD_OVERRIDE,
      (ev) => {
        setExternalMood(ev.payload);
      }
    );
    return () => {
      void unlisten.then((u) => u());
    };
  }, []);

  // Çekmece gizliyken arka plan CPU tüketimini sıfırlamak için görünürlüğü izle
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

  const pollSnapshot = useCallback(async () => {
    try {
      const [sys, med] = await Promise.all([
        tauriApi.getSystemMetrics(),
        tauriApi.getMediaState(),
      ]);
      setMetrics(sys);
      setMedia(med);
    } catch (err) {
      console.warn("Hızlı Bakış verisi alınamadı:", err);
    }
  }, []);

  // Yalnızca pencere görünürken 2 saniyede bir düşük frekanslı polling
  useEffect(() => {
    if (!isWindowVisible) return;

    void pollSnapshot();
    const timer = window.setInterval(() => {
      if (!document.hidden) {
        void pollSnapshot();
      }
    }, POLL_INTERVAL_MS);

    return () => window.clearInterval(timer);
  }, [isWindowVisible, pollSnapshot]);

  const handleMediaAction = async (
    action: "previous" | "play_pause" | "next"
  ) => {
    if (mediaBusy) return;
    setMediaBusy(true);
    try {
      await tauriApi.mediaControl(action);
      // Kısa gecikme sonrası yeni parça / oynatma durumunu oku
      window.setTimeout(() => {
        void tauriApi
          .getMediaState()
          .then(setMedia)
          .catch(() => {});
      }, 220);
    } catch (err) {
      console.warn("Medya komutu başarısız:", err);
    } finally {
      setMediaBusy(false);
    }
  };

  const mascotMood: MascotMood = hasActiveNotification
    ? "notification"
    : externalMood
    ? externalMood
    : mascotHovered
    ? "hover"
    : mascotSleeping
    ? "sleep"
    : metrics.cpuUsage >= 75
    ? "working"
    : "idle";

  return (
    <div className="space-y-3 text-sm">
      {/* 1. Masaüstü Dostu (Maskot Placeholder Alanı — ayarlara bağlı) */}
      {mascotVisible && (
        <section className="glass-card p-3 flex items-center gap-3">
          <MascotCompanion
            mood={mascotMood}
            size={76}
            title={t("home.mascot.toggleSleepHint")}
            onClick={() => setMascotSleeping((prev) => !prev)}
            onMouseEnter={() => setMascotHovered(true)}
            onMouseLeave={() => setMascotHovered(false)}
          />
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-sm font-semibold truncate">
                {t("home.mascot.greeting")}
              </h2>
              <span className="px-2 py-0.5 rounded-pill text-[10px] font-medium uppercase tracking-wide bg-primary/50 text-on-primary">
                {mascotMood}
              </span>
            </div>
            <p className="text-xs text-text-muted leading-snug">
              {t(`home.mascot.states.${mascotMood}`)}
            </p>
          </div>
        </section>
      )}

      {/* 2. Windows Anlık Medya Oynatıcı Kontrolü */}
      <section className="glass-card p-3 space-y-2.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5 text-xs font-medium text-text-muted">
            <Music2 size={14} className="text-accent" />
            <span>{t("home.media.title")}</span>
          </div>
          {media.hasActiveSession && media.isPlaying && (
            <span className="inline-flex items-center gap-0.5 h-3">
              <span className="w-0.5 h-2 bg-success rounded-full animate-pulse" />
              <span className="w-0.5 h-3 bg-success rounded-full animate-pulse" />
              <span className="w-0.5 h-1.5 bg-success rounded-full animate-pulse" />
            </span>
          )}
        </div>

        <div className="flex items-center justify-between gap-3">
          {media.hasActiveSession ? (
            <div className="min-w-0 flex-1">
              <p className="font-medium text-xs text-text-main truncate">
                {media.title || t("home.media.title")}
              </p>
              <p className="text-[11px] text-text-muted truncate">
                {media.artist || t("home.media.unknownArtist")}
                {media.album ? ` • ${media.album}` : ""}
              </p>
            </div>
          ) : (
            <p className="text-xs text-text-muted italic flex-1 truncate">
              {t("home.media.empty")}
            </p>
          )}

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              disabled={mediaBusy}
              onClick={() => void handleMediaAction("previous")}
              title={t("home.media.previous")}
              className="p-1.5 rounded-lg text-text-muted hover:text-text-main hover:bg-[var(--color-hover-surface)] transition-colors disabled:opacity-50"
            >
              <SkipBack size={15} />
            </button>

            <button
              type="button"
              disabled={mediaBusy}
              onClick={() => void handleMediaAction("play_pause")}
              title={
                media.isPlaying ? t("home.media.pause") : t("home.media.play")
              }
              className="p-2 rounded-pill bg-primary text-on-primary hover:opacity-90 transition-opacity disabled:opacity-50 shadow-sm"
            >
              {media.isPlaying ? <Pause size={15} /> : <Play size={15} />}
            </button>

            <button
              type="button"
              disabled={mediaBusy}
              onClick={() => void handleMediaAction("next")}
              title={t("home.media.next")}
              className="p-1.5 rounded-lg text-text-muted hover:text-text-main hover:bg-[var(--color-hover-surface)] transition-colors disabled:opacity-50"
            >
              <SkipForward size={15} />
            </button>
          </div>
        </div>
      </section>

      {/* 3. Sistem Monitörü (CPU, RAM, Ağ İndirme / Yükleme) */}
      <section className="glass-card p-3 space-y-3">
        <div className="flex items-center gap-1.5 text-xs font-medium text-text-muted">
          <Activity size={14} className="text-accent" />
          <span>{t("home.system.title")}</span>
        </div>

        {/* CPU Barı (Secondary #D8E2DC / #4A5D57 zemin üzerinde) */}
        <div className="space-y-1">
          <div className="flex items-center justify-between text-xs">
            <span className="inline-flex items-center gap-1.5 text-text-muted">
              <Cpu size={13} />
              <span>{t("home.system.cpu")}</span>
            </span>
            <span className="metric-value text-xs font-medium w-16 text-right">
              {metrics.cpuUsage.toFixed(1)}%
            </span>
          </div>
          <div className="h-2 w-full rounded-pill bg-secondary/75 overflow-hidden">
            <div
              className="h-full rounded-pill bg-accent transition-all duration-500 ease-out"
              style={{
                width: `${Math.min(100, Math.max(2, metrics.cpuUsage))}%`,
              }}
            />
          </div>
        </div>

        {/* RAM Barı (Secondary #D8E2DC / #4A5D57 zemin üzerinde) */}
        <div className="space-y-1">
          <div className="flex items-center justify-between text-xs">
            <span className="inline-flex items-center gap-1.5 text-text-muted">
              <HardDrive size={13} />
              <span>{t("home.system.ram")}</span>
            </span>
            <div className="metric-value text-xs flex items-center gap-1.5">
              <span className="text-text-muted text-[11px]">
                {formatRamGb(metrics.ramUsedMb, metrics.ramTotalMb)}
              </span>
              <span className="font-medium w-12 text-right">
                {metrics.ramUsagePercent.toFixed(0)}%
              </span>
            </div>
          </div>
          <div className="h-2 w-full rounded-pill bg-secondary/75 overflow-hidden">
            <div
              className="h-full rounded-pill bg-primary transition-all duration-500 ease-out"
              style={{
                width: `${Math.min(
                  100,
                  Math.max(2, metrics.ramUsagePercent)
                )}%`,
              }}
            />
          </div>
        </div>

        {/* Ağ İndirme / Yükleme Hızı */}
        <div className="grid grid-cols-2 gap-2 pt-0.5">
          <div className="rounded-widget px-2.5 py-1.5 bg-secondary/45 border border-glass-border flex items-center justify-between">
            <span className="inline-flex items-center gap-1 text-[11px] text-text-muted">
              <ArrowDown size={12} className="text-success" />
              <span>{t("home.system.download")}</span>
            </span>
            <span className="metric-value text-[11px] font-medium text-right min-w-[4.5rem]">
              {formatNetSpeed(metrics.networkRxKbps)}
            </span>
          </div>

          <div className="rounded-widget px-2.5 py-1.5 bg-secondary/45 border border-glass-border flex items-center justify-between">
            <span className="inline-flex items-center gap-1 text-[11px] text-text-muted">
              <ArrowUp size={12} className="text-accent" />
              <span>{t("home.system.upload")}</span>
            </span>
            <span className="metric-value text-[11px] font-medium text-right min-w-[4.5rem]">
              {formatNetSpeed(metrics.networkTxKbps)}
            </span>
          </div>
        </div>
      </section>
    </div>
  );
};
