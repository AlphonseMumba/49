/** Jetons de design extraits de l'export Stitch « Royal Noir Mystique ». */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        background: '#131317',
        surface: '#131317',
        'surface-lowest': '#0e0e12',
        'surface-low': '#1b1b1f',
        'surface-container': '#1f1f23',
        'surface-high': '#2a292e',
        'surface-highest': '#353439',
        primary: '#f2ca50',
        'primary-container': '#d4af37',
        'on-primary': '#3c2f00',
        'on-surface': '#e4e1e7',
        'on-surface-variant': '#d0c5af',
        outline: '#99907c',
        'outline-variant': '#4d4635',
        secondary: '#ffb3b4',
        'secondary-container': '#ac012c',
        error: '#ffb4ab',
        'error-container': '#93000a',
        ivory: '#f6efdc',
        ink: '#1b1c1a',
        ruby: '#b3122f',
      },
      fontFamily: {
        serif: ['"Playfair Display"', 'Georgia', 'serif'],
        sans: ['"Plus Jakarta Sans"', 'system-ui', '-apple-system', 'Segoe UI', 'sans-serif'],
      },
      keyframes: {
        flash: { '0%': { opacity: 0 }, '15%': { opacity: 1 }, '100%': { opacity: 0 } },
        dangerPulse: { '0%,100%': { opacity: 1 }, '50%': { opacity: 0.55 } },
      },
      animation: { flash: 'flash 2.2s ease-out forwards', danger: 'dangerPulse 1.1s ease-in-out infinite' },
    },
  },
  plugins: [],
};
