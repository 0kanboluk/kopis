import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  Activity,
  Archive,
  Bot,
  Calendar,
  Music,
  Pin,
  PinOff,
  Settings,
  StickyNote,
  Wrench,
  X,
  type LucideIcon,
} from "lucide-react";
import {
  getFloatingWindowState,
  setFloatingWindowAlwaysOnTop,
  setFloatingWindowOpen,
} from "@/services/db";
import { tauriApi } from "@/services/tauri";
import type { ShortcutSettingKey } from "@/hooks/useSettings";
import type { AppSettings, WidgetId } from "@/types";
import { MediaModule } from "@/modules/media/MediaModule";
import { MascotModule } from "@/modules/mascot/MascotModule";
import { CalendarModule } from "@/modules/calendar/CalendarModule";
import { NotesModule } from "@/modules/notes/NotesModule";
import { ClipboardModule } from "@/modules/clipboard/ClipboardModule";
import { ToolsModule } from "@/modules/tools/ToolsModule";
import { SystemModule } from "@/modules/system/SystemModule";
import { SettingsModule } from "@/modules/settings/SettingsModule";

interface FloatingWidgetHostProps {
  widgetId: WidgetId;
  settings: AppSettings;
  hasNotificationMood: boolean;
  onUpdateSetting: <K extends keyof AppSettings>(
    key: K,
    value: AppSettings[K]
  ) => Promise<void>;
  onUpdateShortcut: (
    key: ShortcutSettingKey,
    accelerator: string
  ) => Promise<{ ok: boolean; applied?: string; error?: string }>;
}

const WIDGET_ICONS: Record<WidgetId, LucideIcon> = {
  media: Music,
  mascot: Bot,
  calendar: Calendar,
  notes: StickyNote,
  clipboard: Archive,
  tools: Wrench,
  system: Activity,
  settings: Settings,
};

/**
 * Üst sekme ikonundan sürüklenip ayrılan bağımsız yüzen pencere kabuğu (`widget-*`).
 * Açılışta ve kapanışta bubbly/spring (`scale` + `opacity`) geçişine sahiptir.
 */
export const FloatingWidgetHost: React.FC<FloatingWidgetHostProps> = ({
  widgetId,
  settings,
  hasNotificationMood,
  onUpdateSetting,
  onUpdateShortcut,
}) => {
  const { t } = useTranslation();
  const [alwaysOnTop, setAlwaysOnTop] = useState(true);
  const [isClosing, setIsClosing] = useState(false);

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

  const handleCloseWidget = async () => {
    if (isClosing) return;
    setIsClosing(true);
    try {
      await setFloatingWindowOpen(widgetId, false);
      await new Promise((resolve) => window.setTimeout(resolve, 185));
      await tauriApi.closeFloatingWindow(widgetId);
    } catch (err) {
      setIsClosing(false);
      console.warn("Yüzen pencere kapatılamadı:", err);
    }
  };

  const Icon = WIDGET_ICONS[widgetId] ?? Music;

  const renderWidgetBody = () => {
    switch (widgetId) {
      case "media":
        return <MediaModule isFloatingWidget />;
      case "mascot":
        return <MascotModule hasActiveNotification={hasNotificationMood} />;
      case "calendar":
        return <CalendarModule />;
      case "notes":
        return <NotesModule />;
      case "clipboard":
        return <ClipboardModule retentionMode={settings.clipboardRetention} />;
      case "tools":
        return <ToolsModule />;
      case "system":
        return <SystemModule isFloatingWidget />;
      case "settings":
        return (
          <SettingsModule
            settings={settings}
            onUpdateSetting={onUpdateSetting}
            onUpdateShortcut={onUpdateShortcut}
          />
        );
    }
  };

  return (
    <div className="h-full w-full p-2.5">
      <div
        className={`glass-panel rounded-[26px] h-full w-full flex flex-col overflow-hidden ${
          isClosing ? "bubbly-pop-exit" : "bubbly-pop-enter"
        }`}
      >
        {/* İnce Sürükleme Çubuğu (data-tauri-drag-region): Her Zaman Üstte + Kapat */}
        <header
          data-tauri-drag-region
          onMouseDown={(e) => {
            if ((e.target as HTMLElement).closest("button")) return;
            if (e.button === 0) {
              void getCurrentWindow().startDragging();
            }
          }}
          className="px-4 py-2 flex items-center justify-between gap-2 cursor-move select-none shrink-0"
        >
          <div className="flex items-center gap-2 min-w-0 pointer-events-none">
            <Icon size={13} strokeWidth={1.9} className="text-accent shrink-0" />
            <span className="font-display text-xs font-medium text-text-muted truncate">
              {t(`widgets.${widgetId}`)}
            </span>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => void handleToggleAlwaysOnTop()}
              title={t("floating.alwaysOnTop")}
              className={`p-1.5 rounded-full active:scale-90 transition-transform duration-150 ease-[cubic-bezier(0.34,1.56,0.64,1)] ${
                alwaysOnTop
                  ? "text-text-main opacity-100 bg-[var(--color-hover-surface)]"
                  : "text-text-muted/65 hover:text-text-main hover:bg-[var(--color-hover-surface)]"
              }`}
            >
              {alwaysOnTop ? <Pin size={12} /> : <PinOff size={12} />}
            </button>

            <button
              type="button"
              onClick={() => void handleCloseWidget()}
              title={t("floating.close")}
              className="p-1.5 rounded-full text-text-muted/65 hover:text-error hover:bg-error/10 active:scale-90 transition-transform duration-150 ease-[cubic-bezier(0.34,1.56,0.64,1)]"
            >
              <X size={13} />
            </button>
          </div>
        </header>

        <div className="flex-1 overflow-y-auto px-4 pb-4 pt-0.5">
          {renderWidgetBody()}
        </div>
      </div>
    </div>
  );
};
