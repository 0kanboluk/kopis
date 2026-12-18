import { useCallback, useEffect, useRef, useState } from "react";
import { emit, listen } from "@tauri-apps/api/event";
import {
  disable as disableAutostart,
  enable as enableAutostart,
} from "@tauri-apps/plugin-autostart";
import i18n from "@/i18n";
import {
  DEFAULT_SETTINGS,
  loadSettings,
  runClipboardCleanup,
  saveSetting,
} from "@/services/db";
import {
  tauriApi,
  type GlobalShortcutsConfig,
  type RuntimeSettingsPayload,
} from "@/services/tauri";
import type { AppSettings } from "@/types";

const EVENT_SETTINGS_UPDATED = "kopis://settings-updated";
const EVENT_SHORTCUTS_SYNC = "kopis://shortcuts-synced";
const EVENT_RUN_CLEANUP = "kopis://run-clipboard-cleanup";

export type ShortcutSettingKey =
  | "shortcutToggleDrawer"
  | "shortcutScreenshot"
  | "shortcutClipboard";

function toRuntimePayload(s: AppSettings): RuntimeSettingsPayload {
  return {
    edge_position: s.edgePosition,
    theme: s.theme,
    language: s.language,
    fullscreen_guard: s.fullscreenGuard,
    clipboard_retention: s.clipboardRetention,
  };
}

function toShortcutsConfig(s: AppSettings): GlobalShortcutsConfig {
  return {
    toggleDrawer: s.shortcutToggleDrawer,
    screenshot: s.shortcutScreenshot,
    clipboard: s.shortcutClipboard,
  };
}

/**
 * Tekil ayar state'i:
 * - Açılışta SQLite'dan ayarları okur, Rust pencere yöneticisi ve global kısayollarla senkronlar.
 * - Açılışta `runClipboardCleanup('startup', ...)` çalıştırır (beklenmedik kapanmalara karşı).
 * - Tray veya diğer pencerelerden gelen değişiklikleri anında yansıtır.
 */
