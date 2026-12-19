import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { listen } from "@tauri-apps/api/event";
import {
  Home,
  ClipboardList,
  StickyNote,
  Wrench,
  Settings,
  X,
  type LucideIcon,
} from "lucide-react";
import { tauriApi } from "@/services/tauri";
import type { EdgePosition, ModuleId } from "@/types";

interface DrawerShellProps {
  activeModule: ModuleId;
  edgePosition: EdgePosition;
  onSelectModule: (id: ModuleId) => void;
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

/**
 * Ana çekmece (yüzen ada) kabuğu (v0.1.1-fix):
 * - Yüzen ada olduğu yerde sabit kalır; tam sekme/ada koparma davranışı kaldırılmıştır
 *   (yalnızca bireysel widget kartları kendi üzerinden koparılabilir).
 * - Fare içine girdiğinde bekleyen gizlemeyi iptal eder, ayrıldığında kısa gecikmeyle gizler.
 */
export const DrawerShell: React.FC<DrawerShellProps> = ({
  activeModule,
  edgePosition,
  onSelectModule,
  children,
}) => {
  const { t } = useTranslation();
  const [visible, setVisible] = useState(true);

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
        void tauriApi.scheduleHideDrawer(260);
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
          <div className="flex items-center gap-2">
            <span className="text-xs text-text-muted">
              {t(`nav.${activeModule}`)}
            </span>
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

        <main className="flex-1 overflow-y-auto p-3">{children}</main>

        <nav className="px-2 py-2 border-t border-glass-border flex items-center justify-around">
          {NAV_ITEMS.map(({ id, icon: Icon }) => {
            const isActive = activeModule === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => onSelectModule(id)}
                title={t(`nav.${id}`)}
                className={`p-2 rounded-widget transition-colors ${
                  isActive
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
