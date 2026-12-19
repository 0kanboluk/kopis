import React, { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  Activity,
  ArrowDown,
  ArrowUp,
  Cpu,
  ExternalLink,
  HardDrive,
  Music2,
  Pause,
  Play,
  SkipBack,
  SkipForward,
} from "lucide-react";
import { EVENT_MASCOT_MOOD_OVERRIDE, tauriApi } from "@/services/tauri";
import { MascotCompanion } from "@/modules/home/MascotCompanion";
import type { MascotMood, MediaState, SystemMetrics, WidgetId } from "@/types";

const EVENT_DRAWER_STATE = "kopis://drawer-state";
const POLL_INTERVAL_MS = 2000;
const CARD_TEAR_OFF_THRESHOLD_PX = 32;
const MEDIA_CLICK_COOLDOWN_MS = 130;

interface HomeModuleProps {
  mascotVisible?: boolean;
  hasActiveNotification?: boolean;
  isFloatingWidget?: boolean;
  /** Yalnızca tek bir koparılmış kart render edilecekse belirtilir */
  standaloneWidget?: WidgetId;
  onTearOffWidget?: (
    widgetId: WidgetId,
    dropScreenPos?: { x: number; y: number }
  ) => Promise<void>;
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

interface DetachableCardWrapperProps {
  widgetId: WidgetId;
  enabled: boolean;
  detachHint: string;
  releasingHint: string;
  onTearOff?: (
    widgetId: WidgetId,
    dropScreenPos?: { x: number; y: number }
  ) => Promise<void>;
  className?: string;
  children: (detachButton: React.ReactNode) => React.ReactNode;
}

/**
 * Bireysel widget kartlarını (`media`, `system`, `mascot`) fareyle basılı tutup
 * >= 32px dışarı sürükleyerek veya köşedeki ayır ikonuna tıklayarak mini yüzen
 * pencereye dönüştüren sarmalayıcı.
 */
const DetachableCardWrapper: React.FC<DetachableCardWrapperProps> = ({
  widgetId,
  enabled,
  detachHint,
  releasingHint,
  onTearOff,
  className = "",
  children,
}) => {
  const [draggingOut, setDraggingOut] = useState(false);
  const dragRef = useRef<{
    startX: number;
    startY: number;
    crossed: boolean;
  } | null>(null);

  const handlePointerDown = (e: React.PointerEvent<HTMLElement>) => {
    if (!enabled || !onTearOff || e.button !== 0) return;
    // Oynat/duraklat veya ayır butonu gibi etkileşimli kontrollerden sürükleme başlatma
    if ((e.target as HTMLElement).closest("[data-no-tearoff]")) {
      return;
    }

    e.currentTarget.setPointerCapture(e.pointerId);
    void tauriApi.cancelScheduledHide();
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      crossed: false,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLElement>) => {
    const st = dragRef.current;
    if (!st) return;
    void tauriApi.cancelScheduledHide();

    const dist = Math.hypot(e.clientX - st.startX, e.clientY - st.startY);
    if (dist >= CARD_TEAR_OFF_THRESHOLD_PX && !st.crossed) {
      st.crossed = true;
      setDraggingOut(true);
    } else if (dist < CARD_TEAR_OFF_THRESHOLD_PX && st.crossed) {
      st.crossed = false;
      setDraggingOut(false);
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLElement>) => {
    const st = dragRef.current;
    dragRef.current = null;
    setDraggingOut(false);

    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }

    if (st?.crossed && onTearOff) {
      const dropPos = {
        x: Math.max(20, e.screenX - 150),
        y: Math.max(20, e.screenY - 24),
      };
      void onTearOff(widgetId, dropPos);
    }
  };

  const detachButton =
    enabled && onTearOff ? (
      <button
        type="button"
        data-no-tearoff
        onClick={(e) => {
          e.stopPropagation();
          void onTearOff(widgetId);
        }}
        title={detachHint}
        className="p-1 rounded-lg text-text-muted/75 hover:text-text-main hover:bg-[var(--color-hover-surface)] transition-colors shrink-0"
      >
        <ExternalLink size={12} />
      </button>
    ) : null;

  return (
    <section
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={() => {
        dragRef.current = null;
        setDraggingOut(false);
      }}
      className={`${className} transition-all touch-none ${
        enabled ? "cursor-grab active:cursor-grabbing" : ""
      } ${draggingOut ? "ring-2 ring-accent/70 scale-[0.99] opacity-90" : ""}`}
    >
      {draggingOut && (
        <div className="mb-1.5 px-2 py-0.5 rounded-pill text-[10px] font-medium bg-primary text-on-primary text-center animate-pulse">
          {releasingHint}
        </div>
      )}
      {children(detachButton)}
    </section>
  );
};

export const HomeModule: React.FC<HomeModuleProps> = ({
  mascotVisible = true,
  hasActiveNotification = false,
  isFloatingWidget = false,
  standaloneWidget,
  onTearOffWidget,
}) => {
  const { t } = useTranslation();

  const [metrics, setMetrics] = useState<SystemMetrics>(INITIAL_METRICS);
  const [media, setMedia] = useState<MediaState>(INITIAL_MEDIA);
  const [isWindowVisible, setIsWindowVisible] = useState<boolean>(true);
  const [mascotHovered, setMascotHovered] = useState(false);
  const [mascotSleeping, setMascotSleeping] = useState(false);
  const [externalMood, setExternalMood] = useState<MascotMood | null>(null);

  const lastMediaClickRef = useRef<number>(0);
  const mediaRefreshTimerRef = useRef<number | null>(null);
  const inFlightMediaSendRef = useRef<boolean>(false);

  const showMascot =
    standaloneWidget === "mascot" || (!standaloneWidget && mascotVisible);
  const showMedia = standaloneWidget === "media" || !standaloneWidget;
  const showSystem = standaloneWidget === "system" || !standaloneWidget;
  const canTearOff = !isFloatingWidget && !standaloneWidget && !!onTearOffWidget;

  useEffect(() => {
    return () => {
      if (mediaRefreshTimerRef.current !== null) {
        window.clearTimeout(mediaRefreshTimerRef.current);
      }
    };
  }, []);

  // Dosya dönüştürücü gibi modüllerden gelen geçici maskot durumu (working / success)
  useEffect(() => {
    if (!showMascot) return;
    const unlisten = listen<MascotMood | null>(
      EVENT_MASCOT_MOOD_OVERRIDE,
      (ev) => {
        setExternalMood(ev.payload);
      }
    );
    return () => {
      void unlisten.then((u) => u());
    };
  }, [showMascot]);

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
      const tasks: Promise<void>[] = [];
      if (showSystem) {
        tasks.push(
          tauriApi.getSystemMetrics().then((sys) => {
            setMetrics(sys);
          })
        );
      }
      if (showMedia) {
        tasks.push(
          tauriApi.getMediaState().then((med) => {
            setMedia(med);
          })
        );
      }
      if (tasks.length > 0) {
        await Promise.all(tasks);
      }
    } catch (err) {
      console.warn("Hızlı Bakış verisi alınamadı:", err);
    }
  }, [showSystem, showMedia]);

  useEffect(() => {
    if (!isWindowVisible || (!showSystem && !showMedia)) return;

    void pollSnapshot();
    const timer = window.setInterval(() => {
      if (!document.hidden) {
        void pollSnapshot();
      }
    }, POLL_INTERVAL_MS);

    return () => window.clearInterval(timer);
  }, [isWindowVisible, showSystem, showMedia, pollSnapshot]);

  /**
   * Hızlı tıklamalarda arayüzü kilitlemeyen, 130ms debounce'lu ve tek seferlik (~250ms)
   * parça bilgisi tazeleyen medya kontrol yöneticisi.
   */
  const handleMediaAction = async (
    action: "previous" | "play_pause" | "next"
  ) => {
    const now = performance.now();
    if (
      inFlightMediaSendRef.current ||
      now - lastMediaClickRef.current < MEDIA_CLICK_COOLDOWN_MS
    ) {
      return;
    }
    lastMediaClickRef.current = now;
    inFlightMediaSendRef.current = true;

    if (action === "play_pause") {
      setMedia((prev) =>
        prev.hasActiveSession ? { ...prev, isPlaying: !prev.isPlaying } : prev
      );
    }

    try {
      await tauriApi.mediaControl(action);
    } catch (err) {
      console.warn("Medya komutu başarısız:", err);
    } finally {
      inFlightMediaSendRef.current = false;

      // Üst üste tıklamalarda önceki bekleyen zamanlayıcıyı iptal et, tek sefer tazele
      if (mediaRefreshTimerRef.current !== null) {
        window.clearTimeout(mediaRefreshTimerRef.current);
      }
      mediaRefreshTimerRef.current = window.setTimeout(() => {
        mediaRefreshTimerRef.current = null;
        void tauriApi
          .getMediaState()
          .then(setMedia)
          .catch(() => {});
      }, 250);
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

  const cardSurfaceClass = standaloneWidget ? "space-y-2.5" : "glass-card p-3";

  return (
    <div className="space-y-3 text-sm">
      {/* 1. Masaüstü Dostu (Maskot Kartı) */}
      {showMascot && (
        <DetachableCardWrapper
          widgetId="mascot"
          enabled={canTearOff}
          detachHint={t("widgets.detachCardHint")}
          releasingHint={t("widgets.releasingCard")}
          onTearOff={onTearOffWidget}
          className={standaloneWidget ? "" : "glass-card p-3"}
        >
          {(detachBtn) => (
            <div className="flex items-center gap-3">
              <div data-no-tearoff>
                <MascotCompanion
                  mood={mascotMood}
                  size={standaloneWidget ? 68 : 76}
                  title={t("home.mascot.toggleSleepHint")}
                  onClick={() => setMascotSleeping((prev) => !prev)}
                  onMouseEnter={() => setMascotHovered(true)}
                  onMouseLeave={() => setMascotHovered(false)}
                />
              </div>
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex items-center justify-between gap-1.5">
                  <h2 className="font-display text-sm font-semibold truncate">
                    {t("home.mascot.greeting")}
                  </h2>
                  <div className="flex items-center gap-1 shrink-0">
                    <span className="px-2 py-0.5 rounded-pill text-[10px] font-medium uppercase tracking-wide bg-primary/50 text-on-primary">
                      {mascotMood}
                    </span>
                    {detachBtn}
                  </div>
                </div>
                <p className="text-xs text-text-muted leading-snug">
                  {t(`home.mascot.states.${mascotMood}`)}
                </p>
              </div>
            </div>
          )}
        </DetachableCardWrapper>
      )}

      {/* 2. Windows Anlık Medya Oynatıcı Kartı */}
      {showMedia && (
        <DetachableCardWrapper
          widgetId="media"
          enabled={canTearOff}
          detachHint={t("widgets.detachCardHint")}
          releasingHint={t("widgets.releasingCard")}
          onTearOff={onTearOffWidget}
          className={`${cardSurfaceClass} space-y-2.5`}
        >
          {(detachBtn) => (
            <>
              {!standaloneWidget && (
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5 text-xs font-medium text-text-muted">
                    <Music2 size={14} className="text-accent" />
                    <span>{t("home.media.title")}</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {media.hasActiveSession && media.isPlaying && (
                      <span className="inline-flex items-center gap-0.5 h-3">
                        <span className="w-0.5 h-2 bg-success rounded-full animate-pulse" />
                        <span className="w-0.5 h-3 bg-success rounded-full animate-pulse" />
                        <span className="w-0.5 h-1.5 bg-success rounded-full animate-pulse" />
                      </span>
                    )}
                    {detachBtn}
                  </div>
                </div>
              )}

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

                <div
                  data-no-tearoff
                  className="flex items-center gap-1 shrink-0"
                >
                  <button
                    type="button"
                    onClick={() => void handleMediaAction("previous")}
                    title={t("home.media.previous")}
                    className="p-1.5 rounded-lg text-text-muted hover:text-text-main hover:bg-[var(--color-hover-surface)] active:scale-95 transition-all"
                  >
                    <SkipBack size={15} />
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleMediaAction("play_pause")}
                    title={
                      media.isPlaying
                        ? t("home.media.pause")
                        : t("home.media.play")
                    }
                    className="p-2 rounded-pill bg-primary text-on-primary hover:opacity-90 active:scale-95 transition-all shadow-sm"
                  >
                    {media.isPlaying ? <Pause size={15} /> : <Play size={15} />}
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleMediaAction("next")}
                    title={t("home.media.next")}
                    className="p-1.5 rounded-lg text-text-muted hover:text-text-main hover:bg-[var(--color-hover-surface)] active:scale-95 transition-all"
                  >
                    <SkipForward size={15} />
                  </button>
                </div>
              </div>
            </>
          )}
        </DetachableCardWrapper>
      )}

      {/* 3. Sistem Monitörü Kartı (CPU, RAM, Ağ İndirme / Yükleme) */}
      {showSystem && (
        <DetachableCardWrapper
          widgetId="system"
          enabled={canTearOff}
          detachHint={t("widgets.detachCardHint")}
          releasingHint={t("widgets.releasingCard")}
          onTearOff={onTearOffWidget}
          className={`${cardSurfaceClass} space-y-3`}
        >
          {(detachBtn) => (
            <>
              {!standaloneWidget && (
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5 text-xs font-medium text-text-muted">
                    <Activity size={14} className="text-accent" />
                    <span>{t("home.system.title")}</span>
                  </div>
                  {detachBtn}
                </div>
              )}

              {/* CPU Barı */}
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

              {/* RAM Barı */}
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
            </>
          )}
        </DetachableCardWrapper>
      )}
    </div>
  );
};
