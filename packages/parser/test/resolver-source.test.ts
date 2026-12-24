import { parseRef } from '@terrazzo/json-schema-tools';
import type { TokenNormalized } from '@terrazzo/token-tools';
import { describe, expect, it } from 'vitest';
import { defineConfig, Logger, parse } from '../src/index.js';
import type { ConfigInit } from '../src/types.js';

const cwd = new URL('file:///');

function gray(value: number) {
  return { $type: 'color', $value: { colorSpace: 'srgb', components: [value, value, value] } };
}

async function parseFiles(
  files: Record<string, object>,
  config: ConfigInit | undefined = undefined,
) {
  const text = Object.fromEntries(
    Object.entries(files).map(([name, content]) => [
      `file:///${name}`,
      JSON.stringify(content, null, 2),
    ]),
  );
  const logger = new Logger({ level: 'error' });
  const filename = new URL('file:///tokens.resolver.json');
  const result = await parse([{ filename, src: text[filename.href]! }], {
    config: config ?? defineConfig({}, { cwd }),
    logger,
    // oxlint-disable-next-line require-await
    req: async (url) => text[url.href]!,
  });

  /** Reads what a token says of its own source from the original files */
  function readSource({ source }: TokenNormalized) {
    const { filename: href, node, pointer } = source;
    const src = text[href!]!;
    const file = href!.replace('file:///', '');
    const content = JSON.parse(src.slice(node.loc.start.offset, node.loc.end.offset));
    const target = parseRef(pointer!).subpath!.reduce((obj: any, key) => obj[key], files[file]);
    expect(target).toEqual(content);
    return { file, pointer, content };
  }
  return { ...result, readSource };
}

const themes = {
  'tokens.resolver.json': {
    version: '2025.10',
    sets: {
      base: { sources: [{ $ref: 'base.json' }, { inline: gray(0.1) }] },
    },
    modifiers: {
      theme: {
        contexts: {
          light: [{ $ref: 'light.json' }],
          dark: [{ $ref: 'dark.json' }],
        },
        default: 'light',
      },
    },
    resolutionOrder: [{ $ref: '#/sets/base' }, { $ref: '#/modifiers/theme' }],
  },
  'base.json': { color: { bg: gray(0.5), 'a/b': gray(0.2) } },
  'light.json': { color: { bg: gray(1) } },
  'dark.json': { $description: 'Dark theme', color: { bg: gray(0), glow: gray(0.9) } },
};

describe('token.source with a resolver', () => {
  it('points to the file that sets the value of the token', async () => {
    const { tokens, readSource } = await parseFiles(themes);
    expect(readSource(tokens['color.a/b']!)).toEqual({
      file: 'base.json',
      pointer: '#/color/a~1b',
      content: gray(0.2),
    });
    expect(readSource(tokens['color.bg']!)).toEqual({
      file: 'light.json',
      pointer: '#/color/bg',
      content: gray(1),
    });
  });

  it('points to the file of each context', async () => {
    const { resolver, readSource } = await parseFiles(themes);
    const dark = resolver.apply({ theme: 'dark' });
    expect(readSource(dark['color.bg']!)).toMatchObject({ file: 'dark.json', content: gray(0) });
    expect(readSource(dark['color.glow']!)).toMatchObject({ file: 'dark.json' });
    const light = resolver.apply({ theme: 'light' });
    expect(readSource(light['color.bg']!)).toMatchObject({ file: 'light.json', content: gray(1) });
  });

  it('points inside the resolver for inline tokens', async () => {
    const { tokens, readSource } = await parseFiles(themes);
    expect(readSource(tokens.inline!)).toEqual({
      file: 'tokens.resolver.json',
      pointer: '#/sets/base/sources/1/inline',
      content: gray(0.1),
    });
  });

  it('ignores sources that do not set the value of the token', async () => {
    const { tokens, readSource } = await parseFiles({
      ...themes,
      'light.json': { color: { bg: { $description: 'Background' } } },
    });
    expect(tokens['color.bg']!.$description).toBe('Background');
    expect(readSource(tokens['color.bg']!)).toMatchObject({ file: 'base.json' });
  });

  it('follows references to parts of files and to sets', async () => {
    const { tokens, readSource } = await parseFiles({
      'tokens.resolver.json': {
        version: '2025.10',
        sets: {
          shared: { sources: [{ $ref: 'shared.json' }] },
          base: { sources: [{ $ref: 'brands.json#/acme' }, { $ref: '#/sets/shared' }] },
        },
        resolutionOrder: [{ $ref: '#/sets/base' }],
      },
      'brands.json': { acme: { color: { brand: gray(0.3) } } },
      'shared.json': { space: { sm: { $type: 'number', $value: 4 } } },
    });
    expect(readSource(tokens['color.brand']!)).toMatchObject({
      file: 'brands.json',
      pointer: '#/acme/color/brand',
    });
    expect(readSource(tokens['space.sm']!)).toMatchObject({
      file: 'shared.json',
      pointer: '#/space/sm',
    });
  });

  it('supports files with duplicate keys', async () => {
    const filename = new URL('file:///tokens.resolver.json');
    const src = JSON.stringify({
      version: '2025.10',
      sets: { base: { sources: [{ $ref: 'base.json' }] } },
      resolutionOrder: [{ $ref: '#/sets/base' }],
    });
    const base = `{ "size": { "nested": {} }, "size": { "$type": "number", "$value": 4 } }`;
    const { tokens } = await parse([{ filename, src }], {
      config: defineConfig({}, { cwd }),
      // oxlint-disable-next-line require-await
      req: async () => base,
    });
    expect(tokens.size!.source.node.loc.start.offset).toBe(base.lastIndexOf('{'));
  });

  it('points to the value of each mode', async () => {
    const mode = { compact: { value: 4, unit: 'px' } };
    const gap = { $type: 'dimension', $value: { value: 8, unit: 'px' }, $extensions: { mode } };
    const { tokens } = await parseFiles({ ...themes, 'light.json': { gap } });
    const src = JSON.stringify({ gap }, null, 2);
    const values = Object.entries(tokens.gap!.mode).map(([name, { source }]) => {
      expect(source.filename).toBe('file:///light.json');
      return [
        name,
        JSON.parse(src.slice(source.node.loc.start.offset, source.node.loc.end.offset)),
      ];
    });
    expect(values).toEqual([
      ['.', gap.$value],
      ['compact', mode.compact],
    ]);
  });

  it('returns all files as sources, starting with the resolver', async () => {
    const { sources } = await parseFiles(themes);
    expect(sources.map(({ filename }) => filename!.href)).toEqual([
      'file:///tokens.resolver.json',
      'file:///base.json',
      'file:///light.json',
      'file:///dark.json',
    ]);
  });

  it('shows the token in lint errors', async () => {
    const config = defineConfig(
      { lint: { rules: { 'core/colorspace': ['error', { colorSpace: 'oklch' }] } } },
      { cwd },
    );
    const files = { ...themes, 'base.json': {}, 'light.json': { padding: {}, brand: gray(0.4) } };
    await expect(parseFiles(files, config)).rejects.toThrow(
      /Color brand not in colorspace oklch\s+.*\n\s+2 \|.*"padding"[^>]*> 3 \|\s+"brand": \{/,
    );
  });
});
