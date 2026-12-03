import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build, defineConfig, parse } from '@terrazzo/parser';
import { describe, expect, it } from 'vitest';
import swift from '../src/index.js';

describe('@terrazzo/plugin-swift', () => {
  it('basic', async () => {
    const cwd = new URL('./color/', import.meta.url);
    const config = defineConfig(
      {
        outDir: 'color',
        plugins: [
          swift({
            catalogName: 'Want',
          }),
        ],
      },
      { cwd },
    );
    const tokensJSON = new URL('./tokens.json', cwd);
    const { tokens, resolver, sources } = await parse(
      [{ filename: tokensJSON, src: fs.readFileSync(tokensJSON, 'utf8') }],
      {
        config,
      },
    );
    const result = await build(tokens, { config, resolver, sources });
    for (const { filename, contents } of result.outputFiles) {
      // oxlint-disable-next-line no-await-in-loop
      await expect(contents).toMatchFileSnapshot(fileURLToPath(new URL(filename, cwd)));
      const { colors } = JSON.parse(contents.toString()) as {
        colors?: { color?: { components?: Record<string, string> } }[];
      };
      for (const color of colors ?? []) {
        expect(Object.values(color.color?.components ?? {})).not.toContain('0');
        expect(Object.values(color.color?.components ?? {})).not.toContain('1');
      }
    }
  });

  it('writes Display P3 values, converting from other color spaces', async () => {
    const config = defineConfig({ plugins: [swift()] }, { cwd: new URL('./', import.meta.url) });
    const filename = new URL('file:///tokens.json');
    const src = JSON.stringify({
      color: {
        $type: 'color',
        // The sRGB hex #0090ff. Written unconverted, it would read as a more saturated P3 blue.
        srgb: {
          $value: { colorSpace: 'srgb', components: [0, 0.5647058823529412, 1], hex: '#0090ff' },
        },
        // Already Display P3, so it should come through as authored.
        p3: { $value: { colorSpace: 'display-p3', components: [0.25, 0.5, 0.75] } },
      },
    });
    const { tokens, resolver, sources } = await parse([{ filename, src }], { config });
    const result = await build(tokens, { config, resolver, sources });

    function components(id: string) {
      const file = result.outputFiles.find(
        (f) => f.filename === `Tokens.xcassets/${id}.colorset/Contents.json`,
      );
      const { colors } = JSON.parse(String(file?.contents)) as {
        colors: { color: { components: Record<string, string> } }[];
      };
      const { red, green, blue } = colors[0]!.color.components;
      return [red, green, blue].map(Number);
    }

    const [r1, g1, b1] = components('color.srgb');
    expect(r1).toBeCloseTo(0.246572, 5);
    expect(g1).toBeCloseTo(0.55605, 5);
    expect(b1).toBeCloseTo(0.968903, 5);

    const [r2, g2, b2] = components('color.p3');
    expect(r2).toBeCloseTo(0.25, 5);
    expect(g2).toBeCloseTo(0.5, 5);
    expect(b2).toBeCloseTo(0.75, 5);
  });
});
