import { invoke } from "@tauri-apps/api/core";
import { emit } from "@tauri-apps/api/event";
import type {
  ClipboardRetention,
  EdgePosition,
  LanguageCode,
  MascotMood,
  MediaState,
  SystemMetrics,
  ThemeMode,
  WidgetId,
} from "@/types";

export const EVENT_MASCOT_MOOD_OVERRIDE = "kopis://mascot-mood-override";

export interface RuntimeSettingsPayload {
  edge_position: EdgePosition;
  theme: ThemeMode;
  language: LanguageCode;
  fullscreen_guard: boolean;
  clipboard_retention: ClipboardRetention;
}

export interface CapturedClipboardPayload {
  id: string;
  itemType: "text" | "link" | "image";
  content: string | null;
  filePath: string | null;
  contentHash: string;
  byteSize: number;
  createdAt: string;
}

export interface CapturedScreenshotPayload {
  id: string;
  filePath: string;
  thumbnailPath: string;
  width: number;
  height: number;
  byteSize: number;
  createdAt: string;
}

export interface RelocatedMediaPaths {
  filePath: string;
  thumbnailPath: string | null;
}

export interface FloatingWindowSpec {
  moduleId: WidgetId;
  posX?: number | null;
  posY?: number | null;
  width?: number | null;
  height?: number | null;
  alwaysOnTop?: boolean;
}

export interface FloatingGeometryPayload {
  moduleId: WidgetId;
  posX: number;
  posY: number;
  width: number;
  height: number;
}

export interface GlobalShortcutsConfig {
  toggleDrawer: string;
  screenshot: string;
  clipboard: string;
}

export interface AppliedShortcutsResult {
  toggleDrawer: string;
  screenshot: string;
  clipboard: string;
  fallbackUsed: boolean;
  warnings: string[];
}

export interface ConversionBatchResult {
  outputPaths: string[];
  primaryPath: string;
  outputDir: string;
  count: number;
}

export const tauriApi = {
  getSystemMetrics: () => invoke<SystemMetrics>("get_system_metrics"),
  toggleDrawer: () => invoke<void>("toggle_drawer"),
  showDrawer: (respectFullscreenGuard: boolean) =>
    invoke<void>("show_drawer", { respectFullscreenGuard }),
  hideDrawer: () => invoke<void>("hide_drawer"),
  scheduleHideDrawer: (delayMs = 280) =>
    invoke<void>("schedule_hide_drawer", { delayMs }),
  cancelScheduledHide: () => invoke<void>("cancel_scheduled_hide"),
  createFloatingWindow: (spec: FloatingWindowSpec) =>
    invoke<FloatingGeometryPayload>("create_floating_window", { spec }),
  closeFloatingWindow: (moduleId: WidgetId) =>
    invoke<void>("close_floating_window", { moduleId }),
  dockFloatingWindow: (moduleId: WidgetId) =>
    invoke<void>("dock_floating_window", { moduleId }),
  showNotificationWindow: (itemCount = 1) =>
    invoke<void>("show_notification_window", { itemCount }),
  hideNotificationWindow: () => invoke<void>("hide_notification_window"),
  setEdgePosition: (position: EdgePosition) =>
    invoke<void>("set_edge_position", { position }),
  syncRuntimeSettings: (settings: RuntimeSettingsPayload) =>
    invoke<void>("sync_runtime_settings", { settings }),
  getRuntimeSettings: () =>
    invoke<RuntimeSettingsPayload>("get_runtime_settings"),
  registerGlobalShortcuts: (config: GlobalShortcutsConfig) =>
    invoke<AppliedShortcutsResult>("register_global_shortcuts", { config }),
  getMediaState: () => invoke<MediaState>("get_media_state"),
  mediaControl: (action: "play_pause" | "next" | "previous") =>
    invoke<void>("media_control", { action }),
  convertImage: (inputPath: string, outputPath: string, targetFormat: string) =>
    invoke<void>("convert_image", { inputPath, outputPath, targetFormat }),
  convertImages: (params: {
    inputPaths: string[];
    targetFormat: "png" | "jpeg" | "webp" | "ico";
    jpegQuality?: number;
    icoMultiSize?: boolean;
    outputDir?: string | null;
  }) => invoke<ConversionBatchResult>("convert_images", params),
  imagesToPdf: (params: {
    inputPaths: string[];
    jpegQuality?: number;
    outputDir?: string | null;
  }) => invoke<ConversionBatchResult>("images_to_pdf", params),
  getPdfPageCount: (inputPath: string) =>
    invoke<number>("get_pdf_page_count", { inputPath }),
  mergePdfs: (params: { inputPaths: string[]; outputDir?: string | null }) =>
    invoke<ConversionBatchResult>("merge_pdfs", params),
  splitPdf: (params: {
    inputPath: string;
    pageRange?: string | null;
    outputDir?: string | null;
  }) => invoke<ConversionBatchResult>("split_pdf", params),
  revealInFolder: (path: string) =>
    invoke<void>("reveal_in_folder", { path }),
  triggerClipboardCleanup: (
    reason: "startup" | "shutdown" | "scheduled" | "manual"
  ) => invoke<boolean>("trigger_clipboard_cleanup", { reason }),
  copyTextToClipboard: (text: string) =>
    invoke<void>("copy_text_to_clipboard", { text }),
  copyImageToClipboard: (filePath: string) =>
    invoke<void>("copy_image_to_clipboard", { filePath }),
  captureScreenshot: () =>
    invoke<CapturedScreenshotPayload>("capture_screenshot"),
  setMediaFilePinned: (
    filePath: string,
    thumbnailPath: string | null,
    category: "screenshots" | "clipboard",
    pinned: boolean
  ) =>
    invoke<RelocatedMediaPaths>("set_media_file_pinned", {
      filePath,
      thumbnailPath,
      category,
      pinned,
    }),
  deleteStorageFiles: (paths: string[]) =>
    invoke<number>("delete_storage_files", { paths }),
  readImagePreview: (filePath: string) =>
    invoke<string>("read_image_preview", { filePath }),
  broadcastMascotMood: (mood: MascotMood | null) =>
    emit(EVENT_MASCOT_MOOD_OVERRIDE, mood),
};
