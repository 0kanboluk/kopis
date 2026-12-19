import Database from "@tauri-apps/plugin-sql";
import { emit } from "@tauri-apps/api/event";
import {
  tauriApi,
  type CapturedClipboardPayload,
  type CapturedScreenshotPayload,
} from "@/services/tauri";
import type {
  AppSettings,
  CalendarEvent,
  ClipboardItem,
  ClipboardItemType,
  ClipboardRetention,
  EdgePosition,
  FloatingWindowRecord,
  LanguageCode,
  NoteItem,
  ScreenshotItem,
  ThemeMode,
  WidgetId,
} from "@/types";

export const EVENT_CLIPBOARD_DATA_CHANGED = "kopis://clipboard-data-changed";
export const EVENT_NOTES_DATA_CHANGED = "kopis://notes-data-changed";
export const EVENT_CALENDAR_DATA_CHANGED = "kopis://calendar-data-changed";

export const DEFAULT_SETTINGS: AppSettings = {
  edgePosition: "right",
  theme: "light",
  fullscreenGuard: true,
  clipboardRetention: "24h",
  clipboardMaxItems: 50,
  screenshotMaxTemp: 20,
  autostart: false,
  language: "tr",
  shortcutToggleDrawer: "Alt+Space",
  shortcutScreenshot: "Alt+Shift+S",
  shortcutClipboard: "Alt+Shift+V",
  mascotVisible: true,
};

let dbInstance: Database | null = null;

/**
 * Yerel SQLite bağlantısını tekil (singleton) olarak döndürür.
 * Şema migrasyonu Rust tarafında (001_initial_schema.sql) otomatik uygulanır.
 */
export async function getDb(): Promise<Database> {
  if (!dbInstance) {
    dbInstance = await Database.load("sqlite:kopis.db");
  }
  return dbInstance;
}

interface SettingRow {
  key: string;
  value: string;
}

interface ClipboardRow {
  id: string;
  item_type: ClipboardItemType;
  content: string | null;
  file_path: string | null;
  content_hash: string | null;
  byte_size: number;
  is_pinned: number;
  retention_mode: ClipboardRetention;
  expires_at: string | null;
  created_at: string;
  last_copied_at: string;
}

interface ScreenshotRow {
  id: string;
  file_path: string;
  thumbnail_path: string | null;
  width: number | null;
  height: number | null;
  byte_size: number;
  is_pinned: number;
  retention_mode: ClipboardRetention;
  expires_at: string | null;
  created_at: string;
}

const KEY_MAP: Record<string, keyof AppSettings> = {
  edge_position: "edgePosition",
  theme: "theme",
  fullscreen_guard: "fullscreenGuard",
  clipboard_retention: "clipboardRetention",
  clipboard_max_items: "clipboardMaxItems",
  screenshot_max_temp: "screenshotMaxTemp",
  autostart: "autostart",
  language: "language",
  shortcut_toggle_drawer: "shortcutToggleDrawer",
  shortcut_screenshot: "shortcutScreenshot",
  shortcut_clipboard: "shortcutClipboard",
  mascot_visible: "mascotVisible",
};

const REVERSE_KEY_MAP: Record<keyof AppSettings, string> = {
  edgePosition: "edge_position",
  theme: "theme",
  fullscreenGuard: "fullscreen_guard",
  clipboardRetention: "clipboard_retention",
  clipboardMaxItems: "clipboard_max_items",
  screenshotMaxTemp: "screenshot_max_temp",
  autostart: "autostart",
  language: "language",
  shortcutToggleDrawer: "shortcut_toggle_drawer",
  shortcutScreenshot: "shortcut_screenshot",
  shortcutClipboard: "shortcut_clipboard",
  mascotVisible: "mascot_visible",
};

export function retentionToSqliteModifier(
  retention: ClipboardRetention
): string | null {
  switch (retention) {
    case "1h":
      return "+1 hours";
    case "3h":
      return "+3 hours";
    case "8h":
      return "+8 hours";
    case "12h":
      return "+12 hours";
    case "24h":
      return "+24 hours";
    case "on_shutdown":
      return null;
  }
}

export async function notifyClipboardDataChanged(): Promise<void> {
  try {
    await emit(EVENT_CLIPBOARD_DATA_CHANGED);
  } catch {
    // WebView kapanırken emit hatası yoksayılır
  }
}

