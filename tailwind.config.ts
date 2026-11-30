import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: ["class"],
  content: [
    "./pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./components/**/*.{js,ts,jsx,tsx,mdx}",
    "./app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ["var(--font-sans)", "DM Sans", "system-ui", "sans-serif"],
        mono: ["var(--font-mono)", "JetBrains Mono", "ui-monospace", "monospace"],
      },
      colors: {
        // Legacy names kept as aliases of the single token set (design-system/MASTER.md).
        surface: {
          DEFAULT: "hsl(var(--background))",
          "container-lowest": "hsl(var(--card))",
          "container-low": "hsl(var(--muted))",
          container: "hsl(var(--muted))",
          "container-high": "hsl(var(--secondary))",
          variant: "hsl(var(--secondary))",
        },
        "on-surface": {
          DEFAULT: "hsl(var(--foreground))",
          variant: "hsl(var(--muted-foreground))",
        },
        "outline-variant": "hsl(var(--border))",
        "secondary-container": "hsl(var(--accent))",
        "on-secondary-container": "hsl(var(--accent-foreground))",
        background: "hsl(var(--background))",
        foreground: "hsl(var(--foreground))",
        card: {
          DEFAULT: "hsl(var(--card))",
          foreground: "hsl(var(--card-foreground))",
        },
        popover: {
          DEFAULT: "hsl(var(--popover))",
          foreground: "hsl(var(--popover-foreground))",
        },
        primary: {
          DEFAULT: "hsl(var(--primary))",
          hover: "hsl(var(--primary-hover))",
          foreground: "hsl(var(--primary-foreground))",
        },
        secondary: {
          DEFAULT: "hsl(var(--secondary))",
          foreground: "hsl(var(--secondary-foreground))",
        },
        muted: {
          DEFAULT: "hsl(var(--muted))",
          foreground: "hsl(var(--muted-foreground))",
        },
        accent: {
          DEFAULT: "hsl(var(--accent))",
          foreground: "hsl(var(--accent-foreground))",
        },
        destructive: {
          DEFAULT: "hsl(var(--destructive))",
          foreground: "hsl(var(--destructive-foreground))",
          subtle: "hsl(var(--destructive-subtle))",
        },
        success: {
          DEFAULT: "hsl(var(--success))",
          subtle: "hsl(var(--success-subtle))",
        },
        warning: {
          DEFAULT: "hsl(var(--warning))",
          subtle: "hsl(var(--warning-subtle))",
        },
        info: {
          DEFAULT: "hsl(var(--info))",
          subtle: "hsl(var(--info-subtle))",
        },
        border: "hsl(var(--border))",
        input: "hsl(var(--input))",
        ring: "hsl(var(--ring))",
        "status-waiting": "hsl(var(--status-waiting))",
        "status-called": "hsl(var(--status-called))",
        "status-in-service": "hsl(var(--status-in-service))",
        "status-completed": "hsl(var(--status-completed))",
        "status-no-show": "hsl(var(--status-no-show))",
      },
      borderRadius: {
        lg: "var(--radius)",
        md: "calc(var(--radius) - 2px)",
        sm: "calc(var(--radius) - 4px)",
      },
      // rem so OS / browser text scaling applies. Ratio ~1.2.
      fontSize: {
        "display-lg": ["3.5rem", { lineHeight: "1.05", fontWeight: "700" }],
        "headline-lg": ["2rem", { lineHeight: "1.2", fontWeight: "700", letterSpacing: "-0.01em" }],
        "headline-md": ["1.5rem", { lineHeight: "1.3", fontWeight: "600" }],
        "headline-sm": ["1.25rem", { lineHeight: "1.35", fontWeight: "600" }],
        "title-md": ["1.125rem", { lineHeight: "1.4", fontWeight: "600" }],
        "body-lg": ["1.125rem", { lineHeight: "1.55", fontWeight: "400" }],
        "body-md": ["1rem", { lineHeight: "1.5", fontWeight: "400" }],
        "body-sm": ["0.875rem", { lineHeight: "1.5", fontWeight: "400" }],
        "label-md": ["0.875rem", { lineHeight: "1.25", fontWeight: "600" }],
        "label-sm": ["0.75rem", { lineHeight: "1.3", fontWeight: "500" }],
      },
      spacing: {
        xs: "0.25rem",
        sm: "0.5rem",
        md: "1rem",
        lg: "1.5rem",
        xl: "2rem",
        xxl: "3rem",
        "margin-mobile": "1rem",
        "margin-desktop": "2.5rem",
        gutter: "1.5rem",
      },
      maxWidth: {
        careq: "80rem",
        patient: "32rem",
      },
      boxShadow: {
        overlay: "0 8px 24px hsl(192 24% 11% / 0.12)",
      },
      transitionDuration: {
        micro: "var(--dur-micro)",
        short: "var(--dur-short)",
      },
    },
  },
  plugins: [require("tailwindcss-animate")],
};

export default config;
