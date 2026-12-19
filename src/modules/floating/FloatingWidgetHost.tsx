import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  Activity,
  CornerDownLeft,
  GripHorizontal,
  Music2,
  Pin,
  PinOff,
  Sparkles,
  X,
  type LucideIcon,
} from "lucide-react";
import {
  getFloatingWindowState,
  setFloatingWindowAlwaysOnTop,
  setFloatingWindowOpen,
} from "@/services/db";
import { tauriApi } from "@/services/tauri";
import type { WidgetId } from "@/types";
import { HomeModule } from "@/modules/home/HomeModule";

interface FloatingWidgetHostProps {
  widgetId: WidgetId;
  hasNotificationMood: boolean;
}

const WIDGET_ICONS: Record<WidgetId, LucideIcon> = {
  mascot: Sparkles,
  media: Music2,
  system: Activity,
};

/**
 * Bireysel widget kartlarından (`widget-media`, `widget-system`, `widget-mascot`)
 * oluşturulan kompakt, şeffaf (`transparent: true`, `decorations: false`, `alwaysOnTop: true`)
 * mini yüzen pencere kabuğu.
 */
export const FloatingWidgetHost: React.FC<FloatingWidgetHostProps> = ({
  widgetId,
  hasNotificationMood,
}) => {
  const { t } = useTranslation();
  const [alwaysOnTop, setAlwaysOnTop] = useState(true);

  useEffect(() => {
    void getFloatingWindowState(widgetId)
      .then((rec) => {
        if (rec) {
          setAlwaysOnTop(rec.alwaysOnTop);
        }
      })
      .catch(() => {});
  }, [widgetId]);

  const handleToggleAlwaysOnTop = async () => {
    const next = !alwaysOnTop;
    try {
      await getCurrentWindow().setAlwaysOnTop(next);
      setAlwaysOnTop(next);
      await setFloatingWindowAlwaysOnTop(widgetId, next);
    } catch (err) {
      console.warn("AlwaysOnTop güncellenemedi:", err);
    }
  };

  const handleDockToDrawer = async () => {
    try {
      await setFloatingWindowOpen(widgetId, false);
      await tauriApi.dockFloatingWindow(widgetId);
    } catch (err) {
      console.warn("Adaya geri döndürme hatası:", err);
    }
  };

  const handleCloseWidget = async () => {
    try {
      await setFloatingWindowOpen(widgetId, false);
      await getCurrentWindow().close();
    } catch (err) {
      console.warn("Mini widget kapatılamadı:", err);
    }
  };

  const Icon = WIDGET_ICONS[widgetId] ?? Activity;

  return (
    <div className="h-full w-full p-1.5">
      <div className="glass-panel h-full w-full flex flex-col overflow-hidden">
        {/* İnce Cam Sürükleme Çubuğu (data-tauri-drag-region) */}
        <header
          data-tauri-drag-region
          onMouseDown={(e) => {
            if ((e.target as HTMLElement).closest("button")) return;
            if (e.button === 0) {
              void getCurrentWindow().startDragging();
            }
          }}
          className="px-2.5 py-1.5 border-b border-glass-border flex items-center justify-between gap-2 cursor-move select-none"
        >
          <div className="flex items-center gap-1.5 min-w-0 pointer-events-none">
            <Icon size={12} className="text-accent shrink-0" />
            <span className="font-display text-[11px] font-semibold truncate">
              {t(`widgets.${widgetId}`)}
            </span>
            <GripHorizontal
              size={11}
              className="text-text-muted/55 shrink-0 ml-0.5"
            />
          </div>

          <div className="flex items-center gap-0.5 shrink-0">
            <button
              type="button"
              onClick={() => void handleToggleAlwaysOnTop()}
              title={t("floating.alwaysOnTop")}
              className={`p-1 rounded-lg transition-colors ${
                alwaysOnTop
                  ? "bg-primary text-on-primary"
                  : "text-text-muted hover:text-text-main hover:bg-[var(--color-hover-surface)]"
              }`}
            >
              {alwaysOnTop ? <Pin size={11} /> : <PinOff size={11} />}
            </button>

            <button
              type="button"
              onClick={() => void handleDockToDrawer()}
              title={t("floating.dockToDrawer")}
              className="p-1 rounded-lg text-text-muted hover:text-text-main hover:bg-[var(--color-hover-surface)] transition-colors"
            >
              <CornerDownLeft size={11} />
            </button>

            <button
              type="button"
              onClick={() => void handleCloseWidget()}
              title={t("floating.close")}
              className="p-1 rounded-lg text-text-muted hover:text-error hover:bg-error/10 transition-colors"
            >
              <X size={12} />
            </button>
          </div>
        </header>

        <div className="flex-1 overflow-y-auto p-2.5 flex flex-col justify-center">
          <HomeModule
            standaloneWidget={widgetId}
            hasActiveNotification={hasNotificationMood}
            isFloatingWidget
          />
        </div>
      </div>
    </div>
  );
};