export async function loadSettings(): Promise<AppSettings> {
  const db = await getDb();
  const rows = await db.select<SettingRow[]>("SELECT key, value FROM settings");
  const result: AppSettings = { ...DEFAULT_SETTINGS };

  for (const row of rows) {
    const field = KEY_MAP[row.key];
    if (!field) continue;

    switch (field) {
      case "edgePosition":
        result.edgePosition = row.value as EdgePosition;
        break;
      case "theme":
        result.theme = row.value as ThemeMode;
        break;
      case "language":
        result.language = row.value as LanguageCode;
        break;
      case "clipboardRetention":
        result.clipboardRetention = row.value as ClipboardRetention;
        break;
      case "fullscreenGuard":
        result.fullscreenGuard = row.value === "true";
        break;
      case "autostart":
        result.autostart = row.value === "true";
        break;
      case "mascotVisible":
        result.mascotVisible = row.value === "true";
        break;
      case "clipboardMaxItems":
        result.clipboardMaxItems = Number(row.value) || 50;
        break;
      case "screenshotMaxTemp":
        result.screenshotMaxTemp = Number(row.value) || 20;
        break;
      case "shortcutToggleDrawer":
        result.shortcutToggleDrawer = row.value;
        break;
      case "shortcutScreenshot":
        result.shortcutScreenshot = row.value;
        break;
      case "shortcutClipboard":
        result.shortcutClipboard = row.value;
        break;
    }
  }

  return result;
}

export async function saveSetting<K extends keyof AppSettings>(
  key: K,
  value: AppSettings[K]
): Promise<void> {
  const db = await getDb();
  const dbKey = REVERSE_KEY_MAP[key];
  const serialized = typeof value === "boolean" ? String(value) : String(value);

  await db.execute(
    `INSERT INTO settings (key, value, updated_at)
     VALUES ($1, $2, datetime('now'))
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')`,
    [dbKey, serialized]
  );

  // Temizleme süresi değiştirildiğinde mevcut geçici öğelerin süre politikasını da güncelle
  if (key === "clipboardRetention") {
    await applyRetentionPolicyToTempItems(value as ClipboardRetention);
  }
}

export async function applyRetentionPolicyToTempItems(
  retention: ClipboardRetention
): Promise<void> {
  const db = await getDb();
  const modifier = retentionToSqliteModifier(retention);

  if (modifier === null) {
    await db.execute(
      `UPDATE clipboard_items
       SET retention_mode = 'on_shutdown', expires_at = NULL
       WHERE is_pinned = 0`
    );
    await db.execute(
      `UPDATE screenshots
       SET retention_mode = 'on_shutdown', expires_at = NULL
       WHERE is_pinned = 0`
    );
  } else {
    await db.execute(
      `UPDATE clipboard_items
       SET retention_mode = $1, expires_at = datetime(created_at, $2)
       WHERE is_pinned = 0`,
      [retention, modifier]
    );
    await db.execute(
      `UPDATE screenshots
       SET retention_mode = $1, expires_at = datetime(created_at, $2)
       WHERE is_pinned = 0`,
      [retention, modifier]
    );
  }

  await runClipboardCleanup("manual", retention);
  await notifyClipboardDataChanged();
}

/**
 * Kalıcı olmayan (is_pinned = 0) pano ve ekran görüntüsü kayıtlarını hem SQLite'dan
 * hem diskten temizler.
 * - `reason === 'startup'` veya `'shutdown'` iken `clipboard_retention = 'on_shutdown'`
 *   olan tüm geçici öğeler silinir (beklenmedik kapanmalardan sonra açılışta da garanti).
 * - Her durumda süresi dolmuş (`expires_at <= datetime('now')`) geçici öğeler temizlenir.
 */
