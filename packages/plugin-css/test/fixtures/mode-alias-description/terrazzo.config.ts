import { defineConfig } from '@terrazzo/cli';
import css from '../../../src/index.js';

export default defineConfig({
  outDir: '.',
  plugins: [
    css({
      filename: 'index.css',
      modeSelectors: [
        { mode: 'light', selectors: ['[data-theme="light"]'] },
        { mode: 'dark', selectors: ['[data-theme="dark"]'] },
      ],
    }),
  ],
});
