/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        canvas: 'oklch(var(--canvas) / <alpha-value>)',
        surface: 'oklch(var(--surface) / <alpha-value>)',
        ink: 'oklch(var(--ink) / <alpha-value>)',
        muted: 'oklch(var(--muted) / <alpha-value>)',
        line: 'oklch(var(--line) / <alpha-value>)',
        primary: 'oklch(var(--primary) / <alpha-value>)',
        'on-primary': 'oklch(var(--on-primary) / <alpha-value>)',
        'primary-dark': 'oklch(var(--primary-dark) / <alpha-value>)',
        accent: 'oklch(var(--accent) / <alpha-value>)',
        wash: 'oklch(var(--wash) / <alpha-value>)',
      },
      fontFamily: {
        sans: ['"Avenir Next"', '"PingFang SC"', '"Microsoft YaHei"', 'sans-serif'],
        display: ['"Songti SC"', '"Noto Serif CJK SC"', 'STSong', 'serif'],
      },
      boxShadow: {
        card: '0 8px 28px rgba(33, 55, 43, 0.06)',
        float: '0 12px 36px rgba(26, 61, 45, 0.2)',
      },
    },
  },
  plugins: [],
}
