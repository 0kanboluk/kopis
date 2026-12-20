import React, { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { listen } from "@tauri-apps/api/event";
import {
  Activity,
  Archive,
  Bot,
  Calendar,
  Music,
  Settings,
  StickyNote,
  Wrench,
  X,
  type LucideIcon,
} from "lucide-react";
import { tauriApi } from "@/services/tauri";
import type { EdgePosition, ModuleId, WidgetId } from "@/types";

interface DrawerShellProps {
  activeModule: ModuleId;
  edgePosition: EdgePosition;
  mascotVisible: boolean;
  onSelectModule: (id: ModuleId) => void;
  onTearOffTab: (
    id: WidgetId,
    dropScreenPos?: { x: number; y: number }
  ) => Promise<void>;
  children: React.ReactNode;
}

const ALL_TABS: { id: ModuleId; icon: LucideIcon }[] = [
  { id: "media", icon: Music },
  { id: "mascot", icon: Bot },
  { id: "calendar", icon: Calendar },
  { id: "notes", icon: StickyNote },
  { id: "clipboard", icon: Archive },
  { id: "tools", icon: Wrench },
  { id: "system", icon: Activity },
  { id: "settings", icon: Settings },
];

const EVENT_DRAWER_STATE = "kopis://drawer-state";
const EVENT_NAVIGATE_MODULE = "kopis://navigate-module";
const HOVER_SWITCH_DEBOUNCE_MS = 70;
const TEAR_OFF_THRESHOLD_PX = 32;

function normalizeModuleId(raw: string): ModuleId {
  if (raw === "home") return "media";
  const valid: ModuleId[] = [
    "media",
    "mascot",
    "calendar",
    "notes",
    "clipboard",
    "tools",
    "system",
    "settings",
  ];
  return valid.includes(raw as ModuleId) ? (raw as ModuleId) : "media";
}

/**
 * Yüzen Ada (Floating Island) Ana Çekmece Kabuğu:
 * - Bubbly / Spring Overshoot (`--ease-bubbly` / `--ease-bubbly-exit`) açılma ve kapanma.
 * - Üst çubukta renksiz, noktasız, kutusuz çizgisel ikonlar: aktif veya hover olan ikon
 *   `%30` büyür (`scale-[1.3]`, `opacity-100`), pasif ikonlar `opacity-65` kalır.
 * - Herhangi bir sekme ikonu >= 32px dışarı sürüklendiğinde bağımsız yüzen pencereye ayrılır.
 */
export const DrawerShell: React.FC<DrawerShellProps> = ({
  activeModule,
  edgePosition,
  mascotVisible,
  onSelectModule,
  onTearOffTab,
  children,
}) => {
  const { t } = useTranslation();
  const [visible, setVisible] = useState(true);
  const [hoveredTab, setHoveredTab] = useState<ModuleId | null>(null);
  const [draggingTab, setDraggingTab] = useState<ModuleId | null>(null);

  const hoverTimerRef = useRef<number | null>(null);
  const detachBusyRef = useRef(false);
  const dragRef = useRef<{
    tabId: ModuleId;
    pointerId: number;
    captured: boolean;
    startX: number;
    startY: number;
    crossed: boolean;
  } | null>(null);

  const visibleTabs = useMemo(
    () =>
      ALL_TABS.filter((tab) => (tab.id === "mascot" ? mascotVisible : true)),
    [mascotVisible]
  );

  useEffect(() => {
    return () => {
      if (hoverTimerRef.current !== null) {
        window.clearTimeout(hoverTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    const unlistenState = listen<boolean>(EVENT_DRAWER_STATE, (event) => {
      setVisible(event.payload);
    });
    const unlistenNav = listen<string>(EVENT_NAVIGATE_MODULE, (event) => {
      onSelectModule(normalizeModuleId(event.payload));
    });

    return () => {
      void unlistenState.then((u) => u());
      void unlistenNav.then((u) => u());
    };
  }, [onSelectModule]);

  const clearHoverTimer = () => {
    if (hoverTimerRef.current !== null) {
      window.clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = null;
    }
  };

  const handleIconHoverEnter = (id: ModuleId) => {
    setHoveredTab(id);
    if (dragRef.current) return;
    clearHoverTimer();
    if (id === activeModule) return;
    hoverTimerRef.current = window.setTimeout(() => {
      hoverTimerRef.current = null;
      if (!dragRef.current) {
        onSelectModule(id);
      }
    }, HOVER_SWITCH_DEBOUNCE_MS);
  };

  const handleIconHoverLeave = (id: ModuleId) => {
    setHoveredTab((curr) => (curr === id ? null : curr));
    clearHoverTimer();
  };

  const handlePointerDown = (
    id: ModuleId,
    e: React.PointerEvent<HTMLButtonElement>
  ) => {
    if (e.button !== 0 || detachBusyRef.current) return;
    clearHoverTimer();
    dragRef.current = {
      tabId: id,
      pointerId: e.pointerId,
      captured: false,
      startX: e.clientX,
      startY: e.clientY,
      crossed: false,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const st = dragRef.current;
    if (!st || st.pointerId !== e.pointerId) return;

    const dist = Math.hypot(e.clientX - st.startX, e.clientY - st.startY);
    if (dist >= 6 && !st.captured) {
      st.captured = true;
      e.currentTarget.setPointerCapture(e.pointerId);
      void tauriApi.cancelScheduledHide();
    }
    if (st.captured) {
      void tauriApi.cancelScheduledHide();
    }

    if (dist >= TEAR_OFF_THRESHOLD_PX && !st.crossed) {
      st.crossed = true;
      setDraggingTab(st.tabId);
    } else if (dist < TEAR_OFF_THRESHOLD_PX && st.crossed) {
      st.crossed = false;
      setDraggingTab(null);
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    const st = dragRef.current;
    dragRef.current = null;
    setDraggingTab(null);

    if (st?.captured && e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }

    if (!st) return;

    if (st.crossed && !detachBusyRef.current) {
      detachBusyRef.current = true;
      const dropPos = {
        x: Math.max(20, e.screenX - 180),
        y: Math.max(20, e.screenY - 24),
      };
      void onTearOffTab(st.tabId, dropPos).finally(() => {
        detachBusyRef.current = false;
      });
    } else {
      onSelectModule(st.tabId);
    }
  };

  // Kenara göre dış gölge boşluğu, yaylanma ekseni ve 0 / 28px köşe yuvarlaklığı
  const outerPadClass =
    edgePosition === "top"
      ? "pt-0 px-4 pb-5"
      : edgePosition === "right"
      ? "pr-0 pl-5 py-4"
      : "pl-0 pr-5 py-4";

  const cornerRadiusClass =
    edgePosition === "top"
      ? "rounded-t-none rounded-b-[28px] origin-top"
      : edgePosition === "right"
      ? "rounded-r-none rounded-l-[28px] origin-right"
      : "rounded-l-none rounded-r-[28px] origin-left";

  const hiddenTransform =
    edgePosition === "right"
      ? "translate-x-6 scale-95 opacity-0"
      : edgePosition === "left"
      ? "-translate-x-6 scale-95 opacity-0"
      : "-translate-y-6 scale-95 opacity-0";

  return (
    <div
      className={`h-full w-full ${outerPadClass}`}
      onMouseEnter={() => {
        void tauriApi.cancelScheduledHide();
      }}
      onMouseLeave={() => {
        setHoveredTab(null);
        clearHoverTimer();
        if (!dragRef.current) {
          void tauriApi.scheduleHideDrawer(260);
        }
      }}
    >
      <div
        className={`glass-panel ${cornerRadiusClass} h-full w-full flex flex-col overflow-hidden ${
          visible
            ? "drawer-motion-enter translate-x-0 translate-y-0 scale-100 opacity-100"
            : `drawer-motion-exit ${hiddenTransform}`
        }`}
      >
        {/* Üst İkon Çubuğu: Noktasız, Renksiz, %30 Büyüyen İkonlar (`overflow-visible`, `gap-6`) */}
        <header className="relative px-5 py-3.5 flex items-center justify-center shrink-0 overflow-visible z-10">
          <nav className="flex items-center justify-center gap-6 overflow-visible">
            {visibleTabs.map(({ id, icon: Icon }) => {
              const isActive = activeModule === id;
              const isHovered = hoveredTab === id;
              const isTearing = draggingTab === id;
              const isExpanded = isActive || isHovered || isTearing;

              return (
                <button
                  key={id}
                  type="button"
                  onMouseEnter={() => handleIconHoverEnter(id)}
                  onMouseLeave={() => handleIconHoverLeave(id)}
                  onPointerDown={(e) => handlePointerDown(id, e)}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUp}
                  onPointerCancel={() => {
                    dragRef.current = null;
                    setDraggingTab(null);
                  }}
                  title={`${t(`nav.${id}`)} — ${t("nav.dragToFloatHint")}`}
                  className={`tab-icon-btn relative flex items-center justify-center p-1.5 text-text-main touch-none select-none overflow-visible ${
                    isTearing
                      ? "scale-[1.35] opacity-100"
                      : isExpanded
                      ? "scale-[1.3] opacity-100 active:scale-110"
                      : "scale-100 opacity-65 active:scale-90"
                  }`}
                >
                  <Icon size={18} strokeWidth={isExpanded ? 2.05 : 1.75} />
                </button>
              );
            })}
          </nav>

          <button
            type="button"
            onClick={() => void tauriApi.hideDrawer()}
            className="absolute right-3.5 top-1/2 -translate-y-1/2 p-1.5 rounded-full text-text-main opacity-60 hover:opacity-100 hover:bg-[var(--color-hover-surface)] active:scale-90 transition-transform duration-150 ease-[cubic-bezier(0.34,1.56,0.64,1)]"
            aria-label="Kapat"
          >
            <X size={14} strokeWidth={1.8} />
          </button>
        </header>

        {draggingTab && (
          <div className="mx-5 mb-1 py-1 px-3 rounded-full text-[11px] font-medium bg-[var(--color-hover-surface)] text-text-main text-center bubbly-pop-enter">
            {t(`nav.${draggingTab}`)} • {t("nav.releasingToFloat")}
          </div>
        )}

        {/* Aktif Sekme İçerik Sahnesi (bubbly yaylanarak belirir) */}
        <main
          key={activeModule}
          className="tab-stage flex-1 overflow-y-auto px-5 pb-5 pt-1"
        >
          {children}
        </main>
      </div>
    </div>
  );
};
