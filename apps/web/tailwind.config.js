/** @type {import('tailwindcss').Config} */

// Every colour is a semantic token backed by a CSS variable (see src/index.css),
// so a component says what a colour is for (`bg-surface`, `text-ink-muted`) and
// the theme decides what it looks like. The variables hold space-separated RGB
// channels so opacity modifiers such as `bg-subtle/50` keep working.
const token = (name) => `rgb(var(--c-${name}) / <alpha-value>)`;

export default {
  darkMode: "class",
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      colors: {
        // Backgrounds, from the page outward.
        page: token("page"),
        surface: token("surface"),
        subtle: token("subtle"),
        card: token("card"),
        input: token("input"),
        hover: token("hover"),
        // Hairlines.
        line: {
          DEFAULT: token("line"),
          subtle: token("line-subtle"),
          soft: token("line-soft"),
          strong: token("line-strong"),
        },
        // Text.
        ink: {
          DEFAULT: token("ink"),
          secondary: token("ink-secondary"),
          muted: token("ink-muted"),
        },
        // The one interactive colour: primary buttons, focus and selection.
        accent: {
          DEFAULT: token("accent"),
          hover: token("accent-hover"),
          fg: token("accent-fg"),
        },
        focus: token("focus"),
        // Finished work, a passed build, a deployment that is out.
        cool: token("cool"),
        danger: token("danger"),
        warn: token("warn"),
        // Dimmer behind modals. Carries its own alpha.
        scrim: "var(--c-scrim)",
      },
      // Archivo is variable, so these values render as written.
      fontWeight: {
        normal: "400",
        medium: "500",
        semibold: "600",
        bold: "680",
      },
      fontFamily: {
        sans: [
          "Archivo",
          "ui-sans-serif",
          "system-ui",
          "-apple-system",
          "BlinkMacSystemFont",
          "Segoe UI",
          "sans-serif",
        ],
        mono: [
          "Geist Mono",
          "ui-monospace",
          "Menlo",
          "Monaco",
          "Consolas",
          "monospace",
        ],
        // Page titles and the wordmark, in the wide cut (see .font-display in index.css).
        display: ["Archivo", "ui-sans-serif", "system-ui", "sans-serif"],
      },
      boxShadow: {
        xs: "0 1px 2px 0 rgba(0, 0, 0, 0.03)",
        sm: "0 1px 3px 0 rgba(0, 0, 0, 0.05), 0 1px 2px -1px rgba(0, 0, 0, 0.05)",
      },
    },
  },
  plugins: [],
};
