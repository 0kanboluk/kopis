import React, { useState } from "react";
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
 * Açılışta `--ease-bubbly` ile yaylanarak belirir, aksiyon alındığında `--ease-bubbly-exit` ile küçülerek kapanır.
 */
export const ReminderBanner: React.FC<ReminderBannerProps> = ({
  reminders,
  onComplete,
  onSnooze,
  onDismiss,
  standaloneWindow = false,
}) => {
  const { t } = useTranslation();
  const [exitingIds, setExitingIds] = useState<Record<string, boolean>>({});

  if (reminders.length === 0) return null;

  const runWithBubblyExit = (id: string, callback: () => void) => {
    if (exitingIds[id]) return;
    setExitingIds((prev) => ({ ...prev, [id]: true }));
    window.setTimeout(() => {
      setExitingIds((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
      callback();
    }, 185);
  };

  const content = (
    <div className="space-y-2">
      {reminders.map((item) => {
        const isExiting = !!exitingIds[item.id];
        return (
          <div
            key={item.id}
            className={`glass-panel rounded-2xl p-3.5 shadow-glass space-y-2 ${
              isExiting ? "bubbly-pop-exit" : "bubbly-pop-enter"
            }`}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-start gap-2.5 min-w-0">
                <div className="p-1.5 rounded-full bg-primary text-on-primary shrink-0 mt-0.5">
                  <BellRing size={14} className="animate-bounce" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[10px] font-semibold uppercase tracking-wide text-accent">
                      {t("calendar.reminderBannerTitle")}
                    </span>
                    {item.eventTime && (
                      <span className="metric-value text-[10px] px-1.5 py-0.2 rounded-full bg-primary/70 text-on-primary font-medium">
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
                onClick={() =>
                  runWithBubblyExit(item.id, () => onDismiss(item.id))
                }
                title={t("calendar.dismiss")}
                className="p-1 rounded-full text-text-muted hover:text-text-main hover:bg-[var(--color-hover-surface)] active:scale-90 transition-transform duration-150 ease-[cubic-bezier(0.34,1.56,0.64,1)] shrink-0"
              >
                <X size={13} />
              </button>
            </div>

            <div className="flex items-center justify-end gap-1.5 pt-0.5">
              <button
                type="button"
                onClick={() =>
                  runWithBubblyExit(item.id, () => onSnooze(item))
                }
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium bg-[var(--color-hover-surface)] text-text-main hover:opacity-85 active:scale-90 transition-transform duration-150 ease-[cubic-bezier(0.34,1.56,0.64,1)]"
              >
                <Clock size={11} />
                <span>{t("calendar.snooze5m")}</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  runWithBubblyExit(item.id, () => onComplete(item))
                }
                className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-[11px] font-medium bg-primary text-on-primary hover:opacity-90 active:scale-90 transition-transform duration-150 ease-[cubic-bezier(0.34,1.56,0.64,1)] shadow-sm"
              >
                <Check size={12} />
                <span>{t("calendar.markDone")}</span>
              </button>
            </div>
          </div>
        );
      })}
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
