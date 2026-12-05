import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        // Contemporary Indian architectural editorial palette
        ivory: {
          DEFAULT: "#F5F0E7",
          bright: "#FAF7F1",
          deep: "#EDE5D6",
        },
        forest: {
          DEFAULT: "#173D32",
          deep: "#102B23",
          hover: "#1F5042",
          muted: "#E4ECE8",
        },
        charcoal: {
          DEFAULT: "#202521",
          soft: "#2C332E",
        },
        sandstone: {
          DEFAULT: "#D8C6AA",
          subtle: "#E6DAC5",
          strong: "#C2AC8A",
        },
        terracotta: {
          DEFAULT: "#B86F50",
          hover: "#9E5B3E",
          muted: "#F3E4DB",
        },
        gold: {
          DEFAULT: "#A68A55",
          bright: "#C2A56B",
          muted: "#F1EAD9",
        },
        // Semantic surface, border, ink and accent tokens mapped to the editorial system
        surface: {
          base: "#F5F0E7",
          raised: "#FAF7F1",
          panel: "#EDE5D6",
          hover: "#E6DBC8",
        },
        line: {
          subtle: "#DFD2BC",
          strong: "#C7B494",
        },
        ink: {
          primary: "#202521",
          secondary: "#4A524C",
          muted: "#70776F",
        },
        signal: {
          DEFAULT: "#B86F50",
          hover: "#9E5B3E",
          muted: "#F3E4DB",
        },
        sev: {
          critical: "#A63D33",
          high: "#B86F50",
          medium: "#A68A55",
          low: "#6D766F",
          ok: "#1E6B52",
        },
      },
      fontFamily: {
        serif: ["var(--font-serif)", "Georgia", "Times New Roman", "serif"],
        sans: [
          "var(--font-sans)",
          "var(--font-devanagari)",
          "system-ui",
          "sans-serif",
        ],
        mono: ["var(--font-mono)", "ui-monospace", "monospace"],
      },
      boxShadow: {
        editorial: "0 1px 2px rgba(32, 37, 33, 0.04), 0 8px 24px -8px rgba(23, 61, 50, 0.08)",
        "editorial-lg":
          "0 2px 6px rgba(32, 37, 33, 0.06), 0 20px 44px -16px rgba(23, 61, 50, 0.16)",
        "forest-panel": "0 16px 40px -12px rgba(16, 43, 35, 0.42)",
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