export async function runClipboardCleanup(
  reason: "startup" | "shutdown" | "scheduled" | "manual",
  retentionMode: ClipboardRetention
): Promise<number> {
  const db = await getDb();
  const isLifecycleBoundary = reason === "startup" || reason === "shutdown";
  const filesToDelete: string[] = [];
  let deleted = 0;

  if (isLifecycleBoundary && retentionMode === "on_shutdown") {
    const clipFiles = await db.select<{ file_path: string | null }[]>(
      `SELECT file_path FROM clipboard_items WHERE is_pinned = 0 AND file_path IS NOT NULL`
    );
    const shotFiles = await db.select<
      { file_path: string; thumbnail_path: string | null }[]
    >(`SELECT file_path, thumbnail_path FROM screenshots WHERE is_pinned = 0`);

    for (const r of clipFiles) {
      if (r.file_path) filesToDelete.push(r.file_path);
    }
    for (const s of shotFiles) {
      if (s.file_path) filesToDelete.push(s.file_path);
      if (s.thumbnail_path) filesToDelete.push(s.thumbnail_path);
    }

    const resClip = await db.execute(
      `DELETE FROM clipboard_items WHERE is_pinned = 0`
    );
    const resShots = await db.execute(
      `DELETE FROM screenshots WHERE is_pinned = 0`
    );
    deleted += (resClip.rowsAffected ?? 0) + (resShots.rowsAffected ?? 0);
  } else {
    const boundaryFlag = isLifecycleBoundary ? "true" : "false";

    const clipFiles = await db.select<{ file_path: string | null }[]>(
      `SELECT file_path FROM clipboard_items
       WHERE is_pinned = 0
         AND file_path IS NOT NULL
         AND (
           (expires_at IS NOT NULL AND expires_at <= datetime('now'))
           OR ($1 = 'true' AND retention_mode = 'on_shutdown')
         )`,
      [boundaryFlag]
    );
    const shotFiles = await db.select<
      { file_path: string; thumbnail_path: string | null }[]
    >(
      `SELECT file_path, thumbnail_path FROM screenshots
       WHERE is_pinned = 0
         AND (
           (expires_at IS NOT NULL AND expires_at <= datetime('now'))
           OR ($1 = 'true' AND retention_mode = 'on_shutdown')
         )`,
      [boundaryFlag]
    );

    for (const r of clipFiles) {
      if (r.file_path) filesToDelete.push(r.file_path);
    }
    for (const s of shotFiles) {
      if (s.file_path) filesToDelete.push(s.file_path);
      if (s.thumbnail_path) filesToDelete.push(s.thumbnail_path);
    }

    const resClip = await db.execute(
      `DELETE FROM clipboard_items
       WHERE is_pinned = 0
         AND (
           (expires_at IS NOT NULL AND expires_at <= datetime('now'))
           OR ($1 = 'true' AND retention_mode = 'on_shutdown')
         )`,
      [boundaryFlag]
    );
    const resShots = await db.execute(
      `DELETE FROM screenshots
       WHERE is_pinned = 0
         AND (
           (expires_at IS NOT NULL AND expires_at <= datetime('now'))
           OR ($1 = 'true' AND retention_mode = 'on_shutdown')
         )`,
      [boundaryFlag]
    );
    deleted += (resClip.rowsAffected ?? 0) + (resShots.rowsAffected ?? 0);
  }

  if (filesToDelete.length > 0) {
    try {
      await tauriApi.deleteStorageFiles(filesToDelete);
    } catch (err) {
      console.warn("Geçici dosyalar silinirken uyarı:", err);
    }
  }

  if (deleted > 0) {
    await notifyClipboardDataChanged();
  }

  return deleted;
}

// ============================================================
// Pano & Ekran Görüntüsü Veritabanı İşlemleri (Milestone 2)
// ============================================================

function mapClipboardRow(row: ClipboardRow): ClipboardItem {
  return {
    id: row.id,
    itemType: row.item_type,
    content: row.content,
    filePath: row.file_path,
    contentHash: row.content_hash,
    byteSize: row.byte_size,
    isPinned: row.is_pinned === 1,
    retentionMode: row.retention_mode,
    expiresAt: row.expires_at,
    createdAt: row.created_at,
    lastCopiedAt: row.last_copied_at,
  };
}

function mapScreenshotRow(row: ScreenshotRow): ScreenshotItem {
  return {
    id: row.id,
    filePath: row.file_path,
    thumbnailPath: row.thumbnail_path,
    width: row.width,
    height: row.height,
    byteSize: row.byte_size,
    isPinned: row.is_pinned === 1,
    retentionMode: row.retention_mode,
    expiresAt: row.expires_at,
    createdAt: row.created_at,
  };
}

export async function listClipboardItems(): Promise<ClipboardItem[]> {
  const db = await getDb();
  const rows = await db.select<ClipboardRow[]>(
    `SELECT id, item_type, content, file_path, content_hash, byte_size,
            is_pinned, retention_mode, expires_at, created_at, last_copied_at
     FROM clipboard_items
     ORDER BY is_pinned DESC, last_copied_at DESC, created_at DESC`
  );
  return rows.map(mapClipboardRow);
}

export async function listScreenshots(): Promise<ScreenshotItem[]> {
  const db = await getDb();
  const rows = await db.select<ScreenshotRow[]>(
    `SELECT id, file_path, thumbnail_path, width, height, byte_size,
            is_pinned, retention_mode, expires_at, created_at
     FROM screenshots
     ORDER BY is_pinned DESC, created_at DESC`
  );
  return rows.map(mapScreenshotRow);
}

/**
 * Rust pano dinleyicisinden yakalanan öğeyi kaydeder, aynı içerik zaten varsa mükerrer
 * satır açmadan zaman damgasını günceller ve `maxItems` (varsayılan 50) sınırını
 * yalnızca `is_pinned = 0` öğeler üzerinde uygular.
 */
