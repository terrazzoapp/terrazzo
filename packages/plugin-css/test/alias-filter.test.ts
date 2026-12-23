import { build, defineConfig, parse } from '@terrazzo/parser';
import { expect, it } from 'vitest';
import css from '../src/index.js';

const signal = { colorSpace: 'oklch', components: [0.7, 0.25, 150] };
const tokens = {
  color: { signal: { $type: 'color', $value: signal } },
  semantic: { highlight: { $type: 'color', $value: '{color.signal}' } },
};

it.each(['include', 'exclude', 'permutation', 'legacy'] as const)(
  'keeps filtered aliases out of all color gamuts (%s)',
  async (filter) => {
    const legacy = filter === 'legacy';
    const permutations = legacy
      ? undefined
      : [
          {
            input: { theme: 'light' },
            prepare: (contents: string) => `:root {\n  ${contents}\n}`,
          },
        ];
    const config = defineConfig(
      {
        plugins: [
          css({
            filename: 'foundation.css',
            include: filter === 'include' ? ['color.**'] : undefined,
            exclude: filter === 'exclude' || legacy ? ['semantic.**'] : undefined,
            permutations:
              filter === 'permutation'
                ? permutations?.map((p) => ({ ...p, exclude: ['semantic.**'] }))
                : permutations,
            modeSelectors: legacy ? [{ mode: 'dark', selectors: ['.dark'] }] : undefined,
          }),
          css({ filename: 'semantic.css', include: ['semantic.**'], permutations }),
        ],
      },
      { cwd: new URL('./', import.meta.url) },
    );
    const src = legacy
      ? {
          ...tokens,
          color: {
            signal: {
              ...tokens.color.signal,
              $extensions: { mode: { dark: { ...signal, components: [0.6, 0.25, 150] } } },
            },
          },
        }
      : {
          version: '2025.10',
          sets: { base: { sources: [tokens] } },
          modifiers: { theme: { default: 'light', contexts: { light: [], dark: [] } } },
          resolutionOrder: [{ $ref: '#/sets/base' }, { $ref: '#/modifiers/theme' }],
        };
    const filename = new URL(legacy ? 'tokens.json' : 'tokens.resolver.json', import.meta.url);
    const parsed = await parse({ filename, src }, { config });
    const { outputFiles } = await build(parsed.tokens, {
      config,
      resolver: parsed.resolver,
      sources: parsed.sources,
    });
    const foundation = outputFiles
      .find((f) => f.filename === 'foundation.css')!
      .contents.toString();
    const semantic = outputFiles.find((f) => f.filename === 'semantic.css')!.contents.toString();
    expect(semantic).toContain('--semantic-highlight: var(--color-signal)');
    expect(foundation.match(/--color-signal:/g)).toHaveLength(legacy ? 6 : 3);
    expect(foundation).not.toContain('--semantic-highlight');
  },
);
