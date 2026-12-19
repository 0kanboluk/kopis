import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  Disc3,
  Music,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
} from "lucide-react";
import { tauriApi } from "@/services/tauri";
import type { MediaState } from "@/types";

const EVENT_DRAWER_STATE = "kopis://drawer-state";
const POLL_INTERVAL_MS = 2000;
const MEDIA_CLICK_COOLDOWN_MS = 130;
const ESTIMATED_TRACK_SECONDS = 210; // GSMTC süre vermediğinde görsel dalga ilerlemesi için

interface MediaModuleProps {
  isFloatingWidget?: boolean;
}

const INITIAL_MEDIA: MediaState = {
  title: "",
  artist: "",
  album: "",
  isPlaying: false,
  hasActiveSession: false,
};

function formatClock(sec: number): string {
  const clean = Math.max(0, Math.floor(sec));
  const m = String(Math.floor(clean / 60)).padStart(2, "0");
  const s = String(clean % 60).padStart(2, "0");
  return `${m}:${s}`;
}

/**
 * SVG Dalgalı (Wavy) Medya İlerleme Çubuğu
 */
const WavyProgressBar: React.FC<{
  progress: number; // 0..1
  isPlaying: boolean;
  phase: number;
}> = ({ progress, isPlaying, phase }) => {
  const clamped = Math.min(1, Math.max(0.03, progress));
  const totalWidth = 360;
  const activeEnd = Math.round(totalWidth * clamped);

  const wavePath = useMemo(() => {
    const amplitude = isPlaying ? 3.2 : 1.4;
    const wavelength = 18;
    let d = `M 0 10`;
    for (let x = 2; x <= activeEnd; x += 2) {
      const y =
        10 + Math.sin((x / wavelength) * Math.PI * 2 + phase) * amplitude;
      d += ` L ${x} ${y.toFixed(2)}`;
    }
    return d;
  }, [activeEnd, isPlaying, phase]);

  return (
    <svg
      viewBox={`0 0 ${totalWidth} 20`}
      preserveAspectRatio="none"
      className="w-full h-5 overflow-visible"
      aria-hidden="true"
    >
      {/* Kalan kısım: ince düz çizgi */}
      <line
        x1={activeEnd}
        y1={10}
        x2={totalWidth}
        y2={10}
        stroke="currentColor"
        className="text-text-muted/25"
        strokeWidth="2"
        strokeLinecap="round"
      />
      {/* Çalınan kısım: yumuşak dalgalı çizgi */}
      <path
        d={wavePath}
        fill="none"
        stroke="var(--color-accent)"
        strokeWidth="2.3"
        strokeLinecap="round"
      />
      {/* İlerleme başlığı noktası */}
      <circle cx={activeEnd} cy={10} r="3.5" fill="var(--color-accent)" />
    </svg>
  );
};

