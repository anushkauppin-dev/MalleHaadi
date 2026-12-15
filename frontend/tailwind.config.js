/** MalleHaadi design tokens — derived from the reference images (light, plain-language, deep-teal brand).
 *  Token NAMES are shared by all frontend agents; values may be refined by the owner of this file (agent A). */
/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Inter"', 'system-ui', 'sans-serif'],
        display: ['"Sora"', '"Inter"', 'system-ui', 'sans-serif'],
      },
      colors: {
        surface: '#eef5f6',            // page background (pale blue-grey)
        card: '#ffffff',
        field: '#e6f0f1',              // input background
        line: '#d3e2e5',               // borders / dividers
        brand: { 50: '#eaf6f8', 100: '#cfe9ee', 200: '#a3d3dd', 300: '#6fb5c4', 400: '#3f93a6', 500: '#1f6f84', 600: '#0e5568', 700: '#0a4456', 800: '#083645', 900: '#062a36', 950: '#041d26' },
        ink: { DEFAULT: '#0b3b47', soft: '#42616b', mute: '#6f8790' },   // text
        clear: { DEFAULT: '#0f9d74', soft: '#d9f1e8', strong: '#0a7556' },
        blocked: { DEFAULT: '#d6452d', soft: '#fbe3de', strong: '#a8301c' },
        uncertain: { DEFAULT: '#d98a1b', soft: '#fcefd3', strong: '#8f5a08' },
        unknown: { DEFAULT: '#6b7d86', soft: '#e3eaec', strong: '#475860' },
        rain: { DEFAULT: '#2f80c9', soft: '#dcebf8', strong: '#1d5c97' },
        hist: { DEFAULT: '#7a5bd1', soft: '#e9e3f8', strong: '#563ba3' },
        report: { DEFAULT: '#d6457a', soft: '#fbe3ec', strong: '#a52c58' },
      },
      borderRadius: { xl2: '1.25rem' },
      boxShadow: {
        card: '0 1px 2px rgba(11,59,71,.06), 0 8px 24px -12px rgba(11,59,71,.18)',
        float: '0 12px 40px -12px rgba(6,42,54,.35)',
      },
      keyframes: {
        'fade-in': { from: { opacity: 0 }, to: { opacity: 1 } },
        'slide-up': { from: { opacity: 0, transform: 'translateY(10px)' }, to: { opacity: 1, transform: 'none' } },
        'slide-left': { from: { opacity: 0, transform: 'translateX(14px)' }, to: { opacity: 1, transform: 'none' } },
        shimmer: { '0%': { backgroundPosition: '-200% 0' }, '100%': { backgroundPosition: '200% 0' } },
        rain: { from: { transform: 'translate3d(0,-20vh,0)' }, to: { transform: 'translate3d(-6vw,120vh,0)' } },
        draw: { to: { strokeDashoffset: 0 } },
      },
      animation: {
        'fade-in': 'fade-in .25s ease-out both',
        'slide-up': 'slide-up .3s cubic-bezier(.2,.8,.2,1) both',
        'slide-left': 'slide-left .3s cubic-bezier(.2,.8,.2,1) both',
        shimmer: 'shimmer 1.6s linear infinite',
        draw: 'draw 1.8s ease-out forwards',
      },
    },
  },
  plugins: [],
}
