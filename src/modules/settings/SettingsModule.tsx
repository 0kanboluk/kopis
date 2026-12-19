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
    <div className="space-y-2.5 text-sm">
      {/* Kenar Konumu */}
      <section className="glass-card p-3.5 space-y-2">
        <div className="flex items-center gap-2 font-medium text-xs text-text-muted">
          <Monitor size={14} className="text-accent" />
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
                className={`py-1.5 px-2 rounded-full text-xs font-medium island-transition active:scale-95 ${
                  active
                    ? "bg-primary text-on-primary"
                    : "bg-[var(--color-hover-surface)] text-text-muted hover:text-text-main"
                }`}
              >
                {t(`settings.edges.${edge}`)}
              </button>
            );
          })}
        </div>
      </section>

      {/* Tema & Dil */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <section className="glass-card p-3.5 flex items-center justify-between">
          <div className="flex items-center gap-2 font-medium text-xs">
            {settings.theme === "light" ? (
              <Sun size={14} className="text-accent" />
            ) : (
              <Moon size={14} className="text-accent" />
            )}
            <span>{t("settings.theme")}</span>
          </div>
          <div className="flex items-center gap-1 bg-[var(--color-hover-surface)] p-0.5 rounded-full">
            <button
              type="button"
              onClick={() => void onUpdateSetting("theme", "light")}
              className={`px-2.5 py-1 rounded-full text-[11px] font-medium island-transition active:scale-95 ${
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
              className={`px-2.5 py-1 rounded-full text-[11px] font-medium island-transition active:scale-95 ${
                settings.theme === "dark"
                  ? "bg-primary text-on-primary"
                  : "text-text-muted"
              }`}
            >
              Dark
            </button>
          </div>
        </section>

        <section className="glass-card p-3.5 flex items-center justify-between">
          <div className="flex items-center gap-2 font-medium text-xs">
            <Globe size={14} className="text-accent" />
            <span>{t("settings.language")}</span>
          </div>
          <div className="flex items-center gap-1 bg-[var(--color-hover-surface)] p-0.5 rounded-full">
            {LANGUAGES.map((lang) => (
              <button
                key={lang}
                type="button"
                onClick={() => void onUpdateSetting("language", lang)}
                className={`px-2.5 py-1 rounded-full text-[11px] font-medium uppercase island-transition active:scale-95 ${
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
      </div>

      {/* Anahtarlar: Tam Ekran Koruması, Masaüstü Dostu, Başlangıçta Çalıştır */}
      <section className="glass-card p-3.5 space-y-2.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs font-medium">
            <Shield size={14} className="text-accent" />
            <span>{t("settings.fullscreenGuard")}</span>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={settings.fullscreenGuard}
            onClick={() =>
              void onUpdateSetting("fullscreenGuard", !settings.fullscreenGuard)
            }
            className={`w-9 h-5 rounded-full p-0.5 island-transition active:scale-95 flex items-center ${
              settings.fullscreenGuard
                ? "bg-success justify-end"
                : "bg-offline justify-start"
            }`}
          >
            <span className="h-4 w-4 rounded-full bg-white shadow" />
          </button>
        </div>

        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs font-medium">
            <Sparkles size={14} className="text-accent" />
            <span>{t("settings.mascotVisible")}</span>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={settings.mascotVisible}
            onClick={() =>
              void onUpdateSetting("mascotVisible", !settings.mascotVisible)
            }
            className={`w-9 h-5 rounded-full p-0.5 island-transition active:scale-95 flex items-center ${
              settings.mascotVisible
                ? "bg-success justify-end"
                : "bg-offline justify-start"
            }`}
          >
            <span className="h-4 w-4 rounded-full bg-white shadow" />
          </button>
        </div>

        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs font-medium">
            <Power size={14} className="text-accent" />
            <span>{t("settings.autostart")}</span>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={settings.autostart}
            onClick={() =>
              void onUpdateSetting("autostart", !settings.autostart)
            }
            className={`w-9 h-5 rounded-full p-0.5 island-transition active:scale-95 flex items-center ${
              settings.autostart
                ? "bg-success justify-end"
                : "bg-offline justify-start"
            }`}
          >
            <span className="h-4 w-4 rounded-full bg-white shadow" />
          </button>
        </div>
      </section>

      {/* Pano Otomatik Temizleme Süresi */}
      <section className="glass-card p-3.5 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-xs font-medium">
          <Clock size={14} className="text-accent shrink-0" />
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
          className="rounded-full px-3 py-1.5 text-xs bg-[var(--color-hover-surface)] outline-none cursor-pointer"
        >
          {RETENTIONS.map((mode) => (
            <option key={mode} value={mode} className="text-black">
              {t(`clipboard.retention.${mode}`)}
            </option>
          ))}
        </select>
      </section>

      {/* Global Kısayollar */}
      <section className="glass-card p-3.5 space-y-2">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs font-medium">
            <Keyboard size={14} className="text-accent" />
            <span>{t("settings.shortcuts")}</span>
          </div>

          <button
            type="button"
            onClick={() => void handleResetDefaultShortcuts()}
            className="inline-flex items-center gap-1 text-[11px] text-text-muted hover:text-text-main island-transition active:scale-95"
          >
            <RotateCcw size={11} />
            <span>{t("settings.shortcutActions.resetDefaults")}</span>
          </button>
        </div>

        {shortcutFeedback && (
          <div
            className={`px-3 py-1 rounded-full text-[11px] flex items-center gap-1.5 ${
              shortcutFeedback.isError
                ? "bg-error/15 text-error"
                : "bg-success/15 text-success"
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
                  className={`metric-value px-3 py-1 rounded-full text-[11px] island-transition active:scale-95 shrink-0 ${
                    isRec
                      ? "bg-primary text-on-primary animate-pulse"
                      : "bg-[var(--color-hover-surface)] text-text-main hover:opacity-85"
                  }`}
                >
                  {isRec ? t("settings.shortcutActions.pressKeys") : row.value}
                </button>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
};
