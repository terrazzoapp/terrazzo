import { defineConfig } from "@terrazzo/cli";
import js from '../../../dist/index.js'

export default defineConfig({
  tokens: 'tokens.resolver.json',
  outDir: '.',
  plugins: [js({ filename: 'actual.js', contexts: { brand: ['a', 'b'] } })],
  lint: {
    rules: {
      'core/consistent-naming': 'off',
    },
  }
})
