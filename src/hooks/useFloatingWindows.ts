import { useCallback, useEffect, useRef } from "react";
import { listen } from "@tauri-apps/api/event";
import {
  getFloatingWindowState,
  listOpenFloatingWindows,
  setFloatingWindowOpen,
  upsertFloatingWindowGeometry,
} from "@/services/db";
import { tauriApi, type FloatingGeometryPayload } from "@/services/tauri";
import type { ModuleId } from "@/types";

const EVENT_FLOATING_GEOMETRY = "kopis://floating-geometry-changed";
const EVENT_FLOATING_CLOSED = "kopis://floating-closed";

/**
 * Yüzen (tear-off) pencerelerin yaşam döngüsünü yönetir:
 * - Uygulama açılışında daha önce açık bırakılan (`is_open = 1`) widget pencerelerini
 *   kaydedilmiş konum ve boyutlarıyla yeniden açar.
 * - Taşıma / yeniden boyutlandırma olaylarını debounce ederek SQLite `floating_windows`
 *   tablosuna yazar.
 */
export function useFloatingWindows(isPrimaryWindow: boolean) {
  const timersRef = useRef<Record<string, number>>({});

  useEffect(() => {
    if (!isPrimaryWindow) return;

    // 1. Açılışta açık kalmış yüzen pencereleri geri yükle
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
            console.warn(`Yüzen pencere geri yüklenemedi (${rec.moduleId}):`, err);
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

    // 3. Kullanıcı pencereyi kapattığında is_open = 0 yap
    const unlistenClosed = listen<ModuleId>(EVENT_FLOATING_CLOSED, (event) => {
      const modId = event.payload;
      const pending = timersRef.current[modId];
      if (pending) {
        window.clearTimeout(pending);
        delete timersRef.current[modId];
      }
      void setFloatingWindowOpen(modId, false);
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
   * Bir sekmeyi çekmeceden koparıp bağımsız yüzen pencere olarak açar.
   * `dropScreenPos` verilmişse ve daha önce kaydedilmiş bir konum yoksa bırakılan noktada açar.
   */
  const tearOffModule = useCallback(
    async (
      moduleId: ModuleId,
      dropScreenPos?: { x: number; y: number }
    ): Promise<void> => {
      const saved = await getFloatingWindowState(moduleId);
      const dpr = window.devicePixelRatio || 1;

      const posX =
        saved?.posX ??
        (dropScreenPos ? Math.round(dropScreenPos.x * dpr) : null);
      const posY =
        saved?.posY ??
        (dropScreenPos ? Math.round(dropScreenPos.y * dpr) : null);

      const applied = await tauriApi.createFloatingWindow({
        moduleId,
        posX,
        posY,
        width: saved?.width ?? null,
        height: saved?.height ?? null,
        alwaysOnTop: saved?.alwaysOnTop ?? true,
      });

      await upsertFloatingWindowGeometry({
        moduleId,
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

  return { tearOffModule };
}
