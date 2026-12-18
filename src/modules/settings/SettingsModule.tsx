import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Check,
  Clock,
  Globe,
  Keyboard,
  Monitor,
  Moon,
  Power,
  RotateCcw,
  Shield,
  Sparkles,
  Sun,
} from "lucide-react";
import type { ShortcutSettingKey } from "@/hooks/useSettings";
import type {
  AppSettings,
  ClipboardRetention,
  EdgePosition,
  LanguageCode,
} from "@/types";

interface SettingsModuleProps {
  settings: AppSettings;
  onUpdateSetting: <K extends keyof AppSettings>(
    key: K,
    value: AppSettings[K]
  ) => Promise<void>;
  onUpdateShortcut: (
    key: ShortcutSettingKey,
    accelerator: string
  ) => Promise<{ ok: boolean; applied?: string; error?: string }>;
}

const EDGES: EdgePosition[] = ["top", "left", "right"];
const RETENTIONS: ClipboardRetention[] = [
  "1h",
  "3h",
  "8h",
  "12h",
  "24h",
  "on_shutdown",
];
const LANGUAGES: LanguageCode[] = ["tr", "en"];

const MODIFIER_CODES = new Set([
  "ControlLeft",
  "ControlRight",
  "ShiftLeft",
  "ShiftRight",
  "AltLeft",
  "AltRight",
  "MetaLeft",
  "MetaRight",
]);

/**
 * Türkçe-Q / Türkçe-F / İngilizce klavye düzenlerinden bağımsız biçimde
 * fiziksel `KeyboardEvent.code` üzerinden geçerli Tauri kısayol dizgesi üretir.
 */
function mapCodeToAcceleratorKey(code: string): string | null {
  if (code.startsWith("Key") && code.length === 4) {
    return code.slice(3).toUpperCase();
  }
  if (code.startsWith("Digit") && code.length === 6) {
    return code.slice(5);
  }
  if (/^F([1-9]|1[0-2])$/.test(code)) {
    return code;
  }

  const specialMap: Record<string, string> = {
    Space: "Space",
    Tab: "Tab",
    Enter: "Enter",
    Backspace: "Backspace",
    Delete: "Delete",
    Insert: "Insert",
    Home: "Home",
    End: "End",
    PageUp: "PageUp",
    PageDown: "PageDown",
    ArrowUp: "Up",
    ArrowDown: "Down",
    ArrowLeft: "Left",
    ArrowRight: "Right",
    Backquote: "Backquote",
    Minus: "Minus",
    Equal: "Equal",
  };

  return specialMap[code] ?? null;
}

