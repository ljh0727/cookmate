/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        canvas: 'oklch(0.972 0.009 115 / <alpha-value>)',
        surface: 'oklch(0.994 0.004 95 / <alpha-value>)',
        ink: 'oklch(0.29 0.035 155 / <alpha-value>)',
        muted: 'oklch(0.52 0.025 145 / <alpha-value>)',
        line: 'oklch(0.89 0.018 125 / <alpha-value>)',
        primary: 'oklch(0.43 0.085 155 / <alpha-value>)',
        'primary-dark': 'oklch(0.35 0.07 155 / <alpha-value>)',
        accent: 'oklch(0.68 0.16 45 / <alpha-value>)',
        wash: 'oklch(0.94 0.025 130 / <alpha-value>)',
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
