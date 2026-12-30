import { expect, it } from 'vitest';
import defineConfig from '../src/config.js';
import parse from '../src/parse/index.js';

const filename = new URL('./example.resolver.json', import.meta.url);

it('replaces a color in a modifier without inheriting alpha or hex from the base set', async () => {
  const gray = { colorSpace: 'srgb', components: [0.5, 0.5, 0.5], alpha: 0.74, hex: '#808080' };
  const black = { colorSpace: 'srgb', components: [0, 0, 0] };
  const palette = { $type: 'color', ink: { $value: gray }, text: { $value: '{palette.ink}' } };
  const src = JSON.stringify({
    version: '2025.10',
    sets: { base: { sources: [{ palette }] } },
    modifiers: {
      brand: {
        default: 'none',
        contexts: { none: [], on: [{ palette: { ink: { $value: black } } }] },
      },
    },
    resolutionOrder: [{ $ref: '#/sets/base' }, { $ref: '#/modifiers/brand' }],
  });
  const { resolver } = await parse([{ filename, src }], {
    config: defineConfig({}, { cwd: filename }),
  });
  const tokens = resolver.apply({ brand: 'on' });
  expect(tokens['palette.ink']!.$value).toEqual({ ...black, alpha: 1 });
  expect(tokens['palette.text']!.$value).toEqual({ ...black, alpha: 1 });
  expect(resolver.apply({})['palette.ink']!.$value).toEqual(gray);
});

it('replaces composite values across sources of the same set', async () => {
  const zero = { value: 0, unit: 'px' };
  const color = { colorSpace: 'srgb', components: [0, 0, 0] };
  const shadow = { color, offsetX: zero, offsetY: zero, blur: zero, spread: zero };
  const src = JSON.stringify({
    version: '2025.10',
    sets: {
      base: {
        sources: [
          { card: { $type: 'shadow', $value: { ...shadow, inset: true } } },
          { card: { $type: 'shadow', $value: shadow } },
        ],
      },
    },
    resolutionOrder: [{ $ref: '#/sets/base' }],
  });
  const { tokens } = await parse([{ filename, src }], {
    config: defineConfig({}, { cwd: filename }),
  });
  expect(tokens.card!.$value).toEqual([{ ...shadow, color: { ...color, alpha: 1 }, inset: false }]);
});