export async function recordCapturedClipboardItem(
  payload: CapturedClipboardPayload,
  retention: ClipboardRetention,
  maxItems = 50
): Promise<void> {
  const db = await getDb();
  const modifier = retentionToSqliteModifier(retention);

  const existing = await db.select<
    { id: string; is_pinned: number; file_path: string | null }[]
  >(
    `SELECT id, is_pinned, file_path
     FROM clipboard_items
     WHERE content_hash = $1
     LIMIT 1`,
    [payload.contentHash]
  );

  if (existing.length > 0) {
    const row = existing[0];
    if (payload.filePath && payload.filePath !== row.file_path) {
      void tauriApi.deleteStorageFiles([payload.filePath]);
    }

    if (row.is_pinned === 1) {
      await db.execute(
        `UPDATE clipboard_items
         SET last_copied_at = datetime('now')
         WHERE id = $1`,
        [row.id]
      );
    } else if (modifier === null) {
      await db.execute(
        `UPDATE clipboard_items
         SET last_copied_at = datetime('now'),
             retention_mode = 'on_shutdown',
             expires_at = NULL
         WHERE id = $1`,
        [row.id]
      );
    } else {
      await db.execute(
        `UPDATE clipboard_items
         SET last_copied_at = datetime('now'),
             retention_mode = $1,
             expires_at = datetime('now', $2)
         WHERE id = $3`,
        [retention, modifier, row.id]
      );
    }

    await notifyClipboardDataChanged();
    return;
  }

  if (modifier === null) {
    await db.execute(
      `INSERT INTO clipboard_items
       (id, item_type, content, file_path, content_hash, byte_size, is_pinned, retention_mode, expires_at, created_at, last_copied_at)
       VALUES ($1, $2, $3, $4, $5, $6, 0, 'on_shutdown', NULL, datetime('now'), datetime('now'))`,
      [
        payload.id,
        payload.itemType,
        payload.content,
        payload.filePath,
        payload.contentHash,
        payload.byteSize,
      ]
    );
  } else {
    await db.execute(
      `INSERT INTO clipboard_items
       (id, item_type, content, file_path, content_hash, byte_size, is_pinned, retention_mode, expires_at, created_at, last_copied_at)
       VALUES ($1, $2, $3, $4, $5, $6, 0, $7, datetime('now', $8), datetime('now'), datetime('now'))`,
      [
        payload.id,
        payload.itemType,
        payload.content,
        payload.filePath,
        payload.contentHash,
        payload.byteSize,
        retention,
        modifier,
      ]
    );
  }

  // Maksimum geçici pano öğesi sınırı (varsayılan 50) — is_pinned = 1 olanlara dokunulmaz
  const overflow = await db.select<{ id: string; file_path: string | null }[]>(
    `SELECT id, file_path
     FROM clipboard_items
     WHERE is_pinned = 0
     ORDER BY last_copied_at DESC, created_at DESC, rowid DESC
     LIMIT -1 OFFSET $1`,
    [maxItems]
  );

  if (overflow.length > 0) {
    const overflowFiles: string[] = [];
    for (const item of overflow) {
      await db.execute(`DELETE FROM clipboard_items WHERE id = $1`, [item.id]);
      if (item.file_path) overflowFiles.push(item.file_path);
    }
    if (overflowFiles.length > 0) {
      void tauriApi.deleteStorageFiles(overflowFiles);
    }
  }

  await notifyClipboardDataChanged();
}

/**
 * Alınan ekran görüntüsünü kaydeder ve `maxTemp` (varsayılan 20) sınırını aşan
 * en eski `is_pinned = 0` ekran görüntülerini hem veritabanından hem diskten temizler.
 */
export async function recordCapturedScreenshot(
  payload: CapturedScreenshotPayload,
  retention: ClipboardRetention,
  maxTemp = 20
): Promise<void> {
  const db = await getDb();
  const modifier = retentionToSqliteModifier(retention);

  if (modifier === null) {
    await db.execute(
      `INSERT INTO screenshots
       (id, file_path, thumbnail_path, width, height, byte_size, is_pinned, retention_mode, expires_at, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, 0, 'on_shutdown', NULL, datetime('now'))`,
      [
        payload.id,
        payload.filePath,
        payload.thumbnailPath,
        payload.width,
        payload.height,
        payload.byteSize,
      ]
    );
  } else {
    await db.execute(
      `INSERT INTO screenshots
       (id, file_path, thumbnail_path, width, height, byte_size, is_pinned, retention_mode, expires_at, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, 0, $7, datetime('now', $8), datetime('now'))`,
      [
        payload.id,
        payload.filePath,
        payload.thumbnailPath,
        payload.width,
        payload.height,
        payload.byteSize,
        retention,
        modifier,
      ]
    );
  }

  // Maksimum geçici ekran görüntüsü sınırı (varsayılan 20) — kalıcı olanlara dokunulmaz
  const overflow = await db.select<
    { id: string; file_path: string; thumbnail_path: string | null }[]
  >(
    `SELECT id, file_path, thumbnail_path
     FROM screenshots
     WHERE is_pinned = 0
     ORDER BY created_at DESC, rowid DESC
     LIMIT -1 OFFSET $1`,
    [maxTemp]
  );

  if (overflow.length > 0) {
    const overflowFiles: string[] = [];
    for (const shot of overflow) {
      await db.execute(`DELETE FROM screenshots WHERE id = $1`, [shot.id]);
      if (shot.file_path) overflowFiles.push(shot.file_path);
      if (shot.thumbnail_path) overflowFiles.push(shot.thumbnail_path);
    }
    if (overflowFiles.length > 0) {
      void tauriApi.deleteStorageFiles(overflowFiles);
    }
  }

  await notifyClipboardDataChanged();
}

