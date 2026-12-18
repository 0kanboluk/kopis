import type { Config } from "tailwindcss";

const withAlpha = (cssVar: string) =>
  `color-mix(in srgb, var(${cssVar}) calc(<alpha-value> * 100%), transparent)`;

const config: Config = {
  darkMode: ["class", '[data-theme="dark"]'],
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        primary: withAlpha("--color-primary"),
        "on-primary": withAlpha("--color-on-primary"),
        secondary: withAlpha("--color-secondary"),
        accent: withAlpha("--color-accent"),
        surface: "var(--color-glass-surface)",
        "glass-border": "var(--color-glass-border)",
        success: withAlpha("--color-success"),
        error: withAlpha("--color-error"),
        offline: withAlpha("--color-offline"),
        "text-main": "var(--color-text-main)",
        "text-muted": "var(--color-text-muted)",
      },
      fontFamily: {
        display: ["Space Grotesk", "sans-serif"],
        sans: ["Geist", "Inter", "system-ui", "sans-serif"],
        mono: ["JetBrains Mono", "ui-monospace", "monospace"],
      },
      borderRadius: {
        glass: "18px",
        widget: "14px",
        pill: "9999px",
      },
      boxShadow: {
        glass: "var(--shadow-glass)",
        drawer: "var(--shadow-drawer)",
      },
      backdropBlur: {
        glass: "20px",
      },
    },
  },
  plugins: [],
};

export default config;
