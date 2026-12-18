import React from "react";
import { useTranslation } from "react-i18next";
import { BellRing, Check, X } from "lucide-react";
import type { CalendarEvent } from "@/types";

interface ReminderBannerProps {
  reminders: CalendarEvent[];
  onComplete: (reminder: CalendarEvent) => void;
  onDismiss: (id: string) => void;
}

/**
 * Zamanı gelen takvim hatırlatıcıları için uygulama içi zarif Glassmorphism bildirim çubuğu.
 */
export const ReminderBanner: React.FC<ReminderBannerProps> = ({
  reminders,
  onComplete,
  onDismiss,
}) => {
  const { t } = useTranslation();

  if (reminders.length === 0) return null;

  return (
    <div className="space-y-1.5 mb-2.5">
      {reminders.map((item) => (
        <div
          key={item.id}
          className="rounded-widget p-2.5 bg-primary/85 text-on-primary border border-accent/45 shadow-sm flex items-start justify-between gap-2"
        >
          <div className="flex items-start gap-2 min-w-0">
            <BellRing size={15} className="shrink-0 mt-0.5 animate-bounce" />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="text-[10px] font-semibold uppercase tracking-wide opacity-80">
                  {t("calendar.reminderBannerTitle")}
                </span>
                {item.eventTime && (
                  <span className="metric-value text-[10px] px-1.5 py-0.2 rounded-pill bg-white/35">
                    {item.eventTime}
                  </span>
                )}
              </div>
              <p className="text-xs font-semibold truncate">{item.title}</p>
              {item.description && (
                <p className="text-[11px] opacity-85 line-clamp-2 break-words">
                  {item.description}
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => onComplete(item)}
              title={t("calendar.markDone")}
              className="p-1 rounded-lg bg-white/35 hover:bg-white/55 transition-colors"
            >
              <Check size={13} />
            </button>
            <button
              type="button"
              onClick={() => onDismiss(item.id)}
              title={t("calendar.dismiss")}
              className="p-1 rounded-lg hover:bg-black/10 transition-colors"
            >
              <X size={13} />
            </button>
          </div>
        </div>
      ))}
    </div>
  );
};
