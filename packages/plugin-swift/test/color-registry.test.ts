import { createRequire } from 'node:module';
import { build, defineConfig, parse } from '@terrazzo/parser';
import { expect, it, vi } from 'vitest';
import swift from '../src/index.js';

// Load token-tools outside Vitest so its color-space registrations stay in its own module graph.
vi.mock('@terrazzo/token-tools', () => createRequire(import.meta.url)('@terrazzo/token-tools'));
vi.mock('colorjs.io/fn', () => createRequire(import.meta.url)('colorjs.io/fn'));
vi.mock('colorjs.io', () => ({ default: createRequire(import.meta.url)('colorjs.io').default }));

it('converts an sRGB token with a separate Color.js instance', async () => {
  const config = defineConfig({ plugins: [swift()] }, { cwd: new URL('./', import.meta.url) });
  const src = JSON.stringify({
    red: { $type: 'color', $value: { colorSpace: 'srgb', components: [1, 0, 0], alpha: 0.5 } },
  });
  const { tokens, resolver, sources } = await parse(
    [{ filename: new URL('file:///tokens.json'), src }],
    { config },
  );
  const { outputFiles } = await build(tokens, { config, resolver, sources });
  const asset = outputFiles.find(
    (file) => file.filename === 'Tokens.xcassets/red.colorset/Contents.json',
  );
  expect(JSON.parse(String(asset?.contents)).colors[0].color).toEqual({
    'color-space': 'display-p3',
    components: { red: '0.917488', green: '0.200287', blue: '0.138561', alpha: '0.5' },
  });
});
