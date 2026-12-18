import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  ClipboardList,
  CornerDownLeft,
  GripHorizontal,
  Home,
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
import type { AppSettings, CalendarEvent, ModuleId } from "@/types";
import { ReminderBanner } from "@/components/common/ReminderBanner";
import { HomeModule } from "@/modules/home/HomeModule";
import { ClipboardModule } from "@/modules/clipboard/ClipboardModule";
import { NotesCalendarModule } from "@/modules/notes/NotesCalendarModule";
import { ToolsModule } from "@/modules/tools/ToolsModule";
import { SettingsModule } from "@/modules/settings/SettingsModule";

interface FloatingWidgetHostProps {
  moduleId: ModuleId;
  settings: AppSettings;
  onUpdateSetting: <K extends keyof AppSettings>(
    key: K,
    value: AppSettings[K]
  ) => Promise<void>;
  onUpdateShortcut: (
    key: ShortcutSettingKey,
    accelerator: string
  ) => Promise<{ ok: boolean; applied?: string; error?: string }>;
  activeReminders: CalendarEvent[];
  hasNotificationMood: boolean;
  onCompleteReminder: (reminder: CalendarEvent) => void;
  onDismissReminder: (id: string) => void;
}

const MODULE_ICONS: Record<ModuleId, LucideIcon> = {
  home: Home,
  clipboard: ClipboardList,
  notes: StickyNote,
  tools: Wrench,
  settings: Settings,
};

/**
 * Tear-off / bağımsız yüzen pencere (`transparent: true`, `decorations: false`, `alwaysOnTop`) kabuğu.
 * İnce cam tutma çubuğu (drag region), Her Zaman Üstte (toggle) ve Çekmeceye Geri Al / Kapat kontrollerini içerir.
 */
export const FloatingWidgetHost: React.FC<FloatingWidgetHostProps> = ({
  moduleId,
  settings,
  onUpdateSetting,
  onUpdateShortcut,
  activeReminders,
  hasNotificationMood,
  onCompleteReminder,
  onDismissReminder,
}) => {
  const { t } = useTranslation();
  const [alwaysOnTop, setAlwaysOnTop] = useState(true);

  useEffect(() => {
    void getFloatingWindowState(moduleId)
      .then((rec) => {
        if (rec) {
          setAlwaysOnTop(rec.alwaysOnTop);
        }
      })
      .catch(() => {});
  }, [moduleId]);

  const handleToggleAlwaysOnTop = async () => {
    const next = !alwaysOnTop;
    try {
      await getCurrentWindow().setAlwaysOnTop(next);
      setAlwaysOnTop(next);
      await setFloatingWindowAlwaysOnTop(moduleId, next);
    } catch (err) {
      console.warn("AlwaysOnTop güncellenemedi:", err);
    }
  };

  const handleDockToDrawer = async () => {
    try {
      await setFloatingWindowOpen(moduleId, false);
      await tauriApi.dockFloatingWindow(moduleId);
    } catch (err) {
      console.warn("Çekmeceye geri alma hatası:", err);
    }
  };

  const handleCloseWidget = async () => {
    try {
      await setFloatingWindowOpen(moduleId, false);
      await getCurrentWindow().close();
    } catch (err) {
      console.warn("Yüzen pencere kapatılamadı:", err);
    }
  };

  const Icon = MODULE_ICONS[moduleId] ?? Home;

  const renderModule = () => {
    switch (moduleId) {
      case "clipboard":
        return <ClipboardModule retentionMode={settings.clipboardRetention} />;
      case "notes":
        return <NotesCalendarModule />;
      case "tools":
        return <ToolsModule />;
      case "settings":
        return (
          <SettingsModule
            settings={settings}
            onUpdateSetting={onUpdateSetting}
            onUpdateShortcut={onUpdateShortcut}
          />
        );
      default:
        return (
          <HomeModule
            mascotVisible={settings.mascotVisible}
            hasActiveNotification={hasNotificationMood}
            isFloatingWidget
          />
        );
    }
  };

  return (
    <div className="h-full w-full p-2">
      <div className="glass-panel h-full w-full flex flex-col overflow-hidden">
        {/* İnce Cam Tutma Çubuğu (Drag Region) */}
        <header
          data-tauri-drag-region
          onMouseDown={(e) => {
            // Buton dışındaki başlıktan tutulduğunda pürüzsüz sürükleme başlat
            if ((e.target as HTMLElement).closest("button")) return;
            if (e.button === 0) {
              void getCurrentWindow().startDragging();
            }
          }}
          className="px-3 py-2 border-b border-glass-border flex items-center justify-between gap-2 cursor-move select-none"
        >
          <div className="flex items-center gap-1.5 min-w-0 pointer-events-none">
            <Icon size={13} className="text-accent shrink-0" />
            <span className="font-display text-xs font-semibold truncate">
              {t(`nav.${moduleId}`)}
            </span>
            <GripHorizontal
              size={12}
              className="text-text-muted/60 shrink-0 ml-0.5"
            />
          </div>

          <div className="flex items-center gap-1 shrink-0">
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
              {alwaysOnTop ? <Pin size={12} /> : <PinOff size={12} />}
            </button>

            <button
              type="button"
              onClick={() => void handleDockToDrawer()}
              title={t("floating.dockToDrawer")}
              className="p-1 rounded-lg text-text-muted hover:text-text-main hover:bg-[var(--color-hover-surface)] transition-colors"
            >
              <CornerDownLeft size={12} />
            </button>

            <button
              type="button"
              onClick={() => void handleCloseWidget()}
              title={t("floating.close")}
              className="p-1 rounded-lg text-text-muted hover:text-error hover:bg-error/10 transition-colors"
            >
              <X size={13} />
            </button>
          </div>
        </header>

        <div className="flex-1 overflow-y-auto p-3">
          <ReminderBanner
            reminders={activeReminders}
            onComplete={onCompleteReminder}
            onDismiss={onDismissReminder}
          />
          {renderModule()}
        </div>
      </div>
    </div>
  );
};
