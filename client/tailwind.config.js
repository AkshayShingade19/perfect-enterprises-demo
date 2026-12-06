/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'ui-sans-serif', 'system-ui', '-apple-system', 'Segoe UI', 'sans-serif'],
      },
      colors: {
        ink: {
          50: '#f4f6fa',
          100: '#e8edf5',
          200: '#cfd9e8',
          300: '#a7b8d1',
          400: '#768db0',
          500: '#526c94',
          600: '#3e5479',
          700: '#2f4162',
          800: '#1d2c47',
          900: '#0b1b34',
          950: '#071225',
        },
        brand: {
          50: '#eff5ff',
          100: '#dbe8fe',
          200: '#bfd7fe',
          300: '#93bbfd',
          400: '#609afa',
          500: '#3b7cf6',
          600: '#2563eb',
          700: '#1d4fd8',
          800: '#1e40af',
          900: '#1e3a8a',
        },
        canvas: '#f5f7fb',
      },
      boxShadow: {
        card: '0 1px 2px rgba(11,27,52,0.04), 0 8px 24px -12px rgba(11,27,52,0.16)',
        pop: '0 12px 40px -12px rgba(11,27,52,0.28)',
      },
      borderRadius: {
        xl2: '1rem',
      },
      keyframes: {
        'fade-in': { from: { opacity: '0' }, to: { opacity: '1' } },
        'slide-up': { from: { opacity: '0', transform: 'translateY(8px)' }, to: { opacity: '1', transform: 'translateY(0)' } },
        'scale-in': { from: { opacity: '0', transform: 'scale(.98)' }, to: { opacity: '1', transform: 'scale(1)' } },
      },
      animation: {
        'fade-in': 'fade-in .18s ease-out',
        'slide-up': 'slide-up .22s ease-out',
        'scale-in': 'scale-in .15s ease-out',
      },
    },
  },
  plugins: [],
};
