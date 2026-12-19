// Flint Protocol — Tailwind CSS Theme Extension (for apps/web/tailwind.config.ts)
export const flintTheme = {
  extend: {
    colors: {
      flint: {
        indigo: '#312E81',
        'deep-orbit': '#1E1B4B',
        periwinkle: '#6366F1',
        coral: '#FB7185',
        apricot: '#FDBA74',
        porcelain: '#F7F8FC',
        border: '#E2E5F3',
        muted: '#5B6082',
        solvency: '#0D9488',
      },
    },
    fontFamily: {
      logo: ['Audiowide', 'sans-serif'],
      sans: ['Schibsted Grotesk', 'sans-serif'],
      mono: ['Azeret Mono', 'monospace'],
    },
    backgroundImage: {
      'flint-spark': 'linear-gradient(135deg, #FB7185 0%, #FDBA74 100%)',
      'flint-orbit': 'linear-gradient(135deg, #312E81 0%, #6366F1 100%)',
    },
  },
};
