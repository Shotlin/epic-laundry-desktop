import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: ["class"],
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        // Manrope is shipped with the desktop bundle. It has the calm density and tabular
        // clarity needed for long shifts at a counter, without falling back to an OS serif.
        sans: ["Manrope Variable", "Manrope", "Noto Sans Devanagari Variable", "Segoe UI", "sans-serif"],
        display: ["Manrope Variable", "Manrope", "Noto Sans Devanagari Variable", "Segoe UI", "sans-serif"],
        serif: ["Manrope Variable", "Manrope", "Noto Sans Devanagari Variable", "Segoe UI", "sans-serif"],
        mono: ["Fira Code", "monospace"],
        // Counter screens (billing, order page): the faces of the LNDRY website.
        pos: ["Inter Variable", "Inter", "Noto Sans Devanagari Variable", "Segoe UI", "sans-serif"],
        figure: ["Bricolage Grotesque Variable", "Inter Variable", "Segoe UI", "sans-serif"],
      },
      colors: {
        background: "hsl(var(--background))",
        foreground: "hsl(var(--foreground))",
        card: { DEFAULT: "hsl(var(--card))", foreground: "hsl(var(--card-foreground))" },
        popover: { DEFAULT: "hsl(var(--popover))", foreground: "hsl(var(--popover-foreground))" },
        primary: { DEFAULT: "hsl(var(--primary))", foreground: "hsl(var(--primary-foreground))" },
        secondary: { DEFAULT: "hsl(var(--secondary))", foreground: "hsl(var(--secondary-foreground))" },
        muted: { DEFAULT: "hsl(var(--muted))", foreground: "hsl(var(--muted-foreground))" },
        accent: { DEFAULT: "hsl(var(--accent))", foreground: "hsl(var(--accent-foreground))" },
        destructive: { DEFAULT: "hsl(var(--destructive))", foreground: "hsl(var(--destructive-foreground))" },
        border: "hsl(var(--border))",
        input: "hsl(var(--input))",
        ring: "hsl(var(--ring))",
        chart: {
          1: "hsl(var(--chart-1))", 2: "hsl(var(--chart-2))", 3: "hsl(var(--chart-3))",
          4: "hsl(var(--chart-4))", 5: "hsl(var(--chart-5))",
        },
        brand: {
          50: "#EBEEFF", 100: "#D9DEFF", 200: "#B8C1FF", 300: "#94A1FF", 400: "#6B7DFF",
          500: "#3048FF", 600: "#2236D6", 700: "#1A2AA8", 800: "#131F7A", 900: "#0C1450",
        },
        signal: { DEFAULT: "#FF6A1A", soft: "#FFF0E6", strong: "#E5530A" },
        // Counter screens. Values live in index.css so light and dark switch together.
        pos: {
          ink: "var(--pos-ink)", copy: "var(--pos-copy)", line: "var(--pos-line)", field: "var(--pos-field)",
          paper: "var(--pos-paper)", soft: "var(--pos-soft)", wash: "var(--pos-wash)", brand: "var(--pos-brand)",
          link: "var(--pos-link)", danger: "var(--pos-danger)", good: "var(--pos-good)", goodwash: "var(--pos-goodwash)",
          warn: "var(--pos-warn)", warnwash: "var(--pos-warnwash)",
        },
        success: { DEFAULT: "#10B981", bg: "#ECFDF5" },
        warning: { DEFAULT: "#F59E0B", bg: "#FFFBEB" },
        danger: { DEFAULT: "#EF4444", bg: "#FEF2F2" },
        info: { DEFAULT: "#3B82F6", bg: "#EFF6FF" },
      },
      borderRadius: {
        lg: "var(--radius)",
        md: "calc(var(--radius) - 2px)",
        sm: "calc(var(--radius) - 4px)",
      },
      keyframes: {
        "fade-in": { from: { opacity: "0" }, to: { opacity: "1" } },
        "slide-up": { from: { opacity: "0", transform: "translateY(8px)" }, to: { opacity: "1", transform: "translateY(0)" } },
        "accordion-down": { from: { height: "0" }, to: { height: "var(--radix-accordion-content-height)" } },
        "accordion-up": { from: { height: "var(--radix-accordion-content-height)" }, to: { height: "0" } },
      },
      animation: {
        "fade-in": "fade-in 0.2s ease-out",
        "slide-up": "slide-up 0.25s ease-out",
        "accordion-down": "accordion-down 0.2s ease-out",
        "accordion-up": "accordion-up 0.2s ease-out",
      },
    },
  },
  plugins: [
    require("tailwindcss-animate"),
    // A phone held sideways: wide but very low. Counter screens fold their bars into single rows here.
    require("tailwindcss/plugin")(({ addVariant }: { addVariant: (name: string, rule: string) => void }) => addVariant("short", "@media (max-height: 500px) and (min-width: 640px)")),
  ],
};

export default config;
