import React from "react";
import { tauriApi } from "@/services/tauri";
import type { EdgePosition } from "@/types";

interface EdgeTriggerProps {
  edgePosition: EdgePosition;
}

/**
 * Ekranın üst, sağ veya sol kenarında yaşayan ince hover tetikleme alanı.
 * - Fare girince `showDrawer(true)` çağırır (`fullscreen_guard` Rust tarafında kontrol edilir).
 * - Fare ayrılınca küçük gecikmeyle `scheduleHideDrawer(280)` çağırır.
 */
export const EdgeTrigger: React.FC<EdgeTriggerProps> = ({ edgePosition }) => {
  const isHorizontal = edgePosition === "top";

  return (
    <div
      className="h-full w-full flex items-center justify-center bg-transparent group cursor-pointer"
      onMouseEnter={() => {
        void tauriApi.showDrawer(true);
      }}
      onMouseLeave={() => {
        void tauriApi.scheduleHideDrawer(280);
      }}
      title="Kopis"
    >
      <div
        className={`rounded-pill bg-primary/85 border border-glass-border opacity-55 group-hover:opacity-100 transition-all duration-200 ${
          isHorizontal ? "w-28 h-1.5" : "h-28 w-1.5"
        }`}
      />
    </div>
  );
};
