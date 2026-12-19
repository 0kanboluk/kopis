export type EdgePosition = "top" | "right" | "left";
export type ThemeMode = "light" | "dark";
export type LanguageCode = "tr" | "en";

export type ClipboardRetention =
  | "1h"
  | "3h"
  | "8h"
  | "12h"
  | "24h"
  | "on_shutdown";

export type ModuleId =
  | "media"
  | "mascot"
  | "calendar"
  | "notes"
  | "clipboard"
  | "tools"
  | "system"
  | "settings";

export type WidgetId = ModuleId;

export type MascotMood =
  | "idle"
  | "hover"
  | "notification"
  | "working"
  | "sleep"
  | "success";

export interface AppSettings {
  edgePosition: EdgePosition;
  theme: ThemeMode;
  fullscreenGuard: boolean;
  clipboardRetention: ClipboardRetention;
  clipboardMaxItems: number;
  screenshotMaxTemp: number;
  autostart: boolean;
  language: LanguageCode;
  shortcutToggleDrawer: string;
  shortcutScreenshot: string;
  shortcutClipboard: string;
  mascotVisible: boolean;
}

export type ClipboardItemType = "text" | "link" | "image";

export interface ClipboardItem {
  id: string;
  itemType: ClipboardItemType;
  content: string | null;
  filePath: string | null;
  contentHash: string | null;
  byteSize: number;
  isPinned: boolean;
  retentionMode: ClipboardRetention;
  expiresAt: string | null;
  createdAt: string;
  lastCopiedAt: string;
}

export interface ScreenshotItem {
  id: string;
  filePath: string;
  thumbnailPath: string | null;
  width: number | null;
  height: number | null;
  byteSize: number;
  isPinned: boolean;
  retentionMode: ClipboardRetention;
  expiresAt: string | null;
  createdAt: string;
}

export interface NoteItem {
  id: string;
  title: string;
  content: string;
  colorTag: string | null;
  isPinned: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CalendarEvent {
  id: string;
  title: string;
  description: string;
  eventDate: string; // YYYY-MM-DD
  eventTime: string | null; // HH:MM
  remindAt: string | null; // ISO-8601 UTC
  isNotified: boolean;
  isCompleted: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SystemMetrics {
  cpuUsage: number;
  ramUsedMb: number;
  ramTotalMb: number;
  ramUsagePercent: number;
  networkRxKbps: number;
  networkTxKbps: number;
}

export interface MediaState {
  title: string;
  artist: string;
  album: string;
  isPlaying: boolean;
  hasActiveSession: boolean;
}

export interface FloatingWindowRecord {
  moduleId: WidgetId;
  posX: number | null;
  posY: number | null;
  width: number | null;
  height: number | null;
  isOpen: boolean;
  alwaysOnTop: boolean;
}