export const MediaModule: React.FC<MediaModuleProps> = ({
  isFloatingWidget = false,
}) => {
  const { t } = useTranslation();

  const [media, setMedia] = useState<MediaState>(INITIAL_MEDIA);
  const [isWindowVisible, setIsWindowVisible] = useState(true);
  const [volume, setVolume] = useState(78);
  const [muted, setMuted] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(48);
  const [wavePhase, setWavePhase] = useState(0);

  const lastMediaClickRef = useRef<number>(0);
  const mediaRefreshTimerRef = useRef<number | null>(null);
  const inFlightMediaSendRef = useRef<boolean>(false);
  const prevTitleRef = useRef<string>("");

  useEffect(() => {
    return () => {
      if (mediaRefreshTimerRef.current !== null) {
        window.clearTimeout(mediaRefreshTimerRef.current);
      }
    };
  }, []);

  // Parça değiştiğinde görsel süreyi sıfırla
  useEffect(() => {
    if (media.title && media.title !== prevTitleRef.current) {
      prevTitleRef.current = media.title;
      setElapsedSec(12);
    }
  }, [media.title]);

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

  const pollMedia = useCallback(async () => {
    try {
      const state = await tauriApi.getMediaState();
      setMedia(state);
    } catch (err) {
      console.warn("Medya durumu okunamadı:", err);
    }
  }, []);

  useEffect(() => {
    if (!isWindowVisible) return;
    void pollMedia();
    const timer = window.setInterval(() => {
      if (!document.hidden) {
        void pollMedia();
      }
    }, POLL_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [isWindowVisible, pollMedia]);

  // Çalma sırasında dalga fazı ve süre sayacı (yalnızca görünürken ve çalarken)
  useEffect(() => {
    if (!isWindowVisible || !media.hasActiveSession || !media.isPlaying) return;
    const tick = window.setInterval(() => {
      setWavePhase((p) => (p + 0.45) % (Math.PI * 2));
      setElapsedSec((s) => (s + 1) % ESTIMATED_TRACK_SECONDS);
    }, 1000);
    return () => window.clearInterval(tick);
  }, [isWindowVisible, media.hasActiveSession, media.isPlaying]);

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
    } else {
      setElapsedSec(0);
    }

    try {
      await tauriApi.mediaControl(action);
    } catch (err) {
      console.warn("Medya komutu başarısız:", err);
    } finally {
      inFlightMediaSendRef.current = false;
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

  const progressRatio = media.hasActiveSession
    ? Math.min(0.96, Math.max(0.06, elapsedSec / ESTIMATED_TRACK_SECONDS))
    : 0.04;

  return (
    <div className="h-full flex flex-col justify-center py-2 space-y-5">
      {/* Üst Ana Satır: Albüm Kapağı (64x64) + Parça Bilgisi + Dairesiz Büyük Kontroller */}
      <div className="flex items-center gap-4">
        {/* Sol: 64x64px Yuvarlatılmış Albüm Kapağı + Sağ Alt Nota Rozeti */}
        <div className="relative w-16 h-16 shrink-0">
          <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-primary/65 via-accent/35 to-secondary/60 flex items-center justify-center shadow-sm overflow-hidden">
            <Disc3
              size={28}
              strokeWidth={1.6}
              className={`text-on-primary/80 dark:text-white/85 ${
                media.isPlaying ? "animate-spin" : ""
              }`}
              style={{ animationDuration: "8s" }}
            />
          </div>
          <span className="absolute -bottom-1 -right-1 w-6 h-6 rounded-full bg-[#FBDCDC] dark:bg-[#F5CAC3] text-[#6B2D36] dark:text-[#1F1417] flex items-center justify-center shadow-sm">
            <Music size={12} strokeWidth={2.2} />
          </span>
        </div>

        {/* Orta: Space Grotesk Şarkı Adı + Pastel Sanatçı Adı */}
        <div className="min-w-0 flex-1 space-y-0.5">
          {media.hasActiveSession ? (
            <>
              <h2 className="font-display text-base sm:text-lg font-semibold text-text-main truncate leading-tight">
                {media.title || t("home.media.title")}
              </h2>
              <p className="text-xs sm:text-sm font-medium text-accent truncate">
                {media.artist || t("home.media.unknownArtist")}
              </p>
              {media.album && (
                <p className="text-[11px] text-text-muted/75 truncate">
                  {media.album}
                </p>
              )}
            </>
          ) : (
            <>
              <h2 className="font-display text-base font-semibold text-text-main/90 truncate">
                {t("home.media.empty")}
              </h2>
              <p className="text-xs text-text-muted/75 truncate">
                Spotify • Browser • Apple Music
              </p>
            </>
          )}
        </div>

        {/* Sağ: Arkasında Daire Olmayan Net/Büyük Prev / Play-Pause / Next + İnce Ses Çizgisi */}
        <div className="flex flex-col items-end gap-2.5 shrink-0">
          <div className="flex items-center gap-3.5">
            <button
              type="button"
              onClick={() => void handleMediaAction("previous")}
              title={t("home.media.previous")}
              className="text-text-muted hover:text-text-main island-transition active:scale-95"
            >
              <SkipBack size={20} strokeWidth={1.9} />
            </button>

            <button
              type="button"
              onClick={() => void handleMediaAction("play_pause")}
              title={
                media.isPlaying ? t("home.media.pause") : t("home.media.play")
              }
              className="text-text-main hover:text-accent island-transition active:scale-95"
            >
              {media.isPlaying ? (
                <Pause size={25} strokeWidth={2.1} />
              ) : (
                <Play size={25} strokeWidth={2.1} />
              )}
            </button>

            <button
              type="button"
              onClick={() => void handleMediaAction("next")}
              title={t("home.media.next")}
              className="text-text-muted hover:text-text-main island-transition active:scale-95"
            >
              <SkipForward size={20} strokeWidth={1.9} />
            </button>
          </div>

          {/* İnce Ses Çizgisi */}
          <div className="flex items-center gap-1.5 w-24">
            <button
              type="button"
              onClick={() => setMuted((m) => !m)}
              className="text-text-muted/70 hover:text-text-main island-transition active:scale-95"
            >
              {muted || volume === 0 ? (
                <VolumeX size={13} strokeWidth={1.8} />
              ) : (
                <Volume2 size={13} strokeWidth={1.8} />
              )}
            </button>
            <div className="relative flex-1 h-1 rounded-full bg-text-muted/20 overflow-hidden">
              <div
                className="h-full rounded-full bg-accent/85 island-transition"
                style={{ width: `${muted ? 0 : volume}%` }}
              />
              <input
                type="range"
                min={0}
                max={100}
                value={muted ? 0 : volume}
                onChange={(e) => {
                  setMuted(false);
                  setVolume(Number(e.target.value));
                }}
                aria-label="Volume"
                className="absolute inset-0 opacity-0 cursor-pointer w-full"
              />
            </div>
          </div>
        </div>
      </div>

      {/* Alt: SVG Dalgalı İlerleme Çubuğu + JetBrains Mono Süreler */}
      <div className="flex items-center gap-3 pt-1">
        <span className="metric-value text-[11px] text-text-muted/85 w-10">
          {media.hasActiveSession ? formatClock(elapsedSec) : "00:00"}
        </span>

        <div className="flex-1">
          <WavyProgressBar
            progress={progressRatio}
            isPlaying={media.hasActiveSession && media.isPlaying}
            phase={wavePhase}
          />
        </div>

        <span className="metric-value text-[11px] text-text-muted/85 w-10 text-right">
          {media.hasActiveSession
            ? formatClock(ESTIMATED_TRACK_SECONDS)
            : "--:--"}
        </span>
      </div>
    </div>
  );
};
