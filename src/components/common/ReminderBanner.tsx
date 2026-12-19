import React from "react";
import { useTranslation } from "react-i18next";
import { BellRing, Check, Clock, X } from "lucide-react";
import type { CalendarEvent } from "@/types";

interface ReminderBannerProps {
  reminders: CalendarEvent[];
  onComplete: (reminder: CalendarEvent) => void;
  onSnooze: (reminder: CalendarEvent) => void;
  onDismiss: (id: string) => void;
  standaloneWindow?: boolean;
}

/**
 * Bağımsız, klavye odağını çalmayan (`focusable: false`) kompakt hatırlatıcı bildirim kartı.
 * Başlık, saat, "Ertele (5 dk)" ve "Tamam / Kapat" aksiyonlarını sunar.
 */
export const ReminderBanner: React.FC<ReminderBannerProps> = ({
  reminders,
  onComplete,
  onSnooze,
  onDismiss,
  standaloneWindow = false,
}) => {
  const { t } = useTranslation();

  if (reminders.length === 0) return null;

  const content = (
    <div className="space-y-2">
      {reminders.map((item) => (
        <div
          key={item.id}
          className="glass-panel p-3 border border-accent/50 shadow-glass space-y-2 transition-all duration-200"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-start gap-2 min-w-0">
              <div className="p-1.5 rounded-pill bg-primary text-on-primary shrink-0 mt-0.5">
                <BellRing size={14} className="animate-bounce" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="text-[10px] font-semibold uppercase tracking-wide text-accent">
                    {t("calendar.reminderBannerTitle")}
                  </span>
                  {item.eventTime && (
                    <span className="metric-value text-[10px] px-1.5 py-0.2 rounded-pill bg-primary/70 text-on-primary font-medium">
                      {item.eventTime}
                    </span>
                  )}
                </div>
                <p className="font-display text-xs font-semibold text-text-main truncate">
                  {item.title}
                </p>
                {item.description && (
                  <p className="text-[11px] text-text-muted line-clamp-2 break-words">
                    {item.description}
                  </p>
                )}
              </div>
            </div>

            <button
              type="button"
              onClick={() => onDismiss(item.id)}
              title={t("calendar.dismiss")}
              className="p-1 rounded-pill text-text-muted hover:text-text-main hover:bg-[var(--color-hover-surface)] transition-colors shrink-0"
            >
              <X size={13} />
            </button>
          </div>

          <div className="flex items-center justify-end gap-1.5 pt-0.5">
            <button
              type="button"
              onClick={() => onSnooze(item)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-pill text-[11px] font-medium bg-secondary/75 text-text-main hover:opacity-85 transition-opacity"
            >
              <Clock size={11} />
              <span>{t("calendar.snooze5m")}</span>
            </button>

            <button
              type="button"
              onClick={() => onComplete(item)}
              className="inline-flex items-center gap-1 px-3 py-1 rounded-pill text-[11px] font-medium bg-primary text-on-primary hover:opacity-90 transition-opacity shadow-sm"
            >
              <Check size={12} />
              <span>{t("calendar.markDone")}</span>
            </button>
          </div>
        </div>
      ))}
    </div>
  );

  if (standaloneWindow) {
    return (
      <div className="h-full w-full p-2 overflow-y-auto bg-transparent">
        {content}
      </div>
    );
  }

  return <div className="mb-2.5">{content}</div>;
};
