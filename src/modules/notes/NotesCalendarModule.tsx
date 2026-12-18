import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import { listen } from "@tauri-apps/api/event";
import {
  ArrowLeft,
  Bell,
  Calendar as CalendarIcon,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Circle,
  Clock,
  Pencil,
  Pin,
  PinOff,
  Plus,
  Search,
  StickyNote,
  Trash2,
  X,
} from "lucide-react";
import {
  createCalendarEvent,
  createNote,
  deleteCalendarEvent,
  deleteNote,
  EVENT_CALENDAR_DATA_CHANGED,
  EVENT_NOTES_DATA_CHANGED,
  listCalendarEvents,
  listNotes,
  toggleCalendarEventCompleted,
  toggleNotePin,
  updateCalendarEvent,
  updateNote,
} from "@/services/db";
import type { CalendarEvent, NoteItem } from "@/types";

type SubTab = "notes" | "calendar";

const NOTE_COLOR_TAGS = [
  { id: null, swatch: "transparent" },
  { id: "#FBDCDC", swatch: "#FBDCDC" },
  { id: "#D8E2DC", swatch: "#D8E2DC" },
  { id: "#F28482", swatch: "#F28482" },
  { id: "#F5CAC3", swatch: "#F5CAC3" },
];

function toDateKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function toMonthPrefix(year: number, monthIndex0: number): string {
  return `${year}-${String(monthIndex0 + 1).padStart(2, "0")}`;
}

