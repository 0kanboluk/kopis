import { useMemo, useState } from "react";
import type { ModuleId } from "@/types";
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

function App() {
  const [activeModule, setActiveModule] = useState<ModuleId>("home");

  const { windowMode, widgetModule } = useMemo(() => {
    const params = new URLSearchParams(window.location.search);
    return {
      windowMode: params.get("window") ?? "drawer",
      widgetModule: (params.get("module") as ModuleId) ?? "home",
    };
  }, []);

  const isPrimaryWindow = windowMode === "drawer";
  const { settings, updateSetting, updateShortcut } =
    useSettings(isPrimaryWindow);

  // Ana pencerede arka plan pano & ekran görüntüsü kayıt senkronizasyonu
  useClipboardSync(isPrimaryWindow, settings);

  // Yüzen (tear-off) pencere oluşturma ve SQLite konum/boyut kalıcılığı
  const { tearOffModule } = useFloatingWindows(isPrimaryWindow);

  // Arka plan takvim hatırlatıcı denetleyicisi + maskot bildirim durumu
  const {
    activeReminders,
    hasNotificationMood,
    dismissReminder,
    completeReminder,
  } = useReminderWatcher(isPrimaryWindow);

  if (windowMode === "trigger") {
    return <EdgeTrigger edgePosition={settings.edgePosition} />;
  }

  if (windowMode === "widget") {
    return (
      <FloatingWidgetHost
        moduleId={widgetModule}
        settings={settings}
        onUpdateSetting={updateSetting}
        onUpdateShortcut={updateShortcut}
        activeReminders={activeReminders}
        hasNotificationMood={hasNotificationMood}
        onCompleteReminder={(r) => void completeReminder(r)}
        onDismissReminder={dismissReminder}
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
          />
        );
    }
  };

  return (
    <DrawerShell
      activeModule={activeModule}
      edgePosition={settings.edgePosition}
      onSelectModule={setActiveModule}
      onTearOffModule={tearOffModule}
    >
      <ReminderBanner
        reminders={activeReminders}
        onComplete={(r) => void completeReminder(r)}
        onDismiss={dismissReminder}
      />
      {renderContent()}
    </DrawerShell>
  );
}

export default App;
