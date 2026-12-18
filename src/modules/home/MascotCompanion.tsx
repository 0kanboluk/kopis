import React from "react";
import type { MascotMood } from "@/types";

export interface MascotCompanionProps {
  mood: MascotMood;
  /** 64px - 96px arası önerilir (varsayılan: 76px) */
  size?: number;
  title?: string;
  onClick?: () => void;
  onMouseEnter?: () => void;
  onMouseLeave?: () => void;
}

/**
 * Masaüstü Dostu (Maskot) Bileşeni.
 *
 * NOT (Sanat / Animasyon Entegrasyonu):
 * Özel Lottie (.json) veya hareketli WebP çizimleri hazır olduğunda yalnızca bu dosyadaki
 * `renderPlaceholderArtwork(mood)` fonksiyonunu ilgili `mood`
 * ("idle" | "hover" | "notification" | "working" | "sleep" | "success")
 * eşlemesiyle değiştirmeniz yeterlidir; uygulamanın geri kalanı aynı prop sözleşmesini kullanır.
 */
export const MascotCompanion: React.FC<MascotCompanionProps> = ({
  mood,
  size = 76,
  title,
  onClick,
  onMouseEnter,
  onMouseLeave,
}) => {
  const clampedSize = Math.min(96, Math.max(64, size));

  return (
    <button
      type="button"
      onClick={onClick}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      title={title}
      style={{ width: clampedSize, height: clampedSize }}
      className={`relative shrink-0 rounded-2xl flex items-center justify-center transition-all duration-300 select-none
        bg-primary/30 border-2 border-primary/80 shadow-sm hover:scale-[1.03] active:scale-95 ${
          mood === "notification"
            ? "ring-2 ring-accent/60 animate-pulse"
            : mood === "success"
            ? "ring-2 ring-success/70"
            : ""
        }`}
    >
      {renderPlaceholderArtwork(mood)}

      {/* Durum rozeti noktası */}
      <span
        className={`absolute -top-1 -right-1 h-3 w-3 rounded-pill border border-white/80 transition-colors ${
          mood === "notification"
            ? "bg-accent"
            : mood === "working"
            ? "bg-primary animate-ping"
            : mood === "sleep"
            ? "bg-offline"
            : "bg-success"
        }`}
      />
    </button>
  );
};

function renderPlaceholderArtwork(mood: MascotMood) {
  return (
    <svg
      viewBox="0 0 64 64"
      className="w-12 h-12 overflow-visible"
      aria-hidden="true"
    >
      {/* Kulaklar */}
      <path
        d="M14 26 L18 11 L28 20 Z"
        fill="var(--color-primary)"
        stroke="var(--color-on-primary)"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <path
        d="M50 26 L46 11 L36 20 Z"
        fill="var(--color-primary)"
        stroke="var(--color-on-primary)"
        strokeWidth="2"
        strokeLinejoin="round"
      />

      {/* Gövde / Yüz */}
      <rect
        x="11"
        y="18"
        width="42"
        height="34"
        rx="17"
        fill="var(--color-primary)"
        stroke="var(--color-on-primary)"
        strokeWidth="2"
      />

      {/* Yanak allığı */}
      <circle
        cx="19"
        cy="38"
        r={mood === "hover" || mood === "success" ? "4" : "3"}
        fill="var(--color-accent)"
        opacity={mood === "sleep" ? "0.35" : "0.75"}
      />
      <circle
        cx="45"
        cy="38"
        r={mood === "hover" || mood === "success" ? "4" : "3"}
        fill="var(--color-accent)"
        opacity={mood === "sleep" ? "0.35" : "0.75"}
      />

      {/* Gözler (mood'a göre değişir) */}
      {mood === "sleep" ? (
        <>
          <path
            d="M21 33 Q24.5 36 28 33"
            fill="none"
            stroke="var(--color-on-primary)"
            strokeWidth="2.2"
            strokeLinecap="round"
          />
          <path
            d="M36 33 Q39.5 36 43 33"
            fill="none"
            stroke="var(--color-on-primary)"
            strokeWidth="2.2"
            strokeLinecap="round"
          />
          <text
            x="48"
            y="14"
            fontSize="9"
            fontWeight="700"
            fill="var(--color-on-primary)"
          >
            zZ
          </text>
        </>
      ) : mood === "hover" || mood === "success" ? (
        <>
          <path
            d="M21 34 Q24.5 29 28 34"
            fill="none"
            stroke="var(--color-on-primary)"
            strokeWidth="2.2"
            strokeLinecap="round"
          />
          <path
            d="M36 34 Q39.5 29 43 34"
            fill="none"
            stroke="var(--color-on-primary)"
            strokeWidth="2.2"
            strokeLinecap="round"
          />
          {mood === "success" && (
            <>
              <circle cx="51" cy="12" r="6" fill="var(--color-success)" />
              <path
                d="M48.3 12.2 L50.3 14.2 L53.8 10.2"
                fill="none"
                stroke="#ffffff"
                strokeWidth="1.9"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </>
          )}
        </>
      ) : mood === "working" ? (
        <>
          {/* Küçük odak gözlüğü */}
          <circle
            cx="24.5"
            cy="33"
            r="5"
            fill="none"
            stroke="var(--color-on-primary)"
            strokeWidth="1.8"
          />
          <circle
            cx="39.5"
            cy="33"
            r="5"
            fill="none"
            stroke="var(--color-on-primary)"
            strokeWidth="1.8"
          />
          <line
            x1="29.5"
            y1="33"
            x2="34.5"
            y2="33"
            stroke="var(--color-on-primary)"
            strokeWidth="1.8"
          />
          <circle cx="24.5" cy="33" r="1.8" fill="var(--color-on-primary)" />
          <circle cx="39.5" cy="33" r="1.8" fill="var(--color-on-primary)" />
        </>
      ) : (
        <>
          <circle cx="24.5" cy="33" r="2.4" fill="var(--color-on-primary)" />
          <circle cx="39.5" cy="33" r="2.4" fill="var(--color-on-primary)" />
          <circle cx="25.3" cy="32.2" r="0.8" fill="#ffffff" />
          <circle cx="40.3" cy="32.2" r="0.8" fill="#ffffff" />
        </>
      )}

      {/* Ağız */}
      {mood === "notification" ? (
        <>
          <circle
            cx="32"
            cy="41"
            r="2.6"
            fill="none"
            stroke="var(--color-on-primary)"
            strokeWidth="2"
          />
          <circle cx="51" cy="12" r="6" fill="var(--color-accent)" />
          <text
            x="51"
            y="15.5"
            textAnchor="middle"
            fontSize="10"
            fontWeight="700"
            fill="#ffffff"
          >
            !
          </text>
        </>
      ) : (
        <path
          d={
            mood === "success"
              ? "M27.5 39.5 Q32 44.5 36.5 39.5"
              : "M29 40 Q32 43 35 40"
          }
          fill="none"
          stroke="var(--color-on-primary)"
          strokeWidth="2"
          strokeLinecap="round"
        />
      )}
    </svg>
  );
}
