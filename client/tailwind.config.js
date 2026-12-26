/** Tailwind scans these paths for class names to generate CSS for. */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        ink: 'rgb(var(--qf-ink) / <alpha-value>)',
        surface: 'rgb(var(--qf-surface) / <alpha-value>)',
        surface2: 'rgb(var(--qf-surface2) / <alpha-value>)',
        border: 'rgb(var(--qf-border) / <alpha-value>)',
        fg: 'rgb(var(--qf-fg) / <alpha-value>)',
        accent: 'rgb(var(--qf-accent) / <alpha-value>)',
        'on-accent': 'rgb(var(--qf-on-accent) / <alpha-value>)',
        accent2: 'rgb(var(--qf-accent2) / <alpha-value>)',
        danger: 'rgb(var(--qf-danger) / <alpha-value>)',
        muted: 'rgb(var(--qf-muted) / <alpha-value>)',
      },
      fontFamily: {
        display: ['"Space Grotesk"', 'sans-serif'],
        body: ['"Inter"', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'monospace'],
      },
    },
  },
  plugins: [],
};
