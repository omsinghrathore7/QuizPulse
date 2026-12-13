import type { Config } from 'tailwindcss';

const config: Config = {
  content: [
    './src/pages/**/*.{js,ts,jsx,tsx,mdx}',
    './src/components/**/*.{js,ts,jsx,tsx,mdx}',
    './src/app/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  theme: {
    extend: {
      colors: {
        kahoot: {
          purple: '#0F4C81',
          darkPurple: '#072448',
          violet: '#0EA5E9',
          red: '#E11D48',
          redDark: '#9F1239',
          blue: '#0284C7',
          blueDark: '#0369A1',
          yellow: '#D97706',
          yellowDark: '#B45309',
          green: '#059669',
          greenDark: '#047857',
        },
      },
      boxShadow: {
        'btn-3d': '0 6px 0 0 rgba(0, 0, 0, 0.25)',
        'btn-3d-sm': '0 4px 0 0 rgba(0, 0, 0, 0.25)',
      },
      animation: {
        'pulse-slow': 'pulse 3s cubic-bezier(0.4, 0, 0.6, 1) infinite',
      },
    },
  },
  plugins: [],
};

export default config;
