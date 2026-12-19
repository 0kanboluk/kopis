import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { listen } from "@tauri-apps/api/event";
import { EVENT_MASCOT_MOOD_OVERRIDE } from "@/services/tauri";
import { MascotCompanion } from "@/modules/home/MascotCompanion";
import type { MascotMood } from "@/types";

interface MascotModuleProps {
  hasActiveNotification?: boolean;
}

export const MascotModule: React.FC<MascotModuleProps> = ({
  hasActiveNotification = false,
}) => {
  const { t } = useTranslation();
  const [hovered, setHovered] = useState(false);
  const [sleeping, setSleeping] = useState(false);
  const [externalMood, setExternalMood] = useState<MascotMood | null>(null);

  useEffect(() => {
    const unlisten = listen<MascotMood | null>(
      EVENT_MASCOT_MOOD_OVERRIDE,
      (ev) => {
        setExternalMood(ev.payload);
      }
    );
    return () => {
      void unlisten.then((u) => u());
    };
  }, []);

  const mood: MascotMood = hasActiveNotification
    ? "notification"
    : externalMood
    ? externalMood
    : hovered
    ? "hover"
    : sleeping
    ? "sleep"
    : "idle";

  return (
    <div className="h-full flex flex-col items-center justify-center py-4 text-center space-y-3">
      <MascotCompanion
        mood={mood}
        size={88}
        title={t("home.mascot.toggleSleepHint")}
        onClick={() => setSleeping((prev) => !prev)}
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
      />

      <div className="space-y-1">
        <div className="inline-flex items-center gap-2">
          <h2 className="font-display text-base font-semibold">
            {t("home.mascot.greeting")}
          </h2>
          <span className="px-2.5 py-0.5 rounded-full text-[10px] font-medium uppercase tracking-wider bg-primary/45 text-on-primary">
            {mood}
          </span>
        </div>
        <p className="text-xs text-text-muted max-w-xs mx-auto">
          {t(`home.mascot.states.${mood}`)}
        </p>
      </div>
    </div>
  );
};
