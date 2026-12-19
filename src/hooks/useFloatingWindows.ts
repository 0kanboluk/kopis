import { useCallback, useEffect, useRef } from "react";
import { listen } from "@tauri-apps/api/event";
import {
  getFloatingWindowState,
  listOpenFloatingWindows,
  setFloatingWindowOpen,
  upsertFloatingWindowGeometry,
} from "@/services/db";
import { tauriApi, type FloatingGeometryPayload } from "@/services/tauri";
import type { WidgetId } from "@/types";

const EVENT_FLOATING_GEOMETRY = "kopis://floating-geometry-changed";
const EVENT_FLOATING_CLOSED = "kopis://floating-closed";

/**
 * Bireysel widget kartlarından (`media`, `system`, `mascot`) koparılan mini yüzen
 * pencerelerin yaşam döngüsünü ve SQLite konum/boyut kalıcılığını yönetir.
 */
export function useFloatingWindows(isPrimaryWindow: boolean) {
  const timersRef = useRef<Record<string, number>>({});

  useEffect(() => {
    if (!isPrimaryWindow) return;

    // 1. Açılışta daha önce açık bırakılan mini widget kartlarını geri yükle
    void listOpenFloatingWindows()
      .then(async (openList) => {
        for (const rec of openList) {
          try {
            await tauriApi.createFloatingWindow({
              moduleId: rec.moduleId,
              posX: rec.posX,
              posY: rec.posY,
              width: rec.width,
              height: rec.height,
              alwaysOnTop: rec.alwaysOnTop,
            });
          } catch (err) {
            console.warn(`Mini widget geri yüklenemedi (${rec.moduleId}):`, err);
          }
        }
      })
      .catch((err) => console.warn("floating_windows okunamadı:", err));

    // 2. Konum / boyut değişimlerini 350ms debounce ile SQLite'a kaydet
    const unlistenGeo = listen<FloatingGeometryPayload>(
      EVENT_FLOATING_GEOMETRY,
      (event) => {
        const p = event.payload;
        const prevTimer = timersRef.current[p.moduleId];
        if (prevTimer) {
          window.clearTimeout(prevTimer);
        }
        timersRef.current[p.moduleId] = window.setTimeout(() => {
          void upsertFloatingWindowGeometry({
            moduleId: p.moduleId,
            posX: p.posX,
            posY: p.posY,
            width: p.width,
            height: p.height,
          });
        }, 350);
      }
    );

    // 3. Kullanıcı mini pencereyi kapattığında is_open = 0 yap
    const unlistenClosed = listen<WidgetId>(EVENT_FLOATING_CLOSED, (event) => {
      const widgetId = event.payload;
      const pending = timersRef.current[widgetId];
      if (pending) {
        window.clearTimeout(pending);
        delete timersRef.current[widgetId];
      }
      void setFloatingWindowOpen(widgetId, false);
    });

    return () => {
      for (const timer of Object.values(timersRef.current)) {
        window.clearTimeout(timer);
      }
      void unlistenGeo.then((u) => u());
      void unlistenClosed.then((u) => u());
    };
  }, [isPrimaryWindow]);

  /**
   * Yalnızca seçilen bireysel widget kartını (`media`, `system`, `mascot`)
   * bağımsız bir mini yüzen pencere olarak açar (ana çekmece yerinde kalır).
   */
  const tearOffWidget = useCallback(
    async (
      widgetId: WidgetId,
      dropScreenPos?: { x: number; y: number }
    ): Promise<void> => {
      const saved = await getFloatingWindowState(widgetId);
      const dpr = window.devicePixelRatio || 1;

      const posX = dropScreenPos
        ? Math.round(dropScreenPos.x * dpr)
        : saved?.posX ?? null;
      const posY = dropScreenPos
        ? Math.round(dropScreenPos.y * dpr)
        : saved?.posY ?? null;

      const applied = await tauriApi.createFloatingWindow({
        moduleId: widgetId,
        posX,
        posY,
        width: saved?.width ?? null,
        height: saved?.height ?? null,
        alwaysOnTop: saved?.alwaysOnTop ?? true,
      });

      await upsertFloatingWindowGeometry({
        moduleId: widgetId,
        posX: applied.posX,
        posY: applied.posY,
        width: applied.width,
        height: applied.height,
        isOpen: true,
        alwaysOnTop: saved?.alwaysOnTop ?? true,
      });
    },
    []
  );

  return { tearOffWidget };
}
