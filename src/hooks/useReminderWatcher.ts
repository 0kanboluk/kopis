import { useCallback, useEffect, useState } from "react";
import { emit, listen } from "@tauri-apps/api/event";
import {
  EVENT_CALENDAR_DATA_CHANGED,
  listDueCalendarReminders,
  markCalendarEventNotified,
  toggleCalendarEventCompleted,
} from "@/services/db";
import { tauriApi } from "@/services/tauri";
import type { CalendarEvent } from "@/types";

export const EVENT_REMINDER_TRIGGERED = "kopis://reminder-triggered";
const CHECK_INTERVAL_MS = 15_000;

/**
 * Arka plan hatırlatıcı denetleyicisi:
 * - Ana pencerede (`drawer`) zamanı gelen (`remind_at <= now`) etkinlikleri tespit eder,
 *   veritabanında `is_notified = 1` olarak işaretler ve uygulama içi bildirim yayınlar.
 * - Aktif bildirim varken maskot durumunun `notification` moduna geçmesini sağlar.
 */
export function useReminderWatcher(isPrimaryWindow: boolean) {
  const [activeReminders, setActiveReminders] = useState<CalendarEvent[]>([]);
  const [recentAlertPulse, setRecentAlertPulse] = useState(false);

  // Tüm pencerelerde tetiklenen hatırlatıcı olayını dinle
  useEffect(() => {
    const unlisten = listen<CalendarEvent>(EVENT_REMINDER_TRIGGERED, (ev) => {
      const incoming = ev.payload;
      setActiveReminders((prev) => {
        if (prev.some((item) => item.id === incoming.id)) return prev;
        return [incoming, ...prev];
      });
      setRecentAlertPulse(true);
    });

    return () => {
      void unlisten.then((u) => u());
    };
  }, []);

  // Maskot bildirim nabzını 12 saniye boyunca koru (veya banner açık kaldığı sürece)
  useEffect(() => {
    if (!recentAlertPulse) return;
    const timer = window.setTimeout(() => setRecentAlertPulse(false), 12_000);
    return () => window.clearTimeout(timer);
  }, [recentAlertPulse]);

  const checkDueReminders = useCallback(async () => {
    if (!isPrimaryWindow) return;
    try {
      const dueList = await listDueCalendarReminders(new Date().toISOString());
      if (dueList.length === 0) return;

      for (const reminder of dueList) {
        await markCalendarEventNotified(reminder.id);
        await emit(EVENT_REMINDER_TRIGGERED, {
          ...reminder,
          isNotified: true,
        });
      }

      // Tam ekran korumasına saygı duyarak çekmeceyi nazikçe göster
      await tauriApi.showDrawer(true);
    } catch (err) {
      console.warn("Hatırlatıcı kontrolü sırasında uyarı:", err);
    }
  }, [isPrimaryWindow]);

  useEffect(() => {
    if (!isPrimaryWindow) return;

    void checkDueReminders();
    const interval = window.setInterval(() => {
      void checkDueReminders();
    }, CHECK_INTERVAL_MS);

    const unlistenCalendar = listen(EVENT_CALENDAR_DATA_CHANGED, () => {
      void checkDueReminders();
    });

    return () => {
      window.clearInterval(interval);
      void unlistenCalendar.then((u) => u());
    };
  }, [isPrimaryWindow, checkDueReminders]);

  const dismissReminder = useCallback((id: string) => {
    setActiveReminders((prev) => prev.filter((r) => r.id !== id));
  }, []);

  const completeReminder = useCallback(async (reminder: CalendarEvent) => {
    try {
      if (!reminder.isCompleted) {
        await toggleCalendarEventCompleted(reminder);
      }
    } finally {
      setActiveReminders((prev) => prev.filter((r) => r.id !== reminder.id));
    }
  }, []);

  const hasNotificationMood = activeReminders.length > 0 || recentAlertPulse;

  return {
    activeReminders,
    hasNotificationMood,
    dismissReminder,
    completeReminder,
  };
}
