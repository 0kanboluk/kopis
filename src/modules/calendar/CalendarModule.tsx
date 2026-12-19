import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { listen } from "@tauri-apps/api/event";
import {
  Bell,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Circle,
  Clock,
  Pencil,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import {
  createCalendarEvent,
  deleteCalendarEvent,
  EVENT_CALENDAR_DATA_CHANGED,
  listCalendarEvents,
  toggleCalendarEventCompleted,
  updateCalendarEvent,
} from "@/services/db";
import type { CalendarEvent } from "@/types";

function toDateKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function toMonthPrefix(year: number, monthIndex0: number): string {
  return `${year}-${String(monthIndex0 + 1).padStart(2, "0")}`;
}

export const CalendarModule: React.FC = () => {
  const { t, i18n } = useTranslation();

  const todayKey = useMemo(() => toDateKey(new Date()), []);
  const [viewYear, setViewYear] = useState<number>(() =>
    new Date().getFullYear()
  );
  const [viewMonth, setViewMonth] = useState<number>(() =>
    new Date().getMonth()
  );
  const [selectedDate, setSelectedDate] = useState<string>(todayKey);
  const [monthEvents, setMonthEvents] = useState<CalendarEvent[]>([]);

  const [formOpen, setFormOpen] = useState(false);
  const [editingEventId, setEditingEventId] = useState<string | null>(null);
  const [evTitle, setEvTitle] = useState("");
  const [evTime, setEvTime] = useState("");
  const [evDesc, setEvDesc] = useState("");

  const monthPrefix = useMemo(
    () => toMonthPrefix(viewYear, viewMonth),
    [viewYear, viewMonth]
  );

  const loadMonthEvents = useCallback(async () => {
    try {
      const list = await listCalendarEvents(monthPrefix);
      setMonthEvents(list);
    } catch (err) {
      console.error("Takvim etkinlikleri yüklenemedi:", err);
    }
  }, [monthPrefix]);

  useEffect(() => {
    void loadMonthEvents();
    const unlisten = listen(EVENT_CALENDAR_DATA_CHANGED, () => {
      void loadMonthEvents();
    });
    return () => {
      void unlisten.then((u) => u());
    };
  }, [loadMonthEvents]);

  const eventCountByDate = useMemo(() => {
    const map = new Map<string, { total: number; pending: number }>();
    for (const ev of monthEvents) {
      const curr = map.get(ev.eventDate) ?? { total: 0, pending: 0 };
      curr.total += 1;
      if (!ev.isCompleted) curr.pending += 1;
      map.set(ev.eventDate, curr);
    }
    return map;
  }, [monthEvents]);

  const selectedDayEvents = useMemo(
    () => monthEvents.filter((ev) => ev.eventDate === selectedDate),
    [monthEvents, selectedDate]
  );

  const calendarDays = useMemo(() => {
    const firstDay = new Date(viewYear, viewMonth, 1);
    const startOffset = (firstDay.getDay() + 6) % 7;
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();

    const cells: { key: string; day: number | null; dateStr: string | null }[] =
      [];

    for (let i = 0; i < startOffset; i++) {
      cells.push({ key: `empty-${i}`, day: null, dateStr: null });
    }
    for (let day = 1; day <= daysInMonth; day++) {
      const dateStr = `${monthPrefix}-${String(day).padStart(2, "0")}`;
      cells.push({ key: dateStr, day, dateStr });
    }
    return cells;
  }, [viewYear, viewMonth, monthPrefix]);

  const monthLabel = useMemo(() => {
    const locale = i18n.language === "tr" ? "tr-TR" : "en-US";
    return new Intl.DateTimeFormat(locale, {
      month: "long",
      year: "numeric",
    }).format(new Date(viewYear, viewMonth, 1));
  }, [viewYear, viewMonth, i18n.language]);

  const weekdays = useMemo(() => {
    const raw = t("calendar.weekdays", { returnObjects: true });
    return Array.isArray(raw)
      ? (raw as string[])
      : ["Pzt", "Sal", "Çar", "Per", "Cum", "Cmt", "Paz"];
  }, [t]);

  const stepMonth = (delta: number) => {
    const next = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(next.getFullYear());
    setViewMonth(next.getMonth());
  };

  const jumpToToday = () => {
    const now = new Date();
    setViewYear(now.getFullYear());
    setViewMonth(now.getMonth());
    setSelectedDate(toDateKey(now));
  };

  const openNewReminderForm = () => {
    setEditingEventId(null);
    setEvTitle("");
    setEvTime("");
    setEvDesc("");
    setFormOpen(true);
  };

  const openEditReminderForm = (ev: CalendarEvent) => {
    setEditingEventId(ev.id);
    setEvTitle(ev.title);
    setEvTime(ev.eventTime ?? "");
    setEvDesc(ev.description);
    setFormOpen(true);
  };

  const handleSaveReminder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!evTitle.trim()) return;

    if (editingEventId) {
      await updateCalendarEvent(editingEventId, {
        title: evTitle,
        description: evDesc,
        eventDate: selectedDate,
        eventTime: evTime || null,
      });
    } else {
      await createCalendarEvent({
        title: evTitle,
        description: evDesc,
        eventDate: selectedDate,
        eventTime: evTime || null,
      });
    }

    setFormOpen(false);
    setEditingEventId(null);
    setEvTitle("");
    setEvTime("");
    setEvDesc("");
  };

  return (
    <div className="space-y-3 text-sm">
      {/* Mini Takvim Yüzeyi */}
      <section className="glass-card p-3.5 space-y-2.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => stepMonth(-1)}
              className="p-1 rounded-full text-text-muted hover:text-text-main hover:bg-[var(--color-hover-surface)] island-transition active:scale-95"
            >
              <ChevronLeft size={15} />
            </button>
            <span className="font-display text-xs font-semibold capitalize px-1.5">
              {monthLabel}
            </span>
            <button
              type="button"
              onClick={() => stepMonth(1)}
              className="p-1 rounded-full text-text-muted hover:text-text-main hover:bg-[var(--color-hover-surface)] island-transition active:scale-95"
            >
              <ChevronRight size={15} />
            </button>
          </div>

          <button
            type="button"
            onClick={jumpToToday}
            className="px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-[var(--color-hover-surface)] text-text-main hover:opacity-85 island-transition active:scale-95"
          >
            {t("calendar.today")}
          </button>
        </div>

        <div className="grid grid-cols-7 text-center text-[10px] font-medium text-text-muted/75">
          {weekdays.map((wd) => (
            <span key={wd} className="py-0.5">
              {wd}
            </span>
          ))}
        </div>

        <div className="grid grid-cols-7 gap-1">
          {calendarDays.map((cell) => {
            if (!cell.dateStr || cell.day === null) {
              return <div key={cell.key} className="h-8" />;
            }

            const isSelected = cell.dateStr === selectedDate;
            const isToday = cell.dateStr === todayKey;
            const counts = eventCountByDate.get(cell.dateStr);
            const hasEvents = (counts?.total ?? 0) > 0;

            return (
              <button
                key={cell.key}
                type="button"
                onClick={() => setSelectedDate(cell.dateStr!)}
                className={`relative h-8 rounded-xl text-xs metric-value flex flex-col items-center justify-center island-transition active:scale-95 ${
                  isSelected
                    ? "bg-primary text-on-primary font-semibold"
                    : isToday
                    ? "bg-accent/15 text-accent font-semibold"
                    : "text-text-main hover:bg-[var(--color-hover-surface)]"
                }`}
              >
                <span>{cell.day}</span>
                {hasEvents && (
                  <span
                    className={`h-1 w-1 rounded-full mt-0.5 ${
                      counts!.pending > 0 ? "bg-accent" : "bg-success"
                    }`}
                  />
                )}
              </button>
            );
          })}
        </div>
      </section>

      {/* Seçili Gün Başlığı + Hatırlatıcı Ekle */}
      <div className="flex items-center justify-between px-1">
        <span className="metric-value text-xs font-medium text-text-muted">
          {selectedDate}
        </span>
        {!formOpen && (
          <button
            type="button"
            onClick={openNewReminderForm}
            className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-medium bg-primary text-on-primary hover:opacity-90 island-transition active:scale-95"
          >
            <Plus size={13} />
            <span>{t("calendar.addReminder")}</span>
          </button>
        )}
      </div>

      {formOpen && (
        <form
          onSubmit={(e) => void handleSaveReminder(e)}
          className="glass-card p-3.5 space-y-2.5"
        >
          <div className="flex items-center justify-between text-xs font-medium">
            <span className="inline-flex items-center gap-1.5 text-accent">
              <Bell size={13} />
              <span>
                {editingEventId
                  ? t("calendar.editReminder")
                  : t("calendar.addReminder")}
              </span>
            </span>
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="p-0.5 text-text-muted hover:text-text-main"
            >
              <X size={13} />
            </button>
          </div>

          <div className="flex items-center gap-2">
            <input
              type="text"
              required
              value={evTitle}
              onChange={(e) => setEvTitle(e.target.value)}
              placeholder={t("calendar.titlePlaceholder")}
              className="flex-1 px-3 py-1.5 rounded-xl text-xs bg-[var(--color-hover-surface)] outline-none select-text"
            />
            <input
              type="time"
              value={evTime}
              onChange={(e) => setEvTime(e.target.value)}
              aria-label={t("calendar.timeLabel")}
              className="w-24 px-2.5 py-1.5 rounded-xl text-xs metric-value bg-[var(--color-hover-surface)] outline-none"
            />
          </div>

          <input
            type="text"
            value={evDesc}
            onChange={(e) => setEvDesc(e.target.value)}
            placeholder={t("calendar.descPlaceholder")}
            className="w-full px-3 py-1.5 rounded-xl text-xs bg-[var(--color-hover-surface)] outline-none select-text"
          />

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="px-3 py-1 rounded-full text-xs text-text-muted hover:bg-[var(--color-hover-surface)] island-transition active:scale-95"
            >
              {t("calendar.cancel")}
            </button>
            <button
              type="submit"
              className="px-3.5 py-1 rounded-full text-xs font-medium bg-primary text-on-primary hover:opacity-90 island-transition active:scale-95"
            >
              {t("calendar.save")}
            </button>
          </div>
        </form>
      )}

      {selectedDayEvents.length === 0 ? (
        <div className="glass-card p-5 text-center text-xs text-text-muted">
          {t("calendar.emptyDay")}
        </div>
      ) : (
        <div className="space-y-2">
          {selectedDayEvents.map((ev) => (
            <article
              key={ev.id}
              className="glass-card p-3 flex items-start justify-between gap-2 group"
            >
              <div className="flex items-start gap-2.5 min-w-0">
                <button
                  type="button"
                  onClick={() => void toggleCalendarEventCompleted(ev)}
                  className="mt-0.5 shrink-0 text-text-muted hover:text-success island-transition active:scale-95"
                >
                  {ev.isCompleted ? (
                    <CheckCircle2 size={15} className="text-success" />
                  ) : (
                    <Circle size={15} />
                  )}
                </button>

                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <p
                      className={`text-xs font-medium truncate ${
                        ev.isCompleted
                          ? "line-through text-text-muted"
                          : "text-text-main"
                      }`}
                    >
                      {ev.title}
                    </p>
                    {ev.eventTime && (
                      <span className="inline-flex items-center gap-0.5 px-2 py-0.2 rounded-full text-[10px] metric-value bg-accent/15 text-accent shrink-0">
                        <Clock size={9} />
                        <span>{ev.eventTime}</span>
                      </span>
                    )}
                  </div>
                  {ev.description && (
                    <p className="text-[11px] text-text-muted line-clamp-2 break-words">
                      {ev.description}
                    </p>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-0.5 shrink-0 opacity-0 group-hover:opacity-100 island-transition">
                <button
                  type="button"
                  onClick={() => openEditReminderForm(ev)}
                  className="p-1 rounded-full text-text-muted hover:text-text-main active:scale-95"
                >
                  <Pencil size={12} />
                </button>
                <button
                  type="button"
                  onClick={() => void deleteCalendarEvent(ev.id)}
                  className="p-1 rounded-full text-text-muted hover:text-error active:scale-95"
                >
                  <Trash2 size={12} />
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
};
