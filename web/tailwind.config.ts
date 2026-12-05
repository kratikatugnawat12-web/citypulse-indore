import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        // Calm warm-charcoal / green-grey control room palette (no pure black, no purple/blue gradients)
        surface: {
          base: "#0e100f",
          raised: "#141716",
          panel: "#191d1b",
          hover: "#202623",
        },
        line: {
          subtle: "#262c29",
          strong: "#363f3b",
        },
        ink: {
          primary: "#ecefe9",
          secondary: "#a7b0aa",
          muted: "#727c76",
        },
        signal: {
          DEFAULT: "#e07a24",
          hover: "#ee8832",
          muted: "#3b2615",
        },
        sev: {
          critical: "#c94a3f",
          high: "#d97a2b",
          medium: "#c9a236",
          low: "#7a857e",
          ok: "#4d9a6a",
        },
      },
      fontFamily: {
        sans: [
          "var(--font-sans)",
          "var(--font-devanagari)",
          "system-ui",
          "sans-serif",
        ],
        mono: ["var(--font-mono)", "ui-monospace", "monospace"],
      },
      borderRadius: {
        sm: "2px",
        DEFAULT: "3px",
        md: "4px",
      },
    },
  },
  plugins: [],
};

export default config;