export function useSettings(isPrimaryWindow: boolean) {
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [loaded, setLoaded] = useState(false);
  const settingsRef = useRef<AppSettings>(DEFAULT_SETTINGS);
  settingsRef.current = settings;

  // Tema ve dili DOM'a uygula
  useEffect(() => {
    document.documentElement.setAttribute("data-theme", settings.theme);
  }, [settings.theme]);

  useEffect(() => {
    if (i18n.language !== settings.language) {
      void i18n.changeLanguage(settings.language);
    }
    document.documentElement.lang = settings.language;
  }, [settings.language]);

  // İlk yükleme
  useEffect(() => {
    let active = true;

    async function init() {
      try {
        const dbSettings = await loadSettings();
        if (!active) return;

        let effectiveSettings = dbSettings;

        if (isPrimaryWindow) {
          await tauriApi.syncRuntimeSettings(toRuntimePayload(dbSettings));

          // Global kısayolları Rust tarafına kaydet (Alt+Space çakışırsa otomatik Ctrl+Alt+K)
          try {
            const applied = await tauriApi.registerGlobalShortcuts(
              toShortcutsConfig(dbSettings)
            );
            if (
              applied.fallbackUsed &&
              applied.toggleDrawer !== dbSettings.shortcutToggleDrawer
            ) {
              effectiveSettings = {
                ...dbSettings,
                shortcutToggleDrawer: applied.toggleDrawer,
              };
              await saveSetting("shortcutToggleDrawer", applied.toggleDrawer);
            }
          } catch (scErr) {
            console.warn("Başlangıç kısayol kaydı uyarısı:", scErr);
          }

          await runClipboardCleanup("startup", dbSettings.clipboardRetention);
        }

        if (active) {
          setSettings(effectiveSettings);
          setLoaded(true);
        }
      } catch (err) {
        console.error("Ayarlar yüklenemedi:", err);
        if (active) setLoaded(true);
      }
    }

    void init();
    return () => {
      active = false;
    };
  }, [isPrimaryWindow]);

  // Tüm pencereler arası canlı ayar senkronu
  useEffect(() => {
    const unlistenRuntime = listen<RuntimeSettingsPayload>(
      EVENT_SETTINGS_UPDATED,
      (event) => {
        const payload = event.payload;
        setSettings((prev) => {
          const next: AppSettings = {
            ...prev,
            edgePosition: payload.edge_position,
            theme: payload.theme,
            language: payload.language,
            fullscreenGuard: payload.fullscreen_guard,
            clipboardRetention: payload.clipboard_retention,
          };

          if (
            isPrimaryWindow &&
            prev.fullscreenGuard !== next.fullscreenGuard
          ) {
            void saveSetting("fullscreenGuard", next.fullscreenGuard);
          }

          return next;
        });
      }
    );

    const unlistenShortcuts = listen<GlobalShortcutsConfig>(
      EVENT_SHORTCUTS_SYNC,
      (event) => {
        const sc = event.payload;
        setSettings((prev) => ({
          ...prev,
          shortcutToggleDrawer: sc.toggleDrawer,
          shortcutScreenshot: sc.screenshot,
          shortcutClipboard: sc.clipboard,
        }));
      }
    );

    return () => {
      void unlistenRuntime.then((u) => u());
      void unlistenShortcuts.then((u) => u());
    };
  }, [isPrimaryWindow]);

  // Rust'tan gelen temizlik sinyallerini dinle
  useEffect(() => {
    if (!isPrimaryWindow) return;

    const unlistenPromise = listen<string>(EVENT_RUN_CLEANUP, (event) => {
      const reason =
        event.payload === "shutdown" ||
        event.payload === "startup" ||
        event.payload === "scheduled"
          ? event.payload
          : "manual";
      void runClipboardCleanup(reason, settingsRef.current.clipboardRetention);
    });

    return () => {
      void unlistenPromise.then((unlisten) => unlisten());
    };
  }, [isPrimaryWindow]);

  const updateSetting = useCallback(
    async <K extends keyof AppSettings>(key: K, value: AppSettings[K]) => {
      if (key === "autostart") {
        try {
          if (value) {
            await enableAutostart();
          } else {
            await disableAutostart();
          }
        } catch (err) {
          console.warn("Autostart güncellenemedi:", err);
        }
      }

      setSettings((prev) => {
        const next = { ...prev, [key]: value };
        void saveSetting(key, value);

        if (
          key === "edgePosition" ||
          key === "theme" ||
          key === "language" ||
          key === "fullscreenGuard" ||
          key === "clipboardRetention"
        ) {
          void tauriApi.syncRuntimeSettings(toRuntimePayload(next));
        }

        return next;
      });
    },
    []
  );

  /**
   * Kullanıcı yeni bir global kısayol atadığında eski kısayolları temizleyip
   * Rust üzerinde anlık doğrular; hata/çakışma varsa önceki çalışan kısayollara geri döner.
   */
  const updateShortcut = useCallback(
    async (
      key: ShortcutSettingKey,
      accelerator: string
    ): Promise<{ ok: boolean; applied?: string; error?: string }> => {
      const current = settingsRef.current;
      const candidateSettings: AppSettings = {
        ...current,
        [key]: accelerator,
      };

      // Diğer iki kısayolla aynı tuş kombinasyonu seçilmiş mi kontrol et
      const allKeys: ShortcutSettingKey[] = [
        "shortcutToggleDrawer",
        "shortcutScreenshot",
        "shortcutClipboard",
      ];
      for (const otherKey of allKeys) {
        if (
          otherKey !== key &&
          candidateSettings[otherKey].toLowerCase() ===
            accelerator.toLowerCase()
        ) {
          return {
            ok: false,
            error: i18n.t("settings.shortcutDuplicateError"),
          };
        }
      }

      try {
        const applied = await tauriApi.registerGlobalShortcuts(
          toShortcutsConfig(candidateSettings)
        );
        const finalSettings: AppSettings = {
          ...candidateSettings,
          shortcutToggleDrawer: applied.toggleDrawer,
          shortcutScreenshot: applied.screenshot,
          shortcutClipboard: applied.clipboard,
        };

        await saveSetting("shortcutToggleDrawer", applied.toggleDrawer);
        await saveSetting("shortcutScreenshot", applied.screenshot);
        await saveSetting("shortcutClipboard", applied.clipboard);

        setSettings(finalSettings);
        await emit(EVENT_SHORTCUTS_SYNC, toShortcutsConfig(finalSettings));

        return {
          ok: true,
          applied:
            key === "shortcutToggleDrawer"
              ? applied.toggleDrawer
              : key === "shortcutScreenshot"
              ? applied.screenshot
              : applied.clipboard,
        };
      } catch (err) {
        // Önceki geçerli kısayolları geri yükle
        try {
          await tauriApi.registerGlobalShortcuts(toShortcutsConfig(current));
        } catch {
          // yoksay
        }
        return {
          ok: false,
          error: typeof err === "string" ? err : String(err),
        };
      }
    },
    []
  );

  return { settings, loaded, updateSetting, updateShortcut };
}
