import { defineConfig } from '../../../dist/index.js';

// Not named terrazzo.config.*, and the tokens file is not tokens.json, so
// neither default can stand in for this file: the build only succeeds if
// `--config my.config.js` itself is loaded.
export default defineConfig({
  tokens: ['./my-tokens.json'],
  outDir: '.',
  plugins: [
    {
      name: 'test-config-relative',
      async build({ tokens, outputFile }) {
        outputFile('actual.json', JSON.stringify(Object.keys(tokens)));
      },
    },
  ],
});
