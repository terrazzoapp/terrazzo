import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from '@terrazzo/parser';
import css from '@terrazzo/plugin-css';
import { execaNode } from 'execa';
import { describe, expect, test, vi } from 'vitest';
import tailwind from '../src/index.js';

const cmd = '../../../../cli/bin/cli.js';

describe('template path resolution', () => {
  test('resolves relative to project cwd when outDir differs (#718)', async () => {
    const cwd = new URL('./fixtures/template-outdir/', import.meta.url);
    await execaNode({ cwd })`${cmd} build`;

    const actual = fs
      .readFileSync(new URL('./nested/actual.css', cwd), 'utf8')
      .replaceAll('\r\n', '\n');
    const want = fileURLToPath(new URL('./want.css', cwd));
    await expect(actual).toMatchFileSnapshot(want);
  });

  test('reports missing template relative to project cwd when outDir differs', () => {
    const cwd = new URL('./fixtures/template-outdir/', import.meta.url);
    expect(() =>
      defineConfig(
        {
          outDir: './nested/',
          plugins: [
            css({ skipBuild: true }),
            tailwind({
              template: './missing.css',
              theme: {},
            }),
          ],
        },
        { cwd },
      ),
    ).toThrowError(/Could not locate template "\.\/missing\.css"/);
  });

  test('falls back to outDir when plugin context has no cwd (older parser)', async () => {
    const plugin = tailwind({
      template: '../templates/tailwind.template.css',
      theme: {},
    });
    const outDir = new URL('./fixtures/template-outdir/nested/', import.meta.url);
    const logger = { error: vi.fn(), warn: vi.fn() };
    expect(() =>
      plugin.config?.(
        { outDir, plugins: [{ name: '@terrazzo/plugin-css' }] } as any,
        { logger } as any,
      ),
    ).not.toThrow();
    expect(logger.error).not.toHaveBeenCalled();

    await plugin.transform?.({
      context: { logger },
      getTransforms: () => [],
      setTransform: vi.fn(),
    } as any);
    let output = '';
    await plugin.build?.({
      getTransforms: () => [],
      outputFile: (_filename: string, contents: string) => {
        output = contents;
      },
    } as any);
    expect(output).toContain('template: ../templates/tailwind.template.css');
  });

  test('treats a file URL cwd as its containing directory', () => {
    const cwd = new URL('./fixtures/template-outdir/terrazzo.config.ts', import.meta.url);
    expect(() =>
      defineConfig(
        {
          outDir: './nested/',
          plugins: [
            css({ skipBuild: true }),
            tailwind({
              template: './templates/tailwind.template.css',
              theme: {},
            }),
          ],
        },
        { cwd },
      ),
    ).not.toThrow();
  });
});
