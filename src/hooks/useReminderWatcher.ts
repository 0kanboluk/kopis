import { useCallback, useEffect, useRef, useState } from "react";
import { emit, listen } from "@tauri-apps/api/event";
import {
  EVENT_CALENDAR_DATA_CHANGED,
  listDueCalendarReminders,
  markCalendarEventNotified,
  snoozeCalendarEvent,
  toggleCalendarEventCompleted,
} from "@/services/db";
import { tauriApi } from "@/services/tauri";
import type { CalendarEvent } from "@/types";

export const EVENT_REMINDER_TRIGGERED = "kopis://reminder-triggered";
export const EVENT_REMINDER_RESOLVED = "kopis://reminder-resolved";
const CHECK_INTERVAL_MS = 15_000;

/**
 * Arka plan hatırlatıcı denetleyicisi (v0.1.1-fix):
 * - Hatırlatıcı çaldığında tüm çekmeceyi (yüzen adayı) AÇMAZ; bunun yerine yalnızca
 *   bağımsız, klavye odağını çalmayan (`focusable: false`) kompakt `notification-toast`
 *   penceresini gösterir.
 * - "Tamam / Kapat" ve "Ertele (5 dk)" aksiyonlarını tüm pencereler arasında senkronlar.
 */
export function useReminderWatcher(
  isPrimaryWindow: boolean,
  isNotificationWindow = false
) {
  const [activeReminders, setActiveReminders] = useState<CalendarEvent[]>([]);
  const [recentAlertPulse, setRecentAlertPulse] = useState(false);
  const countRef = useRef(0);
  countRef.current = activeReminders.length;

  // Tüm pencerelerde tetiklenen veya kapatılan hatırlatıcı olaylarını dinle
  useEffect(() => {
    const unlistenTrigger = listen<CalendarEvent>(
      EVENT_REMINDER_TRIGGERED,
      (ev) => {
        const incoming = ev.payload;
        setActiveReminders((prev) => {
          if (prev.some((item) => item.id === incoming.id)) return prev;
          const next = [incoming, ...prev];
          if (isNotificationWindow) {
            void tauriApi.showNotificationWindow(next.length);
          }
          return next;
        });
        setRecentAlertPulse(true);
      }
    );

    const unlistenResolved = listen<string>(EVENT_REMINDER_RESOLVED, (ev) => {
      const resolvedId = ev.payload;
      setActiveReminders((prev) => {
        const next = prev.filter((r) => r.id !== resolvedId);
        if (isNotificationWindow) {
          if (next.length === 0) {
            void tauriApi.hideNotificationWindow();
          } else {
            void tauriApi.showNotificationWindow(next.length);
          }
        }
        return next;
      });
    });

    return () => {
      void unlistenTrigger.then((u) => u());
      void unlistenResolved.then((u) => u());
    };
  }, [isNotificationWindow]);

  // Maskot bildirim nabzını 12 saniye boyunca koru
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

      const totalCount = countRef.current + dueList.length;
      // Çekmeceyi açmak yerine yalnızca bağımsız kompakt bildirim penceresini göster
      await tauriApi.showNotificationWindow(totalCount);

      for (const reminder of dueList) {
        await markCalendarEventNotified(reminder.id);
        await emit(EVENT_REMINDER_TRIGGERED, {
          ...reminder,
          isNotified: true,
        });
      }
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

  const resolveAcrossWindows = useCallback(async (id: string) => {
    setActiveReminders((prev) => {
      const next = prev.filter((r) => r.id !== id);
      if (next.length === 0) {
        void tauriApi.hideNotificationWindow();
      } else {
        void tauriApi.showNotificationWindow(next.length);
      }
      return next;
    });
    await emit(EVENT_REMINDER_RESOLVED, id);
  }, []);

  const dismissReminder = useCallback(
    (id: string) => {
      void resolveAcrossWindows(id);
    },
    [resolveAcrossWindows]
  );

  const completeReminder = useCallback(
    async (reminder: CalendarEvent) => {
      try {
        if (!reminder.isCompleted) {
          await toggleCalendarEventCompleted(reminder);
        }
      } finally {
        await resolveAcrossWindows(reminder.id);
      }
    },
    [resolveAcrossWindows]
  );

  const snoozeReminder = useCallback(
    async (reminder: CalendarEvent, minutes = 5) => {
      try {
        await snoozeCalendarEvent(reminder.id, minutes);
      } finally {
        await resolveAcrossWindows(reminder.id);
      }
    },
    [resolveAcrossWindows]
  );

  const hasNotificationMood = activeReminders.length > 0 || recentAlertPulse;

  return {
    activeReminders,
    hasNotificationMood,
    dismissReminder,
    completeReminder,
    snoozeReminder,
  };
}
