/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx,ts,tsx}'],
  theme: {
    extend: {
      colors: {
        'navy': '#0A0E1A',
        'violet': '#7B2FBE',
        'cyan-qv': '#00D4FF',
        'navy-light': '#141828',
        'navy-mid': '#1E2438',
        'violet-light': '#9B4FDE',
        'cyan-dim': '#00A8CC',
      },
      fontFamily: {
        mono: ['JetBrains Mono', 'Fira Code', 'monospace'],
      },
    },
  },
  plugins: [],
}