export const NotesCalendarModule: React.FC = () => {
  const { t, i18n } = useTranslation();
  const [subTab, setSubTab] = useState<SubTab>("notes");

  // ============================================================
  // 1. HIZLI NOTLAR STATE & OTOMATİK KAYIT (DEBOUNCE)
  // ============================================================
  const [notes, setNotes] = useState<NoteItem[]>([]);
  const [noteSearch, setNoteSearch] = useState("");
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState("");
  const [draftContent, setDraftContent] = useState("");
  const [draftColor, setDraftColor] = useState<string | null>(null);
  const [saveStatus, setSaveStatus] = useState<"idle" | "saving" | "saved">(
    "idle"
  );

  const pendingSaveRef = useRef<{
    id: string;
    title: string;
    content: string;
    colorTag: string | null;
  } | null>(null);
  const debounceTimerRef = useRef<number | null>(null);

  const loadAllNotes = useCallback(async () => {
    try {
      const items = await listNotes();
      setNotes(items);
    } catch (err) {
      console.error("Notlar yüklenemedi:", err);
    }
  }, []);

  useEffect(() => {
    void loadAllNotes();
    const unlisten = listen(EVENT_NOTES_DATA_CHANGED, () => {
      void loadAllNotes();
    });
    return () => {
      void unlisten.then((u) => u());
    };
  }, [loadAllNotes]);

  const flushPendingNoteSave = useCallback(async () => {
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    const pending = pendingSaveRef.current;
    if (!pending) return;
    pendingSaveRef.current = null;
    try {
      await updateNote(pending.id, {
        title: pending.title,
        content: pending.content,
        colorTag: pending.colorTag,
      });
      setSaveStatus("saved");
    } catch (err) {
      console.error("Not kaydedilemedi:", err);
    }
  }, []);

  // Bileşen kapanırken bekleyen otomatik kaydı tamamla
  useEffect(() => {
    return () => {
      void flushPendingNoteSave();
    };
  }, [flushPendingNoteSave]);

  const scheduleAutoSave = useCallback(
    (
      id: string,
      nextTitle: string,
      nextContent: string,
      nextColor: string | null
    ) => {
      pendingSaveRef.current = {
        id,
        title: nextTitle,
        content: nextContent,
        colorTag: nextColor,
      };
      setSaveStatus("saving");
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
      }
      debounceTimerRef.current = window.setTimeout(() => {
        void flushPendingNoteSave();
      }, 400);
    },
    [flushPendingNoteSave]
  );

  const handleOpenNote = async (note: NoteItem) => {
    await flushPendingNoteSave();
    setEditingNoteId(note.id);
    setDraftTitle(note.title);
    setDraftContent(note.content);
    setDraftColor(note.colorTag);
    setSaveStatus("idle");
  };

  const handleCreateNewNote = async () => {
    await flushPendingNoteSave();
    const created = await createNote("", "", null);
    setEditingNoteId(created.id);
    setDraftTitle(created.title);
    setDraftContent(created.content);
    setDraftColor(created.colorTag);
    setSaveStatus("saved");
  };

  const handleBackToNotesList = async () => {
    await flushPendingNoteSave();
    setEditingNoteId(null);
  };

  const handleDeleteNote = async (id: string) => {
    if (pendingSaveRef.current?.id === id) {
      pendingSaveRef.current = null;
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
    }
    await deleteNote(id);
    if (editingNoteId === id) {
      setEditingNoteId(null);
    }
  };

  const filteredNotes = useMemo(() => {
    const q = noteSearch.trim().toLowerCase();
    if (!q) return notes;
    return notes.filter(
      (n) =>
        n.title.toLowerCase().includes(q) || n.content.toLowerCase().includes(q)
    );
  }, [notes, noteSearch]);

  const activeEditingNote = useMemo(
    () => notes.find((n) => n.id === editingNoteId) ?? null,
    [notes, editingNoteId]
  );

  // ============================================================
  // 2. MİNİ TAKVİM & YAZILI HATIRLATICILAR STATE
  // ============================================================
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
    // Pazartesi = 0 ... Pazar = 6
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
    <div className="space-y-2.5 text-sm">
      {/* Üst Geçiş: Hızlı Notlar | Takvim */}
      <div className="grid grid-cols-2 gap-1 p-1 rounded-widget bg-black/5 dark:bg-white/5 border border-glass-border">
        <button
          type="button"
          onClick={() => {
            void flushPendingNoteSave();
            setSubTab("notes");
          }}
          className={`py-1.5 px-2 rounded-lg text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors ${
            subTab === "notes"
              ? "bg-primary text-on-primary shadow-sm"
              : "text-text-muted hover:bg-[var(--color-hover-surface)]"
          }`}
        >
          <StickyNote size={13} />
          <span>{t("notes.tabs.notes")}</span>
        </button>

        <button
          type="button"
          onClick={() => {
            void flushPendingNoteSave();
            setSubTab("calendar");
          }}
          className={`py-1.5 px-2 rounded-lg text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors ${
            subTab === "calendar"
              ? "bg-primary text-on-primary shadow-sm"
              : "text-text-muted hover:bg-[var(--color-hover-surface)]"
          }`}
        >
          <CalendarIcon size={13} />
          <span>{t("notes.tabs.calendar")}</span>
        </button>
      </div>

      {/* ============================================================
       * SEKME 1: HIZLI NOTLAR
       * ============================================================ */}
      {subTab === "notes" && (
        <>
          {editingNoteId ? (
            <div className="glass-card p-3 space-y-2.5">
              {/* Editör Üst Satırı */}
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => void handleBackToNotesList()}
                  className="inline-flex items-center gap-1 text-xs font-medium text-text-muted hover:text-text-main transition-colors"
                >
                  <ArrowLeft size={14} />
                  <span>{t("notes.backToList")}</span>
                </button>

                <div className="flex items-center gap-1.5">
                  {saveStatus !== "idle" && (
                    <span
                      className={`text-[10px] inline-flex items-center gap-1 ${
                        saveStatus === "saved"
                          ? "text-success"
                          : "text-text-muted"
                      }`}
                    >
                      {saveStatus === "saved" && <Check size={11} />}
                      <span>
                        {saveStatus === "saved"
                          ? t("notes.saved")
                          : t("notes.saving")}
                      </span>
                    </span>
                  )}

                  {activeEditingNote && (
                    <button
                      type="button"
                      onClick={() => void toggleNotePin(activeEditingNote)}
                      title={
                        activeEditingNote.isPinned
                          ? t("notes.unpin")
                          : t("notes.pin")
                      }
                      className={`p-1.5 rounded-lg transition-colors ${
                        activeEditingNote.isPinned
                          ? "text-accent bg-[var(--color-hover-surface)]"
                          : "text-text-muted hover:text-text-main"
                      }`}
                    >
                      {activeEditingNote.isPinned ? (
                        <PinOff size={13} />
                      ) : (
                        <Pin size={13} />
                      )}
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => void handleDeleteNote(editingNoteId)}
                    title={t("notes.delete")}
                    className="p-1.5 rounded-lg text-text-muted hover:text-error hover:bg-error/10 transition-colors"
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              </div>

              {/* Pastel Etiket Rengi Seçici */}
              <div className="flex items-center gap-1.5">
                {NOTE_COLOR_TAGS.map((tag) => {
                  const selected = draftColor === tag.id;
                  return (
                    <button
                      key={tag.id ?? "none"}
                      type="button"
                      onClick={() => {
                        setDraftColor(tag.id);
                        scheduleAutoSave(
                          editingNoteId,
                          draftTitle,
                          draftContent,
                          tag.id
                        );
                      }}
                      style={{
                        backgroundColor:
                          tag.id ?? "var(--color-card-surface)",
                      }}
                      className={`h-4 w-4 rounded-pill border transition-transform ${
                        selected
                          ? "scale-110 ring-2 ring-accent border-white"
                          : "border-glass-border opacity-80 hover:opacity-100"
                      }`}
                    />
                  );
                })}
              </div>

              {/* Başlık & İçerik Alanları (400ms otomatik kayıt) */}
              <input
                type="text"
                value={draftTitle}
                onChange={(e) => {
                  const val = e.target.value;
                  setDraftTitle(val);
                  scheduleAutoSave(editingNoteId, val, draftContent, draftColor);
                }}
                placeholder={t("notes.titlePlaceholder")}
                className="w-full bg-transparent font-display text-sm font-semibold outline-none border-b border-glass-border pb-1.5 placeholder:text-text-muted/60 select-text"
              />

              <textarea
                rows={9}
                value={draftContent}
                onChange={(e) => {
                  const val = e.target.value;
                  setDraftContent(val);
                  scheduleAutoSave(editingNoteId, draftTitle, val, draftColor);
                }}
                placeholder={t("notes.contentPlaceholder")}
                className="w-full bg-transparent text-xs leading-relaxed outline-none resize-none placeholder:text-text-muted/60 select-text"
              />
            </div>
          ) : (
            <div className="space-y-2.5">
              {/* Arama + Yeni Not */}
              <div className="flex items-center gap-1.5">
                <div className="relative flex-1 flex items-center">
                  <Search
                    size={13}
                    className="absolute left-2.5 text-text-muted pointer-events-none"
                  />
                  <input
                    type="text"
                    value={noteSearch}
                    onChange={(e) => setNoteSearch(e.target.value)}
                    placeholder={t("notes.searchPlaceholder")}
                    className="w-full pl-8 pr-7 py-1.5 rounded-widget text-xs bg-[var(--color-card-surface)] border border-glass-border outline-none focus:border-accent placeholder:text-text-muted/70"
                  />
                  {noteSearch && (
                    <button
                      type="button"
                      onClick={() => setNoteSearch("")}
                      className="absolute right-2 p-0.5 text-text-muted hover:text-text-main"
                    >
                      <X size={12} />
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => void handleCreateNewNote()}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-widget text-xs font-medium bg-primary text-on-primary hover:opacity-90 transition-opacity shrink-0"
                >
                  <Plus size={14} />
                  <span>{t("notes.newNote")}</span>
                </button>
              </div>

              {/* Not Kartları */}
              {filteredNotes.length === 0 ? (
                <div className="glass-card p-6 text-center text-xs text-text-muted">
                  {noteSearch.trim()
                    ? t("notes.emptySearch")
                    : t("notes.empty")}
                </div>
              ) : (
                <div className="space-y-2">
                  {filteredNotes.map((note) => (
                    <article
                      key={note.id}
                      onClick={() => void handleOpenNote(note)}
                      className="glass-card p-2.5 space-y-1 cursor-pointer hover:border-accent/45 transition-colors"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          {note.colorTag && (
                            <span
                              style={{ backgroundColor: note.colorTag }}
                              className="h-2.5 w-2.5 rounded-pill border border-black/10 shrink-0"
                            />
                          )}
                          <h3 className="font-display text-xs font-semibold truncate">
                            {note.title.trim() || t("notes.untitled")}
                          </h3>
                        </div>

                        <div
                          className="flex items-center gap-0.5 shrink-0"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            onClick={() => void toggleNotePin(note)}
                            title={
                              note.isPinned ? t("notes.unpin") : t("notes.pin")
                            }
                            className={`p-1 rounded-lg transition-colors ${
                              note.isPinned
                                ? "text-accent"
                                : "text-text-muted hover:text-text-main"
                            }`}
                          >
                            <Pin size={12} />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteNote(note.id)}
                            title={t("notes.delete")}
                            className="p-1 rounded-lg text-text-muted hover:text-error transition-colors"
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      </div>

                      {note.content.trim() && (
                        <p className="text-[11px] text-text-muted line-clamp-2 break-words">
                          {note.content}
                        </p>
                      )}
                    </article>
                  ))}
                </div>
              )}
            </div>
          )}
        </>
      )}

      {/* ============================================================
       * SEKME 2: HATIRLATICILI MİNİ TAKVİM
       * ============================================================ */}
      {subTab === "calendar" && (
        <div className="space-y-2.5">
          {/* Mini Takvim Kartı */}
          <section className="glass-card p-2.5 space-y-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => stepMonth(-1)}
                  className="p-1 rounded-lg text-text-muted hover:text-text-main hover:bg-[var(--color-hover-surface)]"
                >
                  <ChevronLeft size={15} />
                </button>
                <span className="font-display text-xs font-semibold capitalize px-1">
                  {monthLabel}
                </span>
                <button
                  type="button"
                  onClick={() => stepMonth(1)}
                  className="p-1 rounded-lg text-text-muted hover:text-text-main hover:bg-[var(--color-hover-surface)]"
                >
                  <ChevronRight size={15} />
                </button>
              </div>

              <button
                type="button"
                onClick={jumpToToday}
                className="px-2 py-0.5 rounded-pill text-[11px] font-medium bg-secondary/65 text-text-main hover:opacity-85 transition-opacity"
              >
                {t("calendar.today")}
              </button>
            </div>

            {/* Haftanın Günleri */}
            <div className="grid grid-cols-7 text-center text-[10px] font-medium text-text-muted">
              {weekdays.map((wd) => (
                <span key={wd} className="py-0.5">
                  {wd}
                </span>
              ))}
            </div>

            {/* Gün Hücreleri (Etkinlik olan günlerde #F28482 / #F5CAC3 accent noktası) */}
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
                    className={`relative h-8 rounded-lg text-xs metric-value flex flex-col items-center justify-center transition-colors ${
                      isSelected
                        ? "bg-primary text-on-primary font-semibold shadow-sm"
                        : isToday
                        ? "border border-accent/70 text-text-main font-medium"
                        : "text-text-main hover:bg-[var(--color-hover-surface)]"
                    }`}
                  >
                    <span>{cell.day}</span>
                    {hasEvents && (
                      <span
                        className={`h-1.5 w-1.5 rounded-pill mt-0.5 ${
                          counts!.pending > 0 ? "bg-accent" : "bg-success"
                        }`}
                      />
                    )}
                  </button>
                );
              })}
            </div>
          </section>

          {/* Seçili Gün Başlığı + Hatırlatıcı Ekle Butonu */}
          <div className="flex items-center justify-between px-0.5">
            <span className="metric-value text-xs font-medium text-text-muted">
              {selectedDate}
            </span>
            {!formOpen && (
              <button
                type="button"
                onClick={openNewReminderForm}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-pill text-xs font-medium bg-primary text-on-primary hover:opacity-90 transition-opacity"
              >
                <Plus size={13} />
                <span>{t("calendar.addReminder")}</span>
              </button>
            )}
          </div>

          {/* Hatırlatıcı Ekle / Düzenle Formu */}
          {formOpen && (
            <form
              onSubmit={(e) => void handleSaveReminder(e)}
              className="glass-card p-2.5 space-y-2 border border-accent/40"
            >
              <div className="flex items-center justify-between text-xs font-medium">
                <span className="inline-flex items-center gap-1 text-accent">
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

              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  required
                  value={evTitle}
                  onChange={(e) => setEvTitle(e.target.value)}
                  placeholder={t("calendar.titlePlaceholder")}
                  className="flex-1 px-2.5 py-1.5 rounded-widget text-xs bg-[var(--color-card-surface)] border border-glass-border outline-none focus:border-accent select-text"
                />
                <input
                  type="time"
                  value={evTime}
                  onChange={(e) => setEvTime(e.target.value)}
                  aria-label={t("calendar.timeLabel")}
                  className="w-24 px-2 py-1.5 rounded-widget text-xs metric-value bg-[var(--color-card-surface)] border border-glass-border outline-none focus:border-accent"
                />
              </div>

              <input
                type="text"
                value={evDesc}
                onChange={(e) => setEvDesc(e.target.value)}
                placeholder={t("calendar.descPlaceholder")}
                className="w-full px-2.5 py-1.5 rounded-widget text-xs bg-[var(--color-card-surface)] border border-glass-border outline-none focus:border-accent select-text"
              />

              <div className="flex items-center justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => setFormOpen(false)}
                  className="px-2.5 py-1 rounded-widget text-xs text-text-muted hover:bg-[var(--color-hover-surface)]"
                >
                  {t("calendar.cancel")}
                </button>
                <button
                  type="submit"
                  className="px-3 py-1 rounded-widget text-xs font-medium bg-primary text-on-primary hover:opacity-90"
                >
                  {t("calendar.save")}
                </button>
              </div>
            </form>
          )}

          {/* Seçili Günün Hatırlatıcı Listesi */}
          {selectedDayEvents.length === 0 ? (
            <div className="glass-card p-4 text-center text-xs text-text-muted">
              {t("calendar.emptyDay")}
            </div>
          ) : (
            <div className="space-y-1.5">
              {selectedDayEvents.map((ev) => (
                <article
                  key={ev.id}
                  className="glass-card p-2.5 flex items-start justify-between gap-2"
                >
                  <div className="flex items-start gap-2 min-w-0">
                    <button
                      type="button"
                      onClick={() => void toggleCalendarEventCompleted(ev)}
                      className="mt-0.5 shrink-0 text-text-muted hover:text-success transition-colors"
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
                          <span className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded-pill text-[10px] metric-value bg-accent/15 text-accent shrink-0">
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

                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => openEditReminderForm(ev)}
                      className="p-1 rounded-lg text-text-muted hover:text-text-main hover:bg-[var(--color-hover-surface)]"
                    >
                      <Pencil size={12} />
                    </button>
                    <button
                      type="button"
                      onClick={() => void deleteCalendarEvent(ev.id)}
                      className="p-1 rounded-lg text-text-muted hover:text-error hover:bg-error/10"
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
