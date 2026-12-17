/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ["./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      colors: {
        bg: "#0A0A0F",
        surface: "#111118",
        "surface-high": "#1A1A24",
        border: "#2A2A3A",
        "text-primary": "#F0F0FF",
        "text-secondary": "#8888AA",
        "text-muted": "#55557A",
        "accent-blue": "#3B82F6",
        "accent-green": "#22C55E",
        "accent-red": "#EF4444",
        "accent-amber": "#F59E0B",
        "accent-purple": "#A855F7",
      },
      fontFamily: {
        sans: ["Inter", "system-ui", "sans-serif"],
        mono: ["JetBrains Mono", "Fira Code", "monospace"],
      },
      fontSize: {
        "2xs": ["11px", "1.4"],
        xs: ["13px", "1.5"],
        sm: ["15px", "1.6"],
        base: ["15px", "1.6"],
        lg: ["18px", "1.4"],
        xl: ["24px", "1.2"],
        "2xl": ["32px", "1.1"],
        "3xl": ["48px", "1.0"],
      },
      borderRadius: {
        DEFAULT: "8px",
        sm: "4px",
        lg: "12px",
      },
      animation: {
        "flash-green": "flash-green 200ms ease-out",
        "flash-red": "flash-red 200ms ease-out",
        "slide-in": "slide-in 300ms ease-out",
        "count-up": "count-up 800ms ease-out",
      },
      keyframes: {
        "flash-green": {
          "0%": { backgroundColor: "rgba(34,197,94,0.3)" },
          "100%": { backgroundColor: "transparent" },
        },
        "flash-red": {
          "0%": { backgroundColor: "rgba(239,68,68,0.3)" },
          "100%": { backgroundColor: "transparent" },
        },
        "slide-in": {
          "0%": { transform: "translateY(-16px)", opacity: "0" },
          "100%": { transform: "translateY(0)", opacity: "1" },
        },
      },
    },
  },
  plugins: [],
};
