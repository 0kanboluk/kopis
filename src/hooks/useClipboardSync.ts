import { useEffect, useRef } from "react";
import { listen } from "@tauri-apps/api/event";
import {
  recordCapturedClipboardItem,
  recordCapturedScreenshot,
} from "@/services/db";
import type {
  CapturedClipboardPayload,
  CapturedScreenshotPayload,
} from "@/services/tauri";
import type { AppSettings } from "@/types";

const EVENT_CLIPBOARD_CAPTURED = "kopis://clipboard-captured";
const EVENT_SCREENSHOT_CAPTURED = "kopis://screenshot-captured";

/**
 * Ana çekmece penceresinde (arka planda gizli olsa bile sürekli yaşar)
 * Rust pano dinleyicisi ve ekran görüntüsü servisinden gelen olayları
 * tekil olarak SQLite'a yazar ve sınır politikalarını (50 / 20) uygular.
 */
export function useClipboardSync(
  isPrimaryWindow: boolean,
  settings: AppSettings
) {
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  useEffect(() => {
    if (!isPrimaryWindow) return;

    const unlistenClip = listen<CapturedClipboardPayload>(
      EVENT_CLIPBOARD_CAPTURED,
      (event) => {
        const s = settingsRef.current;
        void recordCapturedClipboardItem(
          event.payload,
          s.clipboardRetention,
          s.clipboardMaxItems
        );
      }
    );

    const unlistenShot = listen<CapturedScreenshotPayload>(
      EVENT_SCREENSHOT_CAPTURED,
      (event) => {
        const s = settingsRef.current;
        void recordCapturedScreenshot(
          event.payload,
          s.clipboardRetention,
          s.screenshotMaxTemp
        );
      }
    );

    return () => {
      void unlistenClip.then((u) => u());
      void unlistenShot.then((u) => u());
    };
  }, [isPrimaryWindow]);
}