export async function toggleClipboardItemPin(
  item: ClipboardItem,
  currentRetention: ClipboardRetention
): Promise<void> {
  const db = await getDb();
  const nextPinned = !item.isPinned;
  let nextFilePath = item.filePath;

  if (item.filePath) {
    const relocated = await tauriApi.setMediaFilePinned(
      item.filePath,
      null,
      "clipboard",
      nextPinned
    );
    nextFilePath = relocated.filePath;
  }

  if (nextPinned) {
    await db.execute(
      `UPDATE clipboard_items
       SET is_pinned = 1, expires_at = NULL, file_path = $1
       WHERE id = $2`,
      [nextFilePath, item.id]
    );
  } else {
    const modifier = retentionToSqliteModifier(currentRetention);
    if (modifier === null) {
      await db.execute(
        `UPDATE clipboard_items
         SET is_pinned = 0, retention_mode = 'on_shutdown', expires_at = NULL, file_path = $1
         WHERE id = $2`,
        [nextFilePath, item.id]
      );
    } else {
      await db.execute(
        `UPDATE clipboard_items
         SET is_pinned = 0, retention_mode = $1, expires_at = datetime('now', $2), file_path = $3
         WHERE id = $4`,
        [currentRetention, modifier, nextFilePath, item.id]
      );
    }
  }

  await notifyClipboardDataChanged();
}

export async function toggleScreenshotPin(
  shot: ScreenshotItem,
  currentRetention: ClipboardRetention
): Promise<void> {
  const db = await getDb();
  const nextPinned = !shot.isPinned;

  const relocated = await tauriApi.setMediaFilePinned(
    shot.filePath,
    shot.thumbnailPath,
    "screenshots",
    nextPinned
  );

  if (nextPinned) {
    await db.execute(
      `UPDATE screenshots
       SET is_pinned = 1, expires_at = NULL, file_path = $1, thumbnail_path = $2
       WHERE id = $3`,
      [relocated.filePath, relocated.thumbnailPath, shot.id]
    );
  } else {
    const modifier = retentionToSqliteModifier(currentRetention);
    if (modifier === null) {
      await db.execute(
        `UPDATE screenshots
         SET is_pinned = 0, retention_mode = 'on_shutdown', expires_at = NULL, file_path = $1, thumbnail_path = $2
         WHERE id = $3`,
        [relocated.filePath, relocated.thumbnailPath, shot.id]
      );
    } else {
      await db.execute(
        `UPDATE screenshots
         SET is_pinned = 0, retention_mode = $1, expires_at = datetime('now', $2), file_path = $3, thumbnail_path = $4
         WHERE id = $5`,
        [
          currentRetention,
          modifier,
          relocated.filePath,
          relocated.thumbnailPath,
          shot.id,
        ]
      );
    }
  }

  await notifyClipboardDataChanged();
}

export async function deleteClipboardItem(item: ClipboardItem): Promise<void> {
  const db = await getDb();
  await db.execute(`DELETE FROM clipboard_items WHERE id = $1`, [item.id]);
  if (item.filePath) {
    try {
      await tauriApi.deleteStorageFiles([item.filePath]);
    } catch (err) {
      console.warn("Pano görseli silinemedi:", err);
    }
  }
  await notifyClipboardDataChanged();
}

export async function deleteScreenshotItem(shot: ScreenshotItem): Promise<void> {
  const db = await getDb();
  await db.execute(`DELETE FROM screenshots WHERE id = $1`, [shot.id]);
  const paths = [shot.filePath];
  if (shot.thumbnailPath) paths.push(shot.thumbnailPath);
  try {
    await tauriApi.deleteStorageFiles(paths);
  } catch (err) {
    console.warn("Ekran görüntüsü dosyası silinemedi:", err);
  }
  await notifyClipboardDataChanged();
}

// ============================================================
// Hızlı Notlar & Hatırlatıcılı Mini Takvim İşlemleri (Milestone 3)
// ============================================================

interface NoteRow {
  id: string;
  title: string;
  content: string;
  color_tag: string | null;
  is_pinned: number;
  created_at: string;
  updated_at: string;
}

interface CalendarEventRow {
  id: string;
  title: string;
  description: string;
  event_date: string;
  event_time: string | null;
  remind_at: string | null;
  is_notified: number;
  is_completed: number;
  created_at: string;
  updated_at: string;
}

function generateLocalId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
}

