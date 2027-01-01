import type { Config } from 'tailwindcss';

const config: Config = {
  darkMode: 'class',
  content: [
    './src/pages/**/*.{js,ts,jsx,tsx,mdx}',
    './src/components/**/*.{js,ts,jsx,tsx,mdx}',
    './src/app/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ['var(--font-inter)', 'system-ui', 'sans-serif'],
        display: ['var(--font-plus-jakarta)', 'system-ui', 'sans-serif'],
        mono: ['var(--font-jetbrains-mono)', 'ui-monospace', 'monospace'],
      },
      colors: {
        canvas: 'var(--bg-canvas)',
        surface: 'var(--bg-surface)',
        elevated: 'var(--bg-elevated)',
        subtle: 'var(--bg-subtle)',
        line: 'var(--border-subtle)',
        'line-strong': 'var(--border-strong)',
        ink: 'var(--text-primary)',
        'ink-secondary': 'var(--text-secondary)',
        'ink-muted': 'var(--text-muted)',
        accent: {
          DEFAULT: 'var(--accent)',
          hover: 'var(--accent-hover)',
          soft: 'var(--accent-soft)',
        },
        correct: {
          bg: 'var(--correct-bg)',
          border: 'var(--correct-border)',
          text: 'var(--correct-text)',
        },
        wrong: {
          bg: 'var(--wrong-bg)',
          border: 'var(--wrong-border)',
          text: 'var(--wrong-text)',
        },
        pyq: {
          bg: 'var(--pyq-bg)',
          text: 'var(--pyq-text)',
          border: 'var(--pyq-border)',
        },
      },
      keyframes: {
        shake: {
          '0%, 100%': { transform: 'translateX(0)' },
          '20%': { transform: 'translateX(-6px)' },
          '40%': { transform: 'translateX(6px)' },
          '60%': { transform: 'translateX(-4px)' },
          '80%': { transform: 'translateX(4px)' },
        },
        floatUp: {
          '0%': { opacity: '0', transform: 'translateY(8px) scale(0.95)' },
          '20%': { opacity: '1', transform: 'translateY(-4px) scale(1)' },
          '80%': { opacity: '1', transform: 'translateY(-22px) scale(1)' },
          '100%': { opacity: '0', transform: 'translateY(-36px) scale(0.96)' },
        },
      },
      animation: {
        shake: 'shake 0.36s cubic-bezier(0.36, 0.07, 0.19, 0.97) both',
        'float-up': 'floatUp 1.05s cubic-bezier(0.22, 1, 0.36, 1) forwards',
      },
    },
  },
  plugins: [],
};

export default config;
