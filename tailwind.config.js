/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: [
    './index.html',
    './src/**/*.{js,ts,jsx,tsx}'
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Plus Jakarta Sans"', '"Segoe UI"', 'sans-serif']
      },
      colors: {
        canvas: 'var(--bg-canvas)',
        card: 'var(--surface-card)',
        subtle: 'var(--surface-subtle)',
        'border-soft': 'var(--border-soft)',
        sidebar: {
          DEFAULT: 'var(--sidebar-bg)',
          hover: 'var(--sidebar-hover)'
        },
        'brand-orange': {
          DEFAULT: 'var(--brand-orange)',
          hover: 'var(--brand-orange-hover)'
        },
        'brand-navy': {
          DEFAULT: 'var(--brand-navy)',
          dark: 'var(--brand-navy-dark)'
        },
        'accent-teal': 'var(--accent-teal)',
        'accent-mustard': 'var(--accent-mustard)',
        'accent-periwinkle': 'var(--accent-periwinkle)',
        'text-primary': 'var(--text-primary)',
        'text-muted': 'var(--text-muted)',
        danger: 'var(--danger)'
      },
      borderRadius: {
        card: '12px',
        control: '8px'
      },
      boxShadow: {
        soft: 'var(--shadow-card)'
      }
    }
  },
  plugins: []
};
