import { describe, expect, it, vi } from 'vitest';
import { build, defineConfig, parse } from '../src/index.js';

const light = { colorSpace: 'srgb', components: [0, 0.1, 0.34] };
const dark = { colorSpace: 'srgb', components: [0.93, 0.93, 0.93] };

const resolverSource = {
  version: '2025.10',
  sets: {
    base: {
      sources: [
        {
          color: {
            $type: 'color',
            brandBlue: { $value: light },
            lightGray: { $value: dark },
          },
        },
      ],
    },
  },
  modifiers: {
    theme: {
      default: 'light',
      contexts: {
        light: [{ theme: { fgBrand: { $type: 'color', $value: '{color.brandBlue}' } } }],
        dark: [{ theme: { fgBrand: { $type: 'color', $value: '{color.lightGray}' } } }],
      },
    },
  },
  resolutionOrder: [{ $ref: '#/sets/base' }, { $ref: '#/modifiers/theme' }],
};

describe('getTransforms resolver token metadata', () => {
  it('returns the token belonging to the requested permutation', async () => {
    const config = defineConfig(
      {
        plugins: [
          {
            name: 'permutation-token-test',
            transform({ setTransform }) {
              for (const theme of ['light', 'dark']) {
                setTransform('theme.fgBrand', { format: 'css', input: { theme }, value: theme });
                setTransform('color.brandBlue', { format: 'css', input: { theme }, value: 'blue' });
                setTransform('color.lightGray', { format: 'css', input: { theme }, value: 'gray' });
              }
            },
            build({ getTransforms }) {
              for (const [theme, aliasOf, color] of [
                ['light', 'color.brandBlue', light],
                ['dark', 'color.lightGray', dark],
              ] as const) {
                const transformed = getTransforms({
                  format: 'css',
                  id: 'theme.fgBrand',
                  input: { theme },
                })[0]!;
                expect(transformed.value).toBe(theme);
                expect(transformed.token.aliasOf).toBe(aliasOf);
                expect(transformed.token.aliasChain).toEqual([aliasOf]);
                expect(transformed.token.originalValue?.$value).toBe(`{${aliasOf}}`);
                expect(transformed.token.$value).toEqual({ ...color, alpha: 1 });
              }
            },
          },
        ],
      },
      { cwd: new URL(import.meta.url) },
    );
    const { tokens, resolver, sources } = await parse(
      [{ filename: new URL('file:///resolver.json'), src: JSON.stringify(resolverSource) }],
      { config },
    );
    // Lookups for the six transforms must not re-apply the resolver for every token.
    const apply = vi.spyOn(resolver, 'apply');
    await build(tokens, { config, resolver, sources });
    expect(apply.mock.calls.length).toBeLessThanOrEqual(2);
  });

  it('keeps original token metadata for legacy and empty inputs', async () => {
    const config = defineConfig(
      {
        plugins: [
          {
            name: 'legacy-token-test',
            transform({ setTransform }) {
              setTransform('color.foreground', { format: 'empty', input: {}, value: 'empty' });
              setTransform('color.foreground', { format: 'legacy', mode: '.', value: 'legacy' });
            },
            build({ getTransforms }) {
              const empty = getTransforms({ format: 'empty', input: {} })[0]!;
              const legacy = getTransforms({ format: 'legacy', input: { tzMode: '.' } })[0]!;
              for (const transformed of [empty, legacy]) {
                expect(transformed.token.aliasOf).toBe('color.brandBlue');
                expect(transformed.token.originalValue?.$value).toBe('{color.brandBlue}');
              }
            },
          },
        ],
      },
      { cwd: new URL(import.meta.url) },
    );
    const { tokens, resolver, sources } = await parse(
      [
        {
          filename: new URL('file:///tokens.json'),
          src: {
            color: {
              $type: 'color',
              brandBlue: { $value: light },
              foreground: { $value: '{color.brandBlue}' },
            },
          },
        },
      ],
      { config },
    );
    await build(tokens, { config, resolver, sources });
  });
});
