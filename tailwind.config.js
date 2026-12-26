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
        sans: ['"Avenir Next"', '"Noto Sans SC"', '"Source Han Sans SC"', '"PingFang SC"', '"Microsoft YaHei"', 'sans-serif'],
        display: ['"Noto Serif SC"', '"Source Han Serif SC"', '"Songti SC"', '"Noto Serif CJK SC"', 'STSong', 'SimSun', 'serif'],
      },
      boxShadow: {
        card: '0 3px 5px oklch(0.29 0.035 155 / 0.025), 0 8px 24px oklch(0.29 0.035 155 / 0.05)',
        float: '0 20px 55px oklch(0.25 0.055 155 / 0.18)',
      },
    },
  },
  plugins: [],
}
