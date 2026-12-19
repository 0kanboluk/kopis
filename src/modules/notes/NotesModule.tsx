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
  Check,
  Pin,
  PinOff,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react";
import {
  createNote,
  deleteNote,
  EVENT_NOTES_DATA_CHANGED,
  listNotes,
  toggleNotePin,
  updateNote,
} from "@/services/db";
import type { NoteItem } from "@/types";

const NOTE_COLOR_TAGS = [
  { id: null },
  { id: "#FBDCDC" },
  { id: "#D8E2DC" },
  { id: "#F28482" },
  { id: "#F5CAC3" },
];

export const NotesModule: React.FC = () => {
  const { t } = useTranslation();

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

  if (editingNoteId) {
    return (
      <div className="glass-card p-4 space-y-3 text-sm">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => void handleBackToNotesList()}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-text-muted hover:text-text-main island-transition active:scale-95"
          >
            <ArrowLeft size={14} />
            <span>{t("notes.backToList")}</span>
          </button>

          <div className="flex items-center gap-2">
            {saveStatus !== "idle" && (
              <span
                className={`text-[10px] inline-flex items-center gap-1 ${
                  saveStatus === "saved" ? "text-success" : "text-text-muted"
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
                className={`p-1.5 rounded-full island-transition active:scale-95 ${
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
              className="p-1.5 rounded-full text-text-muted hover:text-error island-transition active:scale-95"
            >
              <Trash2 size={13} />
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2">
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
                  backgroundColor: tag.id ?? "var(--color-hover-surface)",
                }}
                className={`h-4 w-4 rounded-full island-transition active:scale-95 ${
                  selected
                    ? "scale-110 ring-2 ring-accent"
                    : "opacity-75 hover:opacity-100"
                }`}
              />
            );
          })}
        </div>

        <input
          type="text"
          value={draftTitle}
          onChange={(e) => {
            const val = e.target.value;
            setDraftTitle(val);
            scheduleAutoSave(editingNoteId, val, draftContent, draftColor);
          }}
          placeholder={t("notes.titlePlaceholder")}
          className="w-full bg-transparent font-display text-base font-semibold outline-none pb-1 placeholder:text-text-muted/55 select-text"
        />

        <textarea
          rows={8}
          value={draftContent}
          onChange={(e) => {
            const val = e.target.value;
            setDraftContent(val);
            scheduleAutoSave(editingNoteId, draftTitle, val, draftColor);
          }}
          placeholder={t("notes.contentPlaceholder")}
          className="w-full bg-transparent text-xs leading-relaxed outline-none resize-none placeholder:text-text-muted/55 select-text"
        />
      </div>
    );
  }

  return (
    <div className="space-y-3 text-sm">
      {/* Üst Arama + Yeni Not Hap Butonu */}
      <div className="flex items-center gap-2">
        <div className="relative flex-1 flex items-center">
          <Search
            size={13}
            className="absolute left-3 text-text-muted/70 pointer-events-none"
          />
          <input
            type="text"
            value={noteSearch}
            onChange={(e) => setNoteSearch(e.target.value)}
            placeholder={t("notes.searchPlaceholder")}
            className="w-full pl-8 pr-7 py-2 rounded-full text-xs bg-[var(--color-card-surface)] outline-none focus:bg-[var(--color-hover-surface)] island-transition placeholder:text-text-muted/65"
          />
          {noteSearch && (
            <button
              type="button"
              onClick={() => setNoteSearch("")}
              className="absolute right-2.5 p-0.5 text-text-muted hover:text-text-main"
            >
              <X size={12} />
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={() => void handleCreateNewNote()}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-medium bg-primary text-on-primary hover:opacity-90 island-transition active:scale-95 shrink-0"
        >
          <Plus size={14} />
          <span>{t("notes.newNote")}</span>
        </button>
      </div>

      {filteredNotes.length === 0 ? (
        <div className="glass-card p-8 text-center text-xs text-text-muted">
          {noteSearch.trim() ? t("notes.emptySearch") : t("notes.empty")}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {filteredNotes.map((note) => (
            <article
              key={note.id}
              onClick={() => void handleOpenNote(note)}
              className="glass-card p-3.5 space-y-1.5 cursor-pointer hover:bg-[var(--color-hover-surface)] island-transition active:scale-[0.98] group"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  {note.colorTag && (
                    <span
                      style={{ backgroundColor: note.colorTag }}
                      className="h-2.5 w-2.5 rounded-full shrink-0"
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
                    title={note.isPinned ? t("notes.unpin") : t("notes.pin")}
                    className={`p-1 rounded-full island-transition active:scale-95 ${
                      note.isPinned
                        ? "text-accent opacity-100"
                        : "text-text-muted opacity-0 group-hover:opacity-100 hover:text-text-main"
                    }`}
                  >
                    <Pin size={12} />
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDeleteNote(note.id)}
                    title={t("notes.delete")}
                    className="p-1 rounded-full text-text-muted opacity-0 group-hover:opacity-100 hover:text-error island-transition active:scale-95"
                  >
                    <X size={12} />
                  </button>
                </div>
              </div>

              {note.content.trim() && (
                <p className="text-[11px] text-text-muted line-clamp-2 break-words leading-relaxed">
                  {note.content}
                </p>
              )}
            </article>
          ))}
        </div>
      )}
    </div>
  );
};