export const SettingsModule: React.FC<SettingsModuleProps> = ({
  settings,
  onUpdateSetting,
  onUpdateShortcut,
}) => {
  const { t } = useTranslation();

  const [recordingKey, setRecordingKey] = useState<ShortcutSettingKey | null>(
    null
  );
  const [shortcutFeedback, setShortcutFeedback] = useState<{
    text: string;
    isError: boolean;
  } | null>(null);

  const showShortcutNotice = (text: string, isError = false) => {
    setShortcutFeedback({ text, isError });
    window.setTimeout(() => {
      setShortcutFeedback((curr) => (curr?.text === text ? null : curr));
    }, 2600);
  };

  const handleShortcutKeyDown = async (
    targetKey: ShortcutSettingKey,
    e: React.KeyboardEvent<HTMLButtonElement>
  ) => {
    e.preventDefault();
    e.stopPropagation();

    if (e.code === "Escape") {
      setRecordingKey(null);
      return;
    }

    if (MODIFIER_CODES.has(e.code)) {
      return;
    }

    const mainKey = mapCodeToAcceleratorKey(e.code);
    if (!mainKey) {
      return;
    }

    const mods: string[] = [];
    if (e.ctrlKey) mods.push("Ctrl");
    if (e.altKey) mods.push("Alt");
    if (e.shiftKey) mods.push("Shift");
    if (e.metaKey) mods.push("Super");

    if (mods.length === 0) {
      showShortcutNotice(t("settings.shortcutNeedModifier"), true);
      return;
    }

    const accelerator = [...mods, mainKey].join("+");
    setRecordingKey(null);

    const res = await onUpdateShortcut(targetKey, accelerator);
    if (res.ok) {
      showShortcutNotice(
        `${t("settings.shortcutActions.saved")}: ${res.applied ?? accelerator}`,
        false
      );
    } else {
      showShortcutNotice(res.error ?? "Kısayol kaydedilemedi", true);
    }
  };

  const handleResetDefaultShortcuts = async () => {
    setRecordingKey(null);
    const defaults: [ShortcutSettingKey, string][] = [
      ["shortcutToggleDrawer", "Alt+Space"],
      ["shortcutScreenshot", "Alt+Shift+S"],
      ["shortcutClipboard", "Alt+Shift+V"],
    ];

    for (const [key, val] of defaults) {
      const res = await onUpdateShortcut(key, val);
      if (!res.ok && res.error) {
        showShortcutNotice(res.error, true);
        return;
      }
    }
    showShortcutNotice(t("settings.shortcutActions.saved"), false);
  };

  const SHORTCUT_ROWS: {
    key: ShortcutSettingKey;
    label: string;
    value: string;
  }[] = [
    {
      key: "shortcutToggleDrawer",
      label: t("settings.shortcutActions.toggleDrawer"),
      value: settings.shortcutToggleDrawer,
    },
    {
      key: "shortcutScreenshot",
      label: t("settings.shortcutActions.screenshot"),
      value: settings.shortcutScreenshot,
    },
    {
      key: "shortcutClipboard",
      label: t("settings.shortcutActions.clipboard"),
      value: settings.shortcutClipboard,
    },
  ];

  return (
    <div className="space-y-3 text-sm">
      {/* Kenar Konumu */}
      <section className="glass-card p-3 space-y-2">
        <div className="flex items-center gap-2 font-medium">
          <Monitor size={15} className="text-accent" />
          <span>{t("settings.edgePosition")}</span>
        </div>
        <div className="grid grid-cols-3 gap-1.5">
          {EDGES.map((edge) => {
            const active = settings.edgePosition === edge;
            return (
              <button
                key={edge}
                type="button"
                onClick={() => void onUpdateSetting("edgePosition", edge)}
                className={`py-1.5 px-2 rounded-widget text-xs font-medium transition-colors border ${
                  active
                    ? "bg-primary text-on-primary border-transparent"
                    : "border-glass-border text-text-muted hover:bg-[var(--color-hover-surface)]"
                }`}
              >
                {t(`settings.edges.${edge}`)}
              </button>
            );
          })}
        </div>
      </section>

      {/* Tema */}
      <section className="glass-card p-3 flex items-center justify-between">
        <div className="flex items-center gap-2 font-medium">
          {settings.theme === "light" ? (
            <Sun size={15} className="text-accent" />
          ) : (
            <Moon size={15} className="text-accent" />
          )}
          <span>{t("settings.theme")}</span>
        </div>
        <div className="flex items-center gap-1 bg-black/5 dark:bg-white/5 p-0.5 rounded-pill">
          <button
            type="button"
            onClick={() => void onUpdateSetting("theme", "light")}
            className={`px-3 py-1 rounded-pill text-xs font-medium transition-colors ${
              settings.theme === "light"
                ? "bg-primary text-on-primary"
                : "text-text-muted"
            }`}
          >
            Light
          </button>
          <button
            type="button"
            onClick={() => void onUpdateSetting("theme", "dark")}
            className={`px-3 py-1 rounded-pill text-xs font-medium transition-colors ${
              settings.theme === "dark"
                ? "bg-primary text-on-primary"
                : "text-text-muted"
            }`}
          >
            Dark
          </button>
        </div>
      </section>

      {/* Dil */}
      <section className="glass-card p-3 flex items-center justify-between">
        <div className="flex items-center gap-2 font-medium">
          <Globe size={15} className="text-accent" />
          <span>{t("settings.language")}</span>
        </div>
        <div className="flex items-center gap-1 bg-black/5 dark:bg-white/5 p-0.5 rounded-pill">
          {LANGUAGES.map((lang) => (
            <button
              key={lang}
              type="button"
              onClick={() => void onUpdateSetting("language", lang)}
              className={`px-3 py-1 rounded-pill text-xs font-medium uppercase transition-colors ${
                settings.language === lang
                  ? "bg-primary text-on-primary"
                  : "text-text-muted"
              }`}
            >
              {lang}
            </button>
          ))}
        </div>
      </section>

      {/* Tam Ekran Koruması */}
      <section className="glass-card p-3 flex items-center justify-between">
        <div className="flex items-center gap-2 font-medium">
          <Shield size={15} className="text-accent" />
          <span>{t("settings.fullscreenGuard")}</span>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={settings.fullscreenGuard}
          onClick={() =>
            void onUpdateSetting("fullscreenGuard", !settings.fullscreenGuard)
          }
          className={`w-10 h-5 rounded-pill p-0.5 transition-colors flex items-center ${
            settings.fullscreenGuard
              ? "bg-success justify-end"
              : "bg-offline justify-start"
          }`}
        >
          <span className="h-4 w-4 rounded-pill bg-white shadow" />
        </button>
      </section>

      {/* Pano Otomatik Temizleme Süresi */}
      <section className="glass-card p-3 space-y-2">
        <div className="flex items-center gap-2 font-medium">
          <Clock size={15} className="text-accent" />
          <span>{t("clipboard.retention.label")}</span>
        </div>
        <select
          value={settings.clipboardRetention}
          onChange={(e) =>
            void onUpdateSetting(
              "clipboardRetention",
              e.target.value as ClipboardRetention
            )
          }
          className="w-full rounded-widget px-2.5 py-2 text-xs bg-[var(--color-card-surface)] border border-glass-border outline-none focus:border-accent"
        >
          {RETENTIONS.map((mode) => (
            <option key={mode} value={mode} className="text-black">
              {t(`clipboard.retention.${mode}`)}
            </option>
          ))}
        </select>
      </section>

      {/* Masaüstü Dostu (Görünürlük) */}
      <section className="glass-card p-3 flex items-center justify-between">
        <div className="flex items-center gap-2 font-medium">
          <Sparkles size={15} className="text-accent" />
          <span>{t("settings.mascotVisible")}</span>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={settings.mascotVisible}
          onClick={() =>
            void onUpdateSetting("mascotVisible", !settings.mascotVisible)
          }
          className={`w-10 h-5 rounded-pill p-0.5 transition-colors flex items-center ${
            settings.mascotVisible
              ? "bg-success justify-end"
              : "bg-offline justify-start"
          }`}
        >
          <span className="h-4 w-4 rounded-pill bg-white shadow" />
        </button>
      </section>

      {/* Başlangıçta Çalıştır */}
      <section className="glass-card p-3 flex items-center justify-between">
        <div className="flex items-center gap-2 font-medium">
          <Power size={15} className="text-accent" />
          <span>{t("settings.autostart")}</span>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={settings.autostart}
          onClick={() => void onUpdateSetting("autostart", !settings.autostart)}
          className={`w-10 h-5 rounded-pill p-0.5 transition-colors flex items-center ${
            settings.autostart
              ? "bg-success justify-end"
              : "bg-offline justify-start"
          }`}
        >
          <span className="h-4 w-4 rounded-pill bg-white shadow" />
        </button>
      </section>

      {/* Aktif Global Kısayollar Kaydedici */}
      <section className="glass-card p-3 space-y-2">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 font-medium">
            <Keyboard size={15} className="text-accent" />
            <span>{t("settings.shortcuts")}</span>
          </div>

          <button
            type="button"
            onClick={() => void handleResetDefaultShortcuts()}
            className="inline-flex items-center gap-1 text-[11px] text-text-muted hover:text-text-main transition-colors"
          >
            <RotateCcw size={11} />
            <span>{t("settings.shortcutActions.resetDefaults")}</span>
          </button>
        </div>

        {shortcutFeedback && (
          <div
            className={`px-2.5 py-1 rounded-lg text-[11px] flex items-center gap-1.5 border ${
              shortcutFeedback.isError
                ? "bg-error/15 text-error border-error/30"
                : "bg-success/15 text-success border-success/35"
            }`}
          >
            {!shortcutFeedback.isError && <Check size={12} />}
            <span className="break-words">{shortcutFeedback.text}</span>
          </div>
        )}

        <div className="space-y-1.5">
          {SHORTCUT_ROWS.map((row) => {
            const isRec = recordingKey === row.key;
            return (
              <div
                key={row.key}
                className="flex items-center justify-between gap-2 text-xs"
              >
                <span className="text-text-muted truncate">{row.label}</span>
                <button
                  type="button"
                  onClick={() => setRecordingKey(isRec ? null : row.key)}
                  onKeyDown={(e) => {
                    if (isRec) {
                      void handleShortcutKeyDown(row.key, e);
                    }
                  }}
                  onBlur={() => {
                    if (isRec) setRecordingKey(null);
                  }}
                  className={`metric-value px-2.5 py-1 rounded-lg text-[11px] border transition-colors shrink-0 ${
                    isRec
                      ? "bg-primary text-on-primary border-accent animate-pulse"
                      : "bg-black/5 dark:bg-white/10 border-glass-border hover:border-accent/60 text-text-main"
                  }`}
                >
                  {isRec
                    ? t("settings.shortcutActions.pressKeys")
                    : row.value}
                </button>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
};
