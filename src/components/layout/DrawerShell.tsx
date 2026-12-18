import React, { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { listen } from "@tauri-apps/api/event";
import {
  Home,
  ClipboardList,
  StickyNote,
  Wrench,
  Settings,
  ExternalLink,
  X,
  type LucideIcon,
} from "lucide-react";
import { tauriApi } from "@/services/tauri";
import type { EdgePosition, ModuleId } from "@/types";

interface DrawerShellProps {
  activeModule: ModuleId;
  edgePosition: EdgePosition;
  onSelectModule: (id: ModuleId) => void;
  onTearOffModule: (
    id: ModuleId,
    dropScreenPos?: { x: number; y: number }
  ) => Promise<void>;
  children: React.ReactNode;
}

const NAV_ITEMS: { id: ModuleId; icon: LucideIcon }[] = [
  { id: "home", icon: Home },
  { id: "clipboard", icon: ClipboardList },
  { id: "notes", icon: StickyNote },
  { id: "tools", icon: Wrench },
  { id: "settings", icon: Settings },
];

const EVENT_DRAWER_STATE = "kopis://drawer-state";
const EVENT_NAVIGATE_MODULE = "kopis://navigate-module";
const TEAR_OFF_DISTANCE_PX = 36;

/**
 * Ana çekmece (drawer) kabuğu:
 * - Fare içine girdiğinde bekleyen gizlemeyi iptal eder; ayrıldığında kısa gecikmeyle gizler.
 * - Üst çubuktaki "Yüzen Pencereye Ayır" ikonuyla veya alt sekmelerden herhangi birini
 *   fareyle tutup dışarı sürükleyip bırakarak (`tear-off`) bağımsız `widget-<modul>` penceresi açar.
 */
export const DrawerShell: React.FC<DrawerShellProps> = ({
  activeModule,
  edgePosition,
  onSelectModule,
  onTearOffModule,
  children,
}) => {
  const { t } = useTranslation();
  const [visible, setVisible] = useState(true);
  const [tearingModule, setTearingModule] = useState<ModuleId | null>(null);

  const dragStateRef = useRef<{
    moduleId: ModuleId;
    startX: number;
    startY: number;
    crossedThreshold: boolean;
  } | null>(null);

  useEffect(() => {
    const unlistenState = listen<boolean>(EVENT_DRAWER_STATE, (event) => {
      setVisible(event.payload);
    });
    const unlistenNav = listen<ModuleId>(EVENT_NAVIGATE_MODULE, (event) => {
      onSelectModule(event.payload);
    });

    return () => {
      void unlistenState.then((u) => u());
      void unlistenNav.then((u) => u());
    };
  }, [onSelectModule]);

  const handleTabPointerDown = (
    moduleId: ModuleId,
    e: React.PointerEvent<HTMLButtonElement>
  ) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStateRef.current = {
      moduleId,
      startX: e.clientX,
      startY: e.clientY,
      crossedThreshold: false,
    };
  };

  const handleTabPointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const st = dragStateRef.current;
    if (!st) return;
    const dist = Math.hypot(e.clientX - st.startX, e.clientY - st.startY);
    if (dist >= TEAR_OFF_DISTANCE_PX && !st.crossedThreshold) {
      st.crossedThreshold = true;
      setTearingModule(st.moduleId);
    } else if (dist < TEAR_OFF_DISTANCE_PX && st.crossedThreshold) {
      st.crossedThreshold = false;
      setTearingModule(null);
    }
  };

  const handleTabPointerUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    const st = dragStateRef.current;
    dragStateRef.current = null;
    setTearingModule(null);

    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }

    if (!st) return;

    if (st.crossedThreshold) {
      const dropPos = {
        x: Math.max(20, e.screenX - 180),
        y: Math.max(20, e.screenY - 24),
      };
      void onTearOffModule(st.moduleId, dropPos);
    } else {
      onSelectModule(st.moduleId);
    }
  };

  const hiddenTransform =
    edgePosition === "right"
      ? "translate-x-4 opacity-0"
      : edgePosition === "left"
      ? "-translate-x-4 opacity-0"
      : "-translate-y-4 opacity-0";

  return (
    <div
      className="h-full w-full p-2"
      onMouseEnter={() => {
        void tauriApi.cancelScheduledHide();
      }}
      onMouseLeave={() => {
        if (!dragStateRef.current) {
          void tauriApi.scheduleHideDrawer(260);
        }
      }}
    >
      <div
        className={`glass-panel h-full w-full flex flex-col overflow-hidden transition-all duration-200 ease-out ${
          visible ? "translate-x-0 translate-y-0 opacity-100" : hiddenTransform
        }`}
      >
        <header className="px-4 py-3 flex items-center justify-between border-b border-glass-border">
          <div className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 rounded-pill bg-accent" />
            <h1 className="font-display text-base font-semibold tracking-tight">
              {t("app.name")}
            </h1>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="text-xs text-text-muted mr-0.5">
              {t(`nav.${activeModule}`)}
            </span>

            <button
              type="button"
              onClick={() => void onTearOffModule(activeModule)}
              title={t("nav.detachBtn")}
              className="p-1.5 rounded-pill text-text-muted hover:text-text-main hover:bg-[var(--color-hover-surface)] transition-colors"
              aria-label={t("nav.detachBtn")}
            >
              <ExternalLink size={13} />
            </button>

            <button
              type="button"
              onClick={() => void tauriApi.hideDrawer()}
              className="p-1.5 rounded-pill text-text-muted hover:text-text-main hover:bg-[var(--color-hover-surface)] transition-colors"
              aria-label="Kapat"
            >
              <X size={14} />
            </button>
          </div>
        </header>

        {tearingModule && (
          <div className="mx-3 mt-2 px-3 py-1.5 rounded-pill text-[11px] font-medium bg-primary text-on-primary text-center shadow-sm animate-pulse">
            {t(`nav.${tearingModule}`)} • {t("nav.releasingToFloat")}
          </div>
        )}

        <main className="flex-1 overflow-y-auto p-3">{children}</main>

        <nav className="px-2 py-2 border-t border-glass-border flex items-center justify-around">
          {NAV_ITEMS.map(({ id, icon: Icon }) => {
            const isActive = activeModule === id;
            const isTearing = tearingModule === id;
            return (
              <button
                key={id}
                type="button"
                onPointerDown={(e) => handleTabPointerDown(id, e)}
                onPointerMove={handleTabPointerMove}
                onPointerUp={handleTabPointerUp}
                onPointerCancel={() => {
                  dragStateRef.current = null;
                  setTearingModule(null);
                }}
                title={`${t(`nav.${id}`)} — ${t("nav.tearOffHint")}`}
                className={`p-2 rounded-widget transition-all touch-none ${
                  isTearing
                    ? "scale-110 bg-accent text-white shadow"
                    : isActive
                    ? "bg-primary text-on-primary"
                    : "text-text-muted hover:bg-[var(--color-hover-surface)]"
                }`}
              >
                <Icon size={18} />
              </button>
            );
          })}
        </nav>
      </div>
    </div>
  );
};
