import { useEffect, useMemo, useState } from "react";
import type { ModuleId, WidgetId } from "@/types";
import { useSettings } from "@/hooks/useSettings";
import { useClipboardSync } from "@/hooks/useClipboardSync";
import { useReminderWatcher } from "@/hooks/useReminderWatcher";
import { useFloatingWindows } from "@/hooks/useFloatingWindows";
import { EdgeTrigger } from "@/components/layout/EdgeTrigger";
import { DrawerShell } from "@/components/layout/DrawerShell";
import { ReminderBanner } from "@/components/common/ReminderBanner";
import { MediaModule } from "@/modules/media/MediaModule";
import { MascotModule } from "@/modules/mascot/MascotModule";
import { CalendarModule } from "@/modules/calendar/CalendarModule";
import { NotesModule } from "@/modules/notes/NotesModule";
import { ClipboardModule } from "@/modules/clipboard/ClipboardModule";
import { ToolsModule } from "@/modules/tools/ToolsModule";
import { SystemModule } from "@/modules/system/SystemModule";
import { SettingsModule } from "@/modules/settings/SettingsModule";
import { FloatingWidgetHost } from "@/modules/floating/FloatingWidgetHost";

const VALID_WIDGET_IDS: WidgetId[] = [
  "media",
  "mascot",
  "calendar",
  "notes",
  "clipboard",
  "tools",
  "system",
  "settings",
];

function isValidWidgetId(val: string | null): val is WidgetId {
  return !!val && VALID_WIDGET_IDS.includes(val as WidgetId);
}

function App() {
  const [activeModule, setActiveModule] = useState<ModuleId>("media");

  const { windowMode, widgetId } = useMemo(() => {
    const params = new URLSearchParams(window.location.search);
    const rawWidget = params.get("widget") ?? params.get("module");
    return {
      windowMode: params.get("window") ?? "drawer",
      widgetId: isValidWidgetId(rawWidget) ? rawWidget : ("media" as WidgetId),
    };
  }, []);

  const isPrimaryWindow = windowMode === "drawer";
  const isNotificationWindow = windowMode === "notification";

  const { settings, updateSetting, updateShortcut } =
    useSettings(isPrimaryWindow);

  // Maskot gizlendiğinde aktif sekme maskotsa otomatik Medya sekmesine geç
  useEffect(() => {
    if (!settings.mascotVisible && activeModule === "mascot") {
      setActiveModule("media");
    }
  }, [settings.mascotVisible, activeModule]);

  // Ana pencerede arka plan pano & ekran görüntüsü kayıt senkronizasyonu
  useClipboardSync(isPrimaryWindow, settings);

  // Üst ikon çubuğundan sürüklenerek ayrılan yüzen pencerelerin yönetimi
  const { tearOffWidget } = useFloatingWindows(isPrimaryWindow);

  // Arka plan takvim hatırlatıcı denetleyicisi (çekmeceyi açmadan bağımsız toast penceresini tetikler)
  const {
    activeReminders,
    hasNotificationMood,
    dismissReminder,
    completeReminder,
    snoozeReminder,
  } = useReminderWatcher(isPrimaryWindow, isNotificationWindow);

  if (windowMode === "trigger") {
    return <EdgeTrigger edgePosition={settings.edgePosition} />;
  }

  if (isNotificationWindow) {
    return (
      <ReminderBanner
        reminders={activeReminders}
        onComplete={(r) => void completeReminder(r)}
        onSnooze={(r) => void snoozeReminder(r, 5)}
        onDismiss={dismissReminder}
        standaloneWindow
      />
    );
  }

  if (windowMode === "widget") {
    return (
      <FloatingWidgetHost
        widgetId={widgetId}
        settings={settings}
        hasNotificationMood={hasNotificationMood}
        onUpdateSetting={updateSetting}
        onUpdateShortcut={updateShortcut}
      />
    );
  }

  const renderContent = () => {
    switch (activeModule) {
      case "media":
        return <MediaModule />;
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
        return <SystemModule />;
      case "settings":
        return (
          <SettingsModule
            settings={settings}
            onUpdateSetting={updateSetting}
            onUpdateShortcut={updateShortcut}
          />
        );
    }
  };

  return (
    <DrawerShell
      activeModule={activeModule}
      edgePosition={settings.edgePosition}
      mascotVisible={settings.mascotVisible}
      onSelectModule={setActiveModule}
      onTearOffTab={tearOffWidget}
    >
      {renderContent()}
    </DrawerShell>
  );
}

export default App;
