import { defineConfig } from '@terrazzo/cli';
import css from '../../../dist/index.js';

export default defineConfig({
  tokens: ['./resolver.json'],
  outDir: '.',
  plugins: [
    css({
      filename: 'dark.css',
      propertyDefinitions: true,
      permutations: [{ input: {}, prepare: (contents) => `:root {\n  ${contents}\n}` }],
    }),
    css({
      filename: 'light.css',
      propertyDefinitions: true,
      permutations: [
        {
          input: { shade: 'light' },
          prepare: (contents) => `[data-shade="light"] {\n  ${contents}\n}`,
        },
      ],
    }),
    {
      name: 'inspect-global-css',
      build({ getTransforms, outputFile }) {
        const value = getTransforms({ format: 'css', id: 'color.text', mode: '.' })[0]?.value;
        outputFile('fallback.css', `:root { --color-text: ${value}; }\n`);
      },
    },
  ],
});
