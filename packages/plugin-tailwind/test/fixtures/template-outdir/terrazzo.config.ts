import { defineConfig } from '@terrazzo/cli';
import css from '@terrazzo/plugin-css';
import tailwind from '../../../dist/index.js';

export default defineConfig({
  outDir: './nested/',
  lint: {
    rules: {
      'core/consistent-naming': 'off',
    },
  },
  plugins: [
    css({ skipBuild: true }),
    tailwind({
      template: './templates/tailwind.template.css',
      filename: 'actual.css',
      theme: {
        color: {
          blue: ['color.blue.**'],
        },
      },
    }),
  ],
});
