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
          purple: '#46178F',
          darkPurple: '#25076B',
          violet: '#864CBF',
          red: '#E21B3C',
          redDark: '#B0102A',
          blue: '#1368CE',
          blueDark: '#0D4B96',
          yellow: '#D89E00',
          yellowDark: '#A37700',
          green: '#26890C',
          greenDark: '#1A6107',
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
