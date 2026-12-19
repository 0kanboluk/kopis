import { useMemo, useState } from "react";
import type { ModuleId, WidgetId } from "@/types";
import { useSettings } from "@/hooks/useSettings";
import { useClipboardSync } from "@/hooks/useClipboardSync";
import { useReminderWatcher } from "@/hooks/useReminderWatcher";
import { useFloatingWindows } from "@/hooks/useFloatingWindows";
import { EdgeTrigger } from "@/components/layout/EdgeTrigger";
import { DrawerShell } from "@/components/layout/DrawerShell";
import { ReminderBanner } from "@/components/common/ReminderBanner";
import { HomeModule } from "@/modules/home/HomeModule";
import { ClipboardModule } from "@/modules/clipboard/ClipboardModule";
import { NotesCalendarModule } from "@/modules/notes/NotesCalendarModule";
import { ToolsModule } from "@/modules/tools/ToolsModule";
import { SettingsModule } from "@/modules/settings/SettingsModule";
import { FloatingWidgetHost } from "@/modules/floating/FloatingWidgetHost";

function isValidWidgetId(val: string | null): val is WidgetId {
  return val === "media" || val === "system" || val === "mascot";
}

function App() {
  const [activeModule, setActiveModule] = useState<ModuleId>("home");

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

  // Ana pencerede arka plan pano & ekran görüntüsü kayıt senkronizasyonu
  useClipboardSync(isPrimaryWindow, settings);

  // Bireysel kartlardan koparılan mini yüzen pencerelerin yönetimi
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
        hasNotificationMood={hasNotificationMood}
      />
    );
  }

  const renderContent = () => {
    switch (activeModule) {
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
            onUpdateSetting={updateSetting}
            onUpdateShortcut={updateShortcut}
          />
        );
      default:
        return (
          <HomeModule
            mascotVisible={settings.mascotVisible}
            hasActiveNotification={hasNotificationMood}
            onTearOffWidget={tearOffWidget}
          />
        );
    }
  };

  return (
    <DrawerShell
      activeModule={activeModule}
      edgePosition={settings.edgePosition}
      onSelectModule={setActiveModule}
    >
      {renderContent()}
    </DrawerShell>
  );
}

export default App;