async function notifyNotesChanged(): Promise<void> {
  try {
    await emit(EVENT_NOTES_DATA_CHANGED);
  } catch {
    // WebView kapanırken yoksay
  }
}

async function notifyCalendarChanged(): Promise<void> {
  try {
    await emit(EVENT_CALENDAR_DATA_CHANGED);
  } catch {
    // WebView kapanırken yoksay
  }
}

function mapNoteRow(row: NoteRow): NoteItem {
  return {
    id: row.id,
    title: row.title,
    content: row.content,
    colorTag: row.color_tag,
    isPinned: row.is_pinned === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapCalendarRow(row: CalendarEventRow): CalendarEvent {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    eventDate: row.event_date,
    eventTime: row.event_time,
    remindAt: row.remind_at,
    isNotified: row.is_notified === 1,
    isCompleted: row.is_completed === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function listNotes(): Promise<NoteItem[]> {
  const db = await getDb();
  const rows = await db.select<NoteRow[]>(
    `SELECT id, title, content, color_tag, is_pinned, created_at, updated_at
     FROM notes
     ORDER BY is_pinned DESC, updated_at DESC, created_at DESC`
  );
  return rows.map(mapNoteRow);
}

export async function createNote(
  initialTitle = "",
  initialContent = "",
  colorTag: string | null = null
): Promise<NoteItem> {
  const db = await getDb();
  const id = generateLocalId();
  await db.execute(
    `INSERT INTO notes (id, title, content, color_tag, is_pinned, created_at, updated_at)
     VALUES ($1, $2, $3, $4, 0, datetime('now'), datetime('now'))`,
    [id, initialTitle, initialContent, colorTag]
  );
  await notifyNotesChanged();

  const rows = await db.select<NoteRow[]>(
    `SELECT id, title, content, color_tag, is_pinned, created_at, updated_at
     FROM notes WHERE id = $1`,
    [id]
  );
  return rows[0]
    ? mapNoteRow(rows[0])
    : {
        id,
        title: initialTitle,
        content: initialContent,
        colorTag,
        isPinned: false,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
}

export async function updateNote(
  id: string,
  fields: { title: string; content: string; colorTag?: string | null }
): Promise<void> {
  const db = await getDb();
  await db.execute(
    `UPDATE notes
     SET title = $1,
         content = $2,
         color_tag = $3,
         updated_at = datetime('now')
     WHERE id = $4`,
    [fields.title, fields.content, fields.colorTag ?? null, id]
  );
  await notifyNotesChanged();
}

export async function toggleNotePin(note: NoteItem): Promise<void> {
  const db = await getDb();
  const next = note.isPinned ? 0 : 1;
  await db.execute(
    `UPDATE notes SET is_pinned = $1, updated_at = datetime('now') WHERE id = $2`,
    [next, note.id]
  );
  await notifyNotesChanged();
}

export async function deleteNote(id: string): Promise<void> {
  const db = await getDb();
  await db.execute(`DELETE FROM notes WHERE id = $1`, [id]);
  await notifyNotesChanged();
}

/**
 * Yerel tarih (YYYY-MM-DD) ve saat (HH:MM) bilgisinden ISO-8601 UTC zaman damgası üretir.
 */
export function buildRemindAtIso(
  eventDate: string,
  eventTime: string | null
): string | null {
  const trimmedTime = eventTime?.trim() ?? "";
  if (!trimmedTime) return null;
  const dt = new Date(`${eventDate}T${trimmedTime}:00`);
  if (Number.isNaN(dt.getTime())) return null;
  return dt.toISOString();
}

export async function listCalendarEvents(
  monthPrefix?: string
): Promise<CalendarEvent[]> {
  const db = await getDb();
  if (monthPrefix) {
    const rows = await db.select<CalendarEventRow[]>(
      `SELECT id, title, description, event_date, event_time, remind_at,
              is_notified, is_completed, created_at, updated_at
       FROM calendar_events
       WHERE event_date LIKE $1
       ORDER BY event_date ASC, COALESCE(event_time, '99:99') ASC, created_at ASC`,
      [`${monthPrefix}%`]
    );
    return rows.map(mapCalendarRow);
  }

  const rows = await db.select<CalendarEventRow[]>(
    `SELECT id, title, description, event_date, event_time, remind_at,
            is_notified, is_completed, created_at, updated_at
     FROM calendar_events
     ORDER BY event_date ASC, COALESCE(event_time, '99:99') ASC, created_at ASC`
  );
  return rows.map(mapCalendarRow);
}

export async function createCalendarEvent(input: {
  title: string;
  description: string;
  eventDate: string;
  eventTime: string | null;
}): Promise<void> {
  const db = await getDb();
  const id = generateLocalId();
  const cleanTime = input.eventTime?.trim() ? input.eventTime.trim() : null;
  const remindAt = buildRemindAtIso(input.eventDate, cleanTime);

  await db.execute(
    `INSERT INTO calendar_events
     (id, title, description, event_date, event_time, remind_at, is_notified, is_completed, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, 0, 0, datetime('now'), datetime('now'))`,
    [
      id,
      input.title.trim(),
      input.description.trim(),
      input.eventDate,
      cleanTime,
      remindAt,
    ]
  );
  await notifyCalendarChanged();
}

export async function updateCalendarEvent(
  id: string,
  input: {
    title: string;
    description: string;
    eventDate: string;
    eventTime: string | null;
  }
): Promise<void> {
  const db = await getDb();
  const cleanTime = input.eventTime?.trim() ? input.eventTime.trim() : null;
  const remindAt = buildRemindAtIso(input.eventDate, cleanTime);
  // Yeni hatırlatma zamanı gelecekteyse bildirimi sıfırla
  const resetNotified =
    remindAt !== null && Date.parse(remindAt) > Date.now() ? 0 : 1;

  await db.execute(
    `UPDATE calendar_events
     SET title = $1,
         description = $2,
         event_date = $3,
         event_time = $4,
         remind_at = $5,
         is_notified = CASE WHEN $5 IS NULL THEN is_notified ELSE $6 END,
         updated_at = datetime('now')
     WHERE id = $7`,
    [
      input.title.trim(),
      input.description.trim(),
      input.eventDate,
      cleanTime,
      remindAt,
      resetNotified,
      id,
    ]
  );
  await notifyCalendarChanged();
}

export async function toggleCalendarEventCompleted(
  event: CalendarEvent
): Promise<void> {
  const db = await getDb();
  const next = event.isCompleted ? 0 : 1;
  await db.execute(
    `UPDATE calendar_events
     SET is_completed = $1, updated_at = datetime('now')
     WHERE id = $2`,
    [next, event.id]
  );
  await notifyCalendarChanged();
}

export async function deleteCalendarEvent(id: string): Promise<void> {
  const db = await getDb();
  await db.execute(`DELETE FROM calendar_events WHERE id = $1`, [id]);
  await notifyCalendarChanged();
}

export async function listDueCalendarReminders(
  nowIso: string
): Promise<CalendarEvent[]> {
  const db = await getDb();
  const rows = await db.select<CalendarEventRow[]>(
    `SELECT id, title, description, event_date, event_time, remind_at,
            is_notified, is_completed, created_at, updated_at
     FROM calendar_events
     WHERE is_notified = 0
       AND is_completed = 0
       AND remind_at IS NOT NULL
       AND remind_at <= $1
     ORDER BY remind_at ASC`,
    [nowIso]
  );
  return rows.map(mapCalendarRow);
}

export async function markCalendarEventNotified(id: string): Promise<void> {
  const db = await getDb();
  await db.execute(
    `UPDATE calendar_events
     SET is_notified = 1, updated_at = datetime('now')
     WHERE id = $1`,
    [id]
  );
  await notifyCalendarChanged();
}

/**
 * Hatırlatıcıyı belirtilen dakika kadar (varsayılan 5 dk) erteler ve yeniden bildirim bekler.
 */
export async function snoozeCalendarEvent(
  id: string,
  minutes = 5
): Promise<void> {
  const db = await getDb();
  const target = new Date(Date.now() + minutes * 60_000);
  const y = target.getFullYear();
  const m = String(target.getMonth() + 1).padStart(2, "0");
  const d = String(target.getDate()).padStart(2, "0");
  const hh = String(target.getHours()).padStart(2, "0");
  const mm = String(target.getMinutes()).padStart(2, "0");

  await db.execute(
    `UPDATE calendar_events
     SET event_date = $1,
         event_time = $2,
         remind_at = $3,
         is_notified = 0,
         updated_at = datetime('now')
     WHERE id = $4`,
    [`${y}-${m}-${d}`, `${hh}:${mm}`, target.toISOString(), id]
  );
  await notifyCalendarChanged();
}

// ============================================================
// Mini Yüzen Widget (Tear-off Card Window) Konum & Durum Kalıcılığı
// ============================================================

interface FloatingWindowRow {
  module_id: WidgetId;
  pos_x: number | null;
  pos_y: number | null;
  width: number | null;
  height: number | null;
  is_open: number;
  always_on_top?: number;
}

function mapFloatingRow(row: FloatingWindowRow): FloatingWindowRecord {
  return {
    moduleId: row.module_id,
    posX: row.pos_x,
    posY: row.pos_y,
    width: row.width,
    height: row.height,
    isOpen: row.is_open === 1,
    alwaysOnTop: (row.always_on_top ?? 1) === 1,
  };
}

export async function getFloatingWindowState(
  moduleId: WidgetId
): Promise<FloatingWindowRecord | null> {
  const db = await getDb();
  const rows = await db.select<FloatingWindowRow[]>(
    `SELECT module_id, pos_x, pos_y, width, height, is_open, always_on_top
     FROM floating_windows
     WHERE module_id = $1
     LIMIT 1`,
    [moduleId]
  );
  return rows[0] ? mapFloatingRow(rows[0]) : null;
}

export async function listOpenFloatingWindows(): Promise<
  FloatingWindowRecord[]
> {
  const db = await getDb();
  const rows = await db.select<FloatingWindowRow[]>(
    `SELECT module_id, pos_x, pos_y, width, height, is_open, always_on_top
     FROM floating_windows
     WHERE is_open = 1
       AND module_id IN ('media', 'mascot', 'calendar', 'notes', 'clipboard', 'tools', 'system', 'settings')`
  );
  return rows.map(mapFloatingRow);
}

/**
 * Kalıcı (is_pinned = 1) olanlara dokunmadan tüm geçici pano öğelerini ve geçici ekran
 * görüntülerini hem veritabanından hem diskten anında temizler ("Temizle" butonu).
 */
export async function clearAllUnpinnedClipboardItems(): Promise<number> {
  const db = await getDb();
  const filesToDelete: string[] = [];

  const clipFiles = await db.select<{ file_path: string | null }[]>(
    `SELECT file_path FROM clipboard_items WHERE is_pinned = 0 AND file_path IS NOT NULL`
  );
  const shotFiles = await db.select<
    { file_path: string; thumbnail_path: string | null }[]
  >(`SELECT file_path, thumbnail_path FROM screenshots WHERE is_pinned = 0`);

  for (const r of clipFiles) {
    if (r.file_path) filesToDelete.push(r.file_path);
  }
  for (const s of shotFiles) {
    if (s.file_path) filesToDelete.push(s.file_path);
    if (s.thumbnail_path) filesToDelete.push(s.thumbnail_path);
  }

  const resClip = await db.execute(
    `DELETE FROM clipboard_items WHERE is_pinned = 0`
  );
  const resShots = await db.execute(
    `DELETE FROM screenshots WHERE is_pinned = 0`
  );
  const deleted = (resClip.rowsAffected ?? 0) + (resShots.rowsAffected ?? 0);

  if (filesToDelete.length > 0) {
    try {
      await tauriApi.deleteStorageFiles(filesToDelete);
    } catch (err) {
      console.warn("Geçici dosyalar temizlenirken uyarı:", err);
    }
  }

  await notifyClipboardDataChanged();
  return deleted;
}

export async function upsertFloatingWindowGeometry(params: {
  moduleId: WidgetId;
  posX: number;
  posY: number;
  width: number;
  height: number;
  isOpen?: boolean;
  alwaysOnTop?: boolean;
}): Promise<void> {
  const db = await getDb();
  const openFlag = params.isOpen === undefined ? 1 : params.isOpen ? 1 : 0;
  const aotFlag =
    params.alwaysOnTop === undefined ? 1 : params.alwaysOnTop ? 1 : 0;

  await db.execute(
    `INSERT INTO floating_windows (module_id, pos_x, pos_y, width, height, is_open, always_on_top, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, datetime('now'))
     ON CONFLICT(module_id) DO UPDATE SET
       pos_x = excluded.pos_x,
       pos_y = excluded.pos_y,
       width = excluded.width,
       height = excluded.height,
       is_open = CASE WHEN $8 = 1 THEN excluded.is_open ELSE floating_windows.is_open END,
       always_on_top = CASE WHEN $9 = 1 THEN excluded.always_on_top ELSE floating_windows.always_on_top END,
       updated_at = datetime('now')`,
    [
      params.moduleId,
      params.posX,
      params.posY,
      params.width,
      params.height,
      openFlag,
      aotFlag,
      params.isOpen !== undefined ? 1 : 0,
      params.alwaysOnTop !== undefined ? 1 : 0,
    ]
  );
}

export async function setFloatingWindowOpen(
  moduleId: WidgetId,
  isOpen: boolean
): Promise<void> {
  const db = await getDb();
  await db.execute(
    `INSERT INTO floating_windows (module_id, is_open, always_on_top, updated_at)
     VALUES ($1, $2, 1, datetime('now'))
     ON CONFLICT(module_id) DO UPDATE SET
       is_open = excluded.is_open,
       updated_at = datetime('now')`,
    [moduleId, isOpen ? 1 : 0]
  );
}

export async function setFloatingWindowAlwaysOnTop(
  moduleId: WidgetId,
  alwaysOnTop: boolean
): Promise<void> {
  const db = await getDb();
  await db.execute(
    `INSERT INTO floating_windows (module_id, is_open, always_on_top, updated_at)
     VALUES ($1, 1, $2, datetime('now'))
     ON CONFLICT(module_id) DO UPDATE SET
       always_on_top = excluded.always_on_top,
       updated_at = datetime('now')`,
    [moduleId, alwaysOnTop ? 1 : 0]
  );
}
