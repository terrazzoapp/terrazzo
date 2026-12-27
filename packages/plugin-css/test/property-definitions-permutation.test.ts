import { build, defineConfig, parse } from '@terrazzo/parser';
import { describe, expect, it } from 'vitest';
import cssPlugin, { type Permutation } from '../src/index.js';

const resolverSource = {
  version: '2025.10',
  resolutionOrder: [{ $ref: '#/sets/base' }, { $ref: '#/modifiers/shade' }],
  sets: {
    base: {
      sources: [
        {
          color: {
            surface: { $type: 'color', $value: { colorSpace: 'srgb', components: [1, 1, 1] } },
          },
        },
      ],
    },
  },
  modifiers: {
    shade: {
      default: 'dark',
      contexts: {
        dark: [
          {
            color: {
              text: { $type: 'color', $value: { colorSpace: 'srgb', components: [0, 0, 0] } },
            },
          },
        ],
        light: [
          {
            color: {
              text: {
                $type: 'color',
                $value: {
                  colorSpace: 'srgb',
                  components: [0.4666666667, 0.4666666667, 0.4666666667],
                },
              },
            },
          },
        ],
      },
    },
  },
};

describe('property definitions in split CSS outputs', () => {
  it.each([false, true])('use each output’s permutation (reverse=%s)', async (reverse) => {
    const plugins = [
      cssPlugin({
        filename: 'dark.css',
        propertyDefinitions: true,
        permutations: [{ input: {}, prepare: (css) => `:root {\n${css}\n}` }],
      }),
      cssPlugin({
        filename: 'light.css',
        propertyDefinitions: true,
        permutations: [
          { input: { shade: 'light' }, prepare: (css) => `[data-shade="light"] {\n${css}\n}` },
        ],
      }),
    ];
    if (reverse) {
      plugins.reverse();
    }

    let globalText: string | Record<string, string> | undefined;
    const config = defineConfig(
      {
        plugins: [
          ...plugins,
          {
            name: 'inspect-global-css',
            build({ getTransforms }) {
              globalText = getTransforms({ format: 'css', id: 'color.text', mode: '.' })[0]?.value;
            },
          },
        ],
      },
      { cwd: new URL('http://localhost:8080') },
    );
    const { tokens, resolver, sources } = await parse(
      { filename: new URL('fs://tokens.resolver.json'), src: resolverSource },
      { config },
    );
    const result = await build(tokens, { resolver, sources, config });
    const dark = result.outputFiles.find((file) => file.filename === 'dark.css')?.contents;
    const light = result.outputFiles.find((file) => file.filename === 'light.css')?.contents;
    expect(dark).toContain('initial-value: rgb(0% 0% 0%);');
    expect(dark).toContain('--color-text: rgb(0% 0% 0%);');
    expect(light).toContain('initial-value: rgb(46.667% 46.667% 46.667%);');
    expect(light).toContain('--color-text: rgb(46.667% 46.667% 46.667%);');
    expect(globalText).toBe('rgb(0% 0% 0%)');
  });
  it.each([false, true])(
    'preserves the single-output default fallback (explicit=%s)',
    async (explicit) => {
      const permutations: Permutation[] = [
        { input: { shade: 'light' }, prepare: (css) => `[data-shade="light"] {\n${css}\n}` },
      ];
      if (explicit) {
        permutations.push({ input: {}, prepare: (css) => `:root {\n${css}\n}` });
      }
      let globalText: string | Record<string, string> | undefined;
      const config = defineConfig(
        {
          plugins: [
            cssPlugin({ propertyDefinitions: true, permutations }),
            {
              name: 'inspect-global-css',
              build({ getTransforms }) {
                globalText = getTransforms({ format: 'css', id: 'color.text', mode: '.' })[0]
                  ?.value;
              },
            },
          ],
        },
        { cwd: new URL('http://localhost:8080') },
      );
      const { tokens, resolver, sources } = await parse(
        { filename: new URL('fs://tokens.resolver.json'), src: resolverSource },
        { config },
      );
      const result = await build(tokens, { resolver, sources, config });
      const css = result.outputFiles.find((file) => file.filename === 'index.css')?.contents;
      const expected = explicit ? 'rgb(0% 0% 0%)' : 'rgb(46.667% 46.667% 46.667%)';
      expect(css).toContain(`initial-value: ${expected};`);
      expect(globalText).toBe(expected);
    },
  );
});
