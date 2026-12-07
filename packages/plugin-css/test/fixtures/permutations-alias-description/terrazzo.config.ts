import { defineConfig } from '@terrazzo/cli';
import css from '../../../src/index.js';

export default defineConfig({
  tokens: ['resolver.json'],
  outDir: '.',
  plugins: [
    css({
      filename: 'index.css',
      permutations: [
        {
          input: { theme: 'light' },
          prepare: (contents) => `:root {\n  ${contents}\n}`,
        },
        {
          input: { theme: 'dark' },
          prepare: (contents) => `[data-theme="dark"] {\n  ${contents}\n}`,
        },
      ],
    }),
  ],
});
