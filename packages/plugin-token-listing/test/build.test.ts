import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, defineConfig, type Logger, parse, type Plugin } from '@terrazzo/parser';
import css from '@terrazzo/plugin-css';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import listing, {
  type CustomFunctionParams,
  type ListedToken,
  type TokenListingPluginOptions,
} from '../src/index.js';

function gray(value: number) {
  return { colorSpace: 'srgb', components: [value, value, value] };
}

function alias(id: string) {
  return { $type: 'color', $value: `{${id}}` };
}

function size(value: number) {
  return { $type: 'dimension', $value: { value, unit: 'px' } };
}

function group(name: string, content: object, mode?: object) {
  return { $name: name, ...content, $extensions: { listing: mode ? { mode } : {} } };
}

/** Lists tokens along with their modes and values, for listings that vary by brand and density */
function summarize(data: ListedToken[]) {
  return data.map(({ $name, $value, $extensions }) => {
    const { brand = '*', density = '*' } = $extensions.listing.mode ?? {};
    return `${$name} ${brand} ${density}: ${($value as any).value}`;
  });
}

describe('token-listing plugin - Node.js API', () => {
  const mockLogger: Logger = {
    warn: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    debug: vi.fn(),
    level: 'info' as const,
    debugScope: '',
    errorCount: 0,
    warnCount: 0,
    infoCount: 0,
    debugCount: 0,
    setLevel: vi.fn(),
    stats: vi.fn(),
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  // oxlint-disable-next-line max-params
  async function setupTest(
    cwdPath: string,
    options: TokenListingPluginOptions,
    plugins: Plugin[] = [],
    inputSrc: object | undefined = undefined,
    permutationLimit: number | undefined = undefined,
  ) {
    const cwd = new URL(cwdPath, import.meta.url);
    const config = defineConfig(
      {
        lint: {
          rules: {
            'core/consistent-naming': 'off',
          },
        },
        plugins: [...plugins, listing(options)],
        permutationLimit,
      },
      { cwd },
    );
    const tokensJSON = new URL('./tokens.json', cwd);
    const { tokens, resolver, sources } = await parse(
      [{ filename: tokensJSON, src: inputSrc ?? fs.readFileSync(tokensJSON, 'utf8') }],
      {
        config,
      },
    );

    const result = await build(tokens, { resolver, sources, config, logger: mockLogger });
    const file = result.outputFiles.find((f) => f.filename === options.filename);
    expect(file).toBeTruthy();

    return JSON.parse(file!.contents.toString());
  }

  describe('base', () => {
    it('outputs DTCG fields like name, type, value', async () => {
      const options = {
        filename: 'actual.listing.json',
      };
      const output = await setupTest('./fixtures/build-default/', options);

      expect(Array.isArray(output.data)).toBe(true);
      const listed = output.data.find((d: any) => d.$name === 'base.color.neutral.1');
      expect(listed).toBeTruthy();
      expect(listed.$name).toBe('base.color.neutral.1');
      expect(listed.$type).toBe('color');
      expect(listed.$value).toMatchObject({
        alpha: 1,
        colorSpace: 'srgb',
        components: [0.9176470588235294, 0.9333333333333333, 0.9490196078431372],
      });
      expect(listed.$deprecated).toBeUndefined();
    });

    it('outputs version and authoringTool in meta', async () => {
      const options = {
        filename: 'actual.listing.json',
      };
      const output = await setupTest('./fixtures/build-default/', options);

      expect(output.meta.version).toEqual(1);
      expect(output.meta.authoringTool).toEqual('Terrazzo');
    });
  });

  describe('mode', () => {
    const inputSrc = {
      color: {
        $type: 'color',
        white: { $value: gray(1) },
        bg: {
          $value: '{color.white}',
          $extensions: { mode: { light: '{color.white}', dark: gray(0) } },
        },
      },
      space: {
        $type: 'dimension',
        gap: {
          $value: { value: 8, unit: 'px' },
          $extensions: { mode: { compact: { value: 4, unit: 'px' } } },
        },
      },
    };
    const theme = { name: 'theme', values: ['light', 'dark'], default: 'light' };
    const density = { name: 'density', values: ['default', 'compact'], default: 'default' };

    async function listModes(options: TokenListingPluginOptions = {}) {
      const output = await setupTest(
        './fixtures/build-default/',
        { filename: 'actual.listing.json', ...options },
        [css({ filename: 'tokens.css' })],
        inputSrc,
      );
      function entries(name: string) {
        return output.data.filter((d: any) => d.$name === name);
      }
      return { output, entries };
    }

    it('outputs one listing entry for each mode of a token, including the default one', async () => {
      const output = await setupTest('./fixtures/build-default/', {
        filename: 'actual.listing.json',
      });
      const listed = output.data.filter((d: any) => d.$name === 'base.color.black');
      expect(listed.length).toBe(9);
      expect(listed[0].$extensions.listing.mode).toEqual({ tzMode: '.' });
      expect(listed[0].$value.components).toEqual([
        0.12156862745098039, 0.13725490196078433, 0.1568627450980392,
      ]);
      expect(listed[2].$extensions.listing.mode).toEqual({ tzMode: 'light-colorblind' });
      expect(listed[2].$value.components).toEqual([
        0.10588235294117647, 0.12156862745098039, 0.1411764705882353,
      ]);
    });

    it('names modes after the entry of the modes option that declares their value', async () => {
      const { output, entries } = await listModes({ modes: [theme, density] });
      expect(output.meta.modes).toEqual([theme, density]);
      expect(entries('color.bg').map((d: any) => d.$extensions.listing.mode)).toEqual([
        { theme: 'light' },
        { theme: 'dark' },
      ]);
      expect(entries('space.gap').map((d: any) => d.$extensions.listing.mode)).toEqual([
        { density: 'default' },
        { density: 'compact' },
      ]);
      expect(entries('color.white')[0].$extensions.listing).not.toHaveProperty('mode');
      expect(mockLogger.error).toHaveBeenCalledTimes(0);
    });

    it('catalogs modes that the modes option does not declare as tzMode', async () => {
      const { output, entries } = await listModes({ modes: [theme] });
      expect(output.meta.modes).toEqual([
        theme,
        {
          name: 'tzMode',
          values: ['.', 'compact'],
          default: '.',
          description: 'Built from $extensions.mode',
        },
      ]);
      expect(entries('space.gap').map((d: any) => d.$extensions.listing.mode)).toEqual([
        { tzMode: '.' },
        { tzMode: 'compact' },
      ]);
    });

    it('errors when several modes declare the value of a token', async () => {
      await listModes({ modes: [theme, { name: 'contrast', values: ['dark'] }] });
      const messages = (mockLogger.error as any).mock.calls.map((c: any) => c[0].message);
      expect(messages).toContainEqual(expect.stringContaining('"dark" is declared by several'));
    });

    it('errors when no value of a mode uses the default value of a token', async () => {
      await listModes({ modes: [theme, { name: 'density', values: ['compact'] }] });
      expect(mockLogger.error).toHaveBeenCalledTimes(1);
      const [{ message }] = (mockLogger.error as any).mock.calls[0];
      expect(message).toContain(
        'Mode "density" has no value (compact) for which token "space.gap"',
      );
    });

    it('resolves composite tokens in each mode', async () => {
      const width = { ...size(1), $extensions: { mode: { compact: size(2).$value } } };
      const style = { width: '{width}', style: 'solid', color: gray(0) };
      const { data } = await setupTest(
        './fixtures/build-default/',
        { filename: 'actual.listing.json' },
        [],
        { width, frame: { $type: 'border', $value: style } },
      );
      expect(
        data
          .filter((d: ListedToken) => d.$name === 'frame')
          .map((d: any) => [d.$extensions.listing.mode, d.$value.width.value]),
      ).toEqual([
        [{ tzMode: '.' }, 1],
        [{ tzMode: 'compact' }, 2],
      ]);
    });

    it('omits modes from meta when no token has any', async () => {
      const output = await setupTest(
        './fixtures/build-default/',
        { filename: 'actual.listing.json' },
        [],
        { color: { $type: 'color', white: { $value: gray(1) } } },
      );
      expect(output.meta).not.toHaveProperty('modes');
    });

    it('describes each entry with the value, aliases and names of its mode', async () => {
      const { entries } = await listModes({ platforms: { css: 'css' } });
      const [base, light, dark] = entries('color.bg');
      expect(base.$extensions.listing).toMatchObject({
        aliasChain: ['color.white'],
        previewValue: '#fff',
        platforms: { css: { name: '--color-bg', value: 'var(--color-white)' } },
      });
      expect(light.$extensions.listing.aliasChain).toEqual(['color.white']);
      expect(dark.$extensions.listing).toMatchObject({
        previewValue: '#000',
        platforms: { css: { name: '--color-bg', value: 'rgb(0% 0% 0%)' } },
      });
      expect(dark.$extensions.listing).not.toHaveProperty('aliasChain');
    });

    it('passes the mode and the token in that mode to custom functions', async () => {
      const name = vi.fn(({ token, mode }: CustomFunctionParams) => token.id + mode.theme);
      await listModes({ modes: [theme, density], platforms: { custom: { name } } });
      const calls = name.mock.calls
        .map(([params]) => params)
        .filter(({ token }) => token.id === 'color.bg');
      expect(calls.map(({ mode }) => mode)).toEqual([{ theme: 'light' }, { theme: 'dark' }]);
      expect((calls[1]!.token.$value as any).components).toEqual([0, 0, 0]);
    });
  });

  describe('name', () => {
    it('outputs name descriptions in meta', async () => {
      const options = {
        filename: 'actual.listing.json',
        platforms: {
          css: {
            description: 'CSS variables',
            name: '@terrazzo/plugin-css',
          },
          sass: {
            description: 'SASS getter functions',
            name: '@terrazzo/plugin-sass',
          },
        },
      };
      const output = await setupTest('./fixtures/build-default/', options);

      expect(output.meta.platforms).toMatchObject({
        css: {
          description: 'CSS variables',
        },
        sass: {
          description: 'SASS getter functions',
        },
      });
    });

    it('outputs names for a token by calling the passed custom naming function', async () => {
      const mockNameFn = vi
        .fn()
        .mockImplementation(({ token }) => `--custom-${token.id.replaceAll('.', '-')}`);
      const options = {
        filename: 'actual.listing.json',
        platforms: {
          css: {
            description: 'CSS variables',
            name: mockNameFn,
          },
        },
      };
      const output = await setupTest('./fixtures/build-default/', options);
      expect(mockLogger.error).toHaveBeenCalledTimes(0);

      const listed = output.data.find((d: any) => d.$name === 'base.color.black');
      expect(listed.$extensions.listing.platforms?.css?.name).toEqual('--custom-base-color-black');
      expect(mockNameFn).toHaveBeenCalledTimes(1375);
    });

    it('outputs names after plugin logic when a plugin name is passed', async () => {
      const options = {
        filename: 'actual.listing.json',
        platforms: {
          css: {
            description: 'CSS variables',
            name: '@terrazzo/plugin-css',
          },
        },
      };
      const output = await setupTest('./fixtures/build-default/', options, [
        css({ filename: 'tokens.css' }),
      ]);
      expect(mockLogger.error).toHaveBeenCalledTimes(0);

      const listed = output.data.find((d: any) => d.$name === 'base.color.black');
      expect(listed.$extensions.listing.platforms?.css?.name).toEqual('--base-color-black');
    });

    it("outputs names after plugin logic when a plugin's format name is passed", async () => {
      const options = {
        filename: 'actual.listing.json',
        platforms: {
          css: {
            description: 'CSS variables',
            name: 'css',
          },
        },
      };
      const output = await setupTest('./fixtures/build-default/', options, [
        css({ filename: 'tokens.css' }),
      ]);
      expect(mockLogger.error).toHaveBeenCalledTimes(0);

      const listed = output.data.find((d: any) => d.$name === 'base.color.black');
      expect(listed.$extensions.listing.platforms?.css?.name).toEqual('--base-color-black');
    });

    it("throws an error if asked to use the naming logic of a plugin that hasn't been called", async () => {
      const options = {
        filename: 'actual.listing.json',
        platforms: {
          css: {
            description: 'CSS variables',
            name: '@terrazzo/plugin-css',
          },
        },
      };
      const output = await setupTest('./fixtures/build-default/', options);
      expect(mockLogger.error).toHaveBeenCalledTimes(1375);

      const listed = output.data.find((d: any) => d.$name === 'base.color.black');
      expect(listed.$extensions.listing.platforms?.css?.name).toBeUndefined();
    });

    it('filters names based on a custom filter function', async () => {
      const filter = vi.fn().mockReturnValue(false);
      const options = {
        filename: 'actual.listing.json',
        platforms: {
          css: {
            description: 'CSS variables',
            name: '@terrazzo/plugin-css',
            filter,
          },
        },
      };
      const output = await setupTest('./fixtures/build-default/', options);

      expect(output.data.length).toBe(1375);
      expect(
        output.data
          .map((token: ListedToken) => token.$extensions.listing.platforms?.css?.name)
          .filter((n: string | undefined) => n !== undefined).length,
      ).toBe(0);
      expect(filter).toHaveBeenCalledTimes(1375);
    });

    it('filters names based on plugin logic when a plugin name is passed', async () => {
      const filter = vi.fn().mockReturnValue(false);
      const options = {
        filename: 'actual.listing.json',
        platforms: {
          css: {
            description: 'CSS variables',
            name: '@terrazzo/plugin-css',
            filter,
          },
        },
      };
      const output = await setupTest('./fixtures/build-default/', options);

      expect(output.data.length).toBe(1375);
      expect(
        output.data
          .map((token: ListedToken) => token.$extensions.listing.platforms?.css?.name)
          .filter((n: string | undefined) => n !== undefined).length,
      ).toBe(0);
      expect(filter).toHaveBeenCalledTimes(1375);
    });

    it('never outputs names that cannot be computed even if filter returns true', async () => {
      const name = vi.fn().mockReturnValue(undefined);
      const filter = vi.fn().mockReturnValue(true);
      const options = {
        filename: 'actual.listing.json',
        platforms: {
          css: {
            description: 'CSS variables',
            name,
            filter,
          },
        },
      };
      const output = await setupTest('./fixtures/build-default/', options);

      expect(output.data.length).toBe(1375);
      expect(
        output.data
          .map((token: ListedToken) => token.$extensions.listing.platforms?.css?.name)
          .filter((n: string | undefined) => n !== undefined).length,
      ).toBe(0);
      expect(name).toHaveBeenCalledTimes(1375);
      expect(filter).toHaveBeenCalledTimes(1375);
    });
  });

  describe('previewValue', () => {
    it('outputs preview values for color tokens', async () => {
      const options = { filename: 'actual.listing.json' };
      const output = await setupTest('./fixtures/build-default/', options);

      const listed = output.data.find((d: any) => d.$name === 'base.color.black');
      expect(listed.$extensions.listing.previewValue).toBe('#1f2328');
    });

    it('outputs preview values for dimension tokens', async () => {
      const options = { filename: 'actual.listing.json' };
      const output = await setupTest('./fixtures/build-default/', options);

      const listed = output.data.find((d: any) => d.$name === 'base.size.32');
      expect(listed.$extensions.listing.previewValue).toBe('32px');
    });

    it('outputs preview values for font-weight tokens', async () => {
      const options = { filename: 'actual.listing.json' };
      const src = await import('./fixtures/figma-sds-legacy.tokens.json').then((m) => m.default);
      const output = await setupTest('./fixtures/build-default/', options, [], src);

      const listed = output.data.find((d: any) => d.$name === 'typography.weight.extralight');
      expect(listed.$extensions.listing.previewValue).toBe('200');
    });

    it('outputs preview values for font-size tokens', async () => {
      const options = { filename: 'actual.listing.json' };
      const src = await import('./fixtures/figma-sds-legacy.tokens.json').then((m) => m.default);
      const output = await setupTest('./fixtures/build-default/', options, [], src);

      const listed = output.data.find((d: any) => d.$name === 'typography.scale.04');
      expect(listed.$extensions.listing.previewValue).toBe('1.25rem');
    });

    it('outputs preview values for font-family tokens', async () => {
      const options = { filename: 'actual.listing.json' };
      const src = await import('./fixtures/figma-sds-legacy.tokens.json').then((m) => m.default);
      const output = await setupTest('./fixtures/build-default/', options, [], src);

      const listed = output.data.find((d: any) => d.$name === 'typography.family.serif');
      expect(listed.$extensions.listing.previewValue).toBe('"noto serif", serif');
    });

    it('outputs preview values for composite typography tokens', async () => {
      const options = { filename: 'actual.listing.json' };
      const output = await setupTest('./fixtures/build-default/', options);

      const listed = output.data.find((d: any) => d.$name === 'text.subtitle.shorthand');
      expect(listed.$extensions.listing.previewValue).toBe(
        '400 20px/1.6 -apple-system, "BlinkMacSystemFont", "Segoe UI", "Noto Sans", "Helvetica", "Arial", sans-serif, "Apple Color Emoji", "Segoe UI Emoji"',
      );
    });

    it('resolves a preview for a typography token that aliases another typography token', async () => {
      const options = { filename: 'actual.listing.json' };
      const inputSrc = {
        type: {
          $type: 'typography',
          base: {
            $value: {
              fontFamily: ['Inter', 'sans-serif'],
              fontSize: { value: 16, unit: 'px' },
              fontWeight: 400,
              lineHeight: 1.5,
            },
          },
          heading: { $value: '{type.base}' },
        },
      };
      const output = await setupTest('./fixtures/build-default/', options, [], inputSrc);

      const base = output.data.find((d: any) => d.$name === 'type.base');
      const heading = output.data.find((d: any) => d.$name === 'type.heading');
      const basePreview = base.$extensions.listing.previewValue;
      const headingPreview = heading.$extensions.listing.previewValue;

      expect(basePreview).toBeTruthy();
      expect(basePreview).toContain('16px');
      expect(headingPreview).toBe(basePreview);
    });

    it('calls a custom previewValue function when passed', async () => {
      const previewValue = vi.fn().mockImplementation(() => 'custom');
      const options = {
        filename: 'actual.listing.json',
        previewValue,
      };
      const output = await setupTest('./fixtures/build-default/', options);
      const listed = output.data.find((d: any) => d.$name === 'base.color.black');
      expect(listed.$extensions.listing.previewValue).toBe('custom');
      expect(previewValue).toHaveBeenCalledTimes(1375);
    });
  });

  describe('subtype', () => {
    it('outputs subtypes when a subtype function is passed', async () => {
      const subtype = vi.fn().mockImplementation(({ token }: CustomFunctionParams) => {
        if (token.$type === 'color') {
          return 'bgColor';
        }
        return undefined;
      });
      const options = {
        filename: 'actual.listing.json',
        subtype,
      };
      const output = await setupTest('./fixtures/build-default/', options);
      const listed = output.data.find((d: any) => d.$name === 'base.color.black');
      expect(listed.$extensions.listing.subtype).toBe('bgColor');
      expect(subtype).toHaveBeenCalledTimes(1375);
    });
  });

  describe('description', () => {
    it('outputs description', async () => {
      const options = { filename: 'actual.listing.json' };
      const output = await setupTest('./fixtures/build-default/', options);
      const listed = output.data.find((d: any) => d.$name === 'text.subtitle.shorthand');
      expect(listed.$description).toBe(
        'Page sections/sub headings, or less important object names in page titles (automated action titles, for example). Same line-height as title (medium).',
      );
    });
  });

  describe('deprecated', () => {
    it('outputs deprecated', async () => {
      const options = { filename: 'actual.listing.json' };
      const output = await setupTest('./fixtures/build-default/', options, [], {
        tokenOne: {
          $type: 'color',
          $value: { colorSpace: 'srgb', components: [1, 0, 0], alpha: 1 },
          $deprecated: true,
        },
        tokenTwo: {
          $type: 'color',
          $value: { colorSpace: 'srgb', components: [0, 1, 0], alpha: 1 },
          $deprecated: false,
        },
        tokenThree: {
          $type: 'color',
          $value: { colorSpace: 'srgb', components: [0, 0, 1], alpha: 1 },
        },
      });
      expect(output.data.find((d: any) => d.$name === 'tokenOne').$deprecated).toBe(true);
      expect(output.data.find((d: any) => d.$name === 'tokenTwo').$deprecated).toBe(false);
      expect(output.data.find((d: any) => d.$name === 'tokenThree').$deprecated).toBeUndefined();
    });
  });

  describe('source', () => {
    it('outputs $ref as RFC 6901 pointer with file path and JSON pointer', async () => {
      const options = { filename: 'actual.listing.json' };
      const output = await setupTest('./fixtures/build-default/', options);
      const listed = output.data.find((d: any) => d.$name === 'base.color.black');
      expect(listed.$extensions.listing.source.$ref).toMatch(/tokens\.json#\/base\/color\/black$/);
    });

    it('outputs $ref relative to the cwd when there is no resolver.json', async () => {
      const options = { filename: 'actual.listing.json' };
      const output = await setupTest('./fixtures/build-default/', options);
      const listed = output.data.find((d: any) => d.$name === 'base.color.black');
      const [file] = listed.$extensions.listing.source.$ref.split('#');
      const tokensJSON = new URL('./fixtures/build-default/tokens.json', import.meta.url);
      expect(path.resolve(process.cwd(), file)).toBe(fileURLToPath(tokensJSON));
    });

    it('omits via for synthetic-resolver builds (no resolver.json)', async () => {
      const options = { filename: 'actual.listing.json' };
      const output = await setupTest('./fixtures/build-default/', options);
      const listed = output.data.find((d: any) => d.$name === 'base.color.black');
      expect(listed.$extensions.listing.source.via).toBeUndefined();
    });

    it('emits loc with line, column and offset for both start and end', async () => {
      const options = { filename: 'actual.listing.json' };
      const output = await setupTest('./fixtures/build-default/', options);
      const listed = output.data.find((d: any) => d.$name === 'base.color.black');
      expect(listed.$extensions.listing.source.loc).toEqual({
        start: { line: expect.any(Number), column: expect.any(Number), offset: expect.any(Number) },
        end: { line: expect.any(Number), column: expect.any(Number), offset: expect.any(Number) },
      });
    });
  });

  describe('aliasChain', () => {
    it('omits aliasChain for non-aliased tokens', async () => {
      const options = { filename: 'actual.listing.json' };
      const output = await setupTest('./fixtures/build-default/', options);
      const listed = output.data.find((d: any) => d.$name === 'base.color.black');
      expect(listed.$extensions.listing.aliasChain).toBeUndefined();
    });

    it('emits aliasChain in source-to-leaf order for aliased tokens, including per-mode aliases', async () => {
      const options = { filename: 'actual.listing.json' };
      const output = await setupTest('./fixtures/build-default/', options, [], {
        color: {
          $type: 'color',
          black: {
            $value: {
              colorSpace: 'srgb',
              components: [0.12156862745098039, 0.13725490196078433, 0.1568627450980392],
              alpha: 1,
              hex: '#1f2328',
            },
          },
          white: {
            $value: { colorSpace: 'srgb', components: [1, 1, 1], alpha: 1, hex: '#ffffff' },
          },
          semantic: {
            $value: '{color.white}',
            $extensions: {
              mode: {
                light: '{color.white}',
                dark: '{color.black}',
              },
            },
          },
        },
      });

      const lightListed = output.data.find(
        (d: any) => d.$name === 'color.semantic' && d.$extensions.listing.mode?.tzMode === 'light',
      );
      expect(lightListed.$extensions.listing.aliasChain).toEqual(['color.white']);
      const darkListed = output.data.find(
        (d: any) => d.$name === 'color.semantic' && d.$extensions.listing.mode?.tzMode === 'dark',
      );
      expect(darkListed.$extensions.listing.aliasChain).toEqual(['color.black']);
    });
  });

  describe('sourceOfTruth', () => {
    it('outputs default sot in meta if set', async () => {
      const options = { filename: 'actual.listing.json', sourceOfTruth: 'figma' };
      const output = await setupTest('./fixtures/build-default/', options);
      const listed = output.data.find((d: any) => d.$name === 'base.color.black');
      expect(output.meta.sourceOfTruth).toBe('figma');
      expect(listed.$extensions.listing.sourceOfTruth).toBeUndefined();
    });

    it('outputs custom sot only for tokens that have a custom sot', async () => {
      const custom = vi.fn().mockImplementation(({ token }: CustomFunctionParams) => {
        if (token.id === 'tokenOne') {
          return 'other';
        }
      });
      const options = {
        filename: 'actual.listing.json',
        sourceOfTruth: { default: 'figma', custom },
      };
      const output = await setupTest('./fixtures/build-default/', options, [], {
        tokenOne: {
          $type: 'color',
          $value: { colorSpace: 'srgb', components: [1, 0, 0], alpha: 1 },
        },
        tokenTwo: {
          $type: 'color',
          $value: { colorSpace: 'srgb', components: [0, 1, 0], alpha: 1 },
        },
      });
      expect(output.data[0].$extensions.listing.sourceOfTruth).toBe('other');
      expect(output.data[1].$extensions.listing.sourceOfTruth).toBeUndefined();
    });
  });

  describe('platforms (per-token)', () => {
    it('emits a platform entry only when the platform contributes a name', async () => {
      const options = {
        filename: 'actual.listing.json',
        platforms: {
          css: { name: ({ token }: CustomFunctionParams) => `--${token.id.replaceAll('.', '-')}` },
          figma: { name: () => undefined },
        },
      };
      const output = await setupTest('./fixtures/build-default/', options);
      const listed = output.data.find((d: any) => d.$name === 'base.color.black');
      expect(listed.$extensions.listing.platforms.css).toEqual({ name: '--base-color-black' });
      expect(listed.$extensions.listing.platforms.figma).toBeUndefined();
    });

    it('emits per-platform value when a custom value function returns a string', async () => {
      const options = {
        filename: 'actual.listing.json',
        platforms: {
          css: {
            name: ({ token }: CustomFunctionParams) => `--${token.id.replaceAll('.', '-')}`,
            value: ({ token }: CustomFunctionParams) => `value-${token.id}`,
          },
        },
      };
      const output = await setupTest('./fixtures/build-default/', options);
      const listed = output.data.find((d: any) => d.$name === 'base.color.black');
      expect(listed.$extensions.listing.platforms.css.value).toBe('value-base.color.black');
    });

    it('omits per-platform value when the custom value function returns undefined', async () => {
      const options = {
        filename: 'actual.listing.json',
        platforms: {
          css: {
            name: ({ token }: CustomFunctionParams) => `--${token.id.replaceAll('.', '-')}`,
            value: () => undefined,
          },
        },
      };
      const output = await setupTest('./fixtures/build-default/', options);
      const listed = output.data.find((d: any) => d.$name === 'base.color.black');
      expect(listed.$extensions.listing.platforms.css.value).toBeUndefined();
    });

    it('emits per-platform deprecated when a custom deprecated function returns a value', async () => {
      const options = {
        filename: 'actual.listing.json',
        platforms: {
          css: {
            name: ({ token }: CustomFunctionParams) => `--${token.id.replaceAll('.', '-')}`,
            deprecated: ({ token }: CustomFunctionParams) =>
              token.id === 'base.color.black' ? 'use base.color.neutral.10' : undefined,
          },
        },
      };
      const output = await setupTest('./fixtures/build-default/', options);
      const blackListed = output.data.find((d: any) => d.$name === 'base.color.black');
      const otherListed = output.data.find((d: any) => d.$name === 'base.color.neutral.1');
      expect(blackListed.$extensions.listing.platforms.css.deprecated).toBe(
        'use base.color.neutral.10',
      );
      expect(otherListed.$extensions.listing.platforms.css.deprecated).toBeUndefined();
    });

    it('preserves a deprecated: false return value (explicit non-deprecation)', async () => {
      const options = {
        filename: 'actual.listing.json',
        platforms: {
          css: {
            name: ({ token }: CustomFunctionParams) => `--${token.id.replaceAll('.', '-')}`,
            deprecated: () => false as const,
          },
        },
      };
      const output = await setupTest('./fixtures/build-default/', options);
      const listed = output.data.find((d: any) => d.$name === 'base.color.black');
      expect(listed.$extensions.listing.platforms.css.deprecated).toBe(false);
    });
  });

  describe('platform values from plugins', () => {
    const inputSrc = {
      color: {
        $type: 'color',
        brand: { $value: { colorSpace: 'srgb', components: [0, 0, 1] } },
        text: { $value: '{color.brand}' },
        vivid: { $value: { colorSpace: 'oklch', components: [0.7, 0.4, 145] } },
      },
      font: {
        $type: 'typography',
        body: {
          $value: {
            fontFamily: ['Inter'],
            fontSize: { value: 16, unit: 'px' },
            fontWeight: 400,
            letterSpacing: { value: 0, unit: 'px' },
            lineHeight: 1.5,
          },
        },
      },
    };

    async function listValues(platform: 'css' | { name: 'css' }) {
      const config = { filename: 'actual.listing.json', platforms: { css: platform } };
      const output = await setupTest(
        './fixtures/build-default/',
        config,
        [css({ filename: 'tokens.css' })],
        inputSrc,
      );
      return Object.fromEntries(
        output.data.map((d: any) => [d.$name, d.$extensions.listing] as const),
      );
    }

    it.each(['css', { name: 'css' }] as const)(
      'outputs the value written by the plugin, keeping references (%j)',
      async (platform) => {
        const listed = await listValues(platform);
        expect(listed['color.brand'].platforms.css).toEqual({
          name: '--color-brand',
          value: 'rgb(0% 0% 100%)',
        });
        expect(listed['color.text'].platforms.css.value).toBe('var(--color-brand)');
      },
    );

    it('always resolves references in previewValue', async () => {
      const listed = await listValues('css');
      expect(listed['color.text'].previewValue).toBe(listed['color.brand'].previewValue);
      expect(listed['color.text'].previewValue).not.toContain('var(');
    });

    it('outputs the default, sRGB-safe value of wide gamut colors', async () => {
      const listed = await listValues('css');
      expect(listed['color.vivid'].platforms.css.value).toBe('oklch(70.9% 0.2413 142.5)');
    });

    it('omits the value of tokens written as several values', async () => {
      const listed = await listValues('css');
      expect(listed['font.body'].platforms.css).toEqual({ name: '--font-body' });
    });

    it('omits placeholder values that only repeat the name', async () => {
      const placeholder: Plugin = {
        name: 'placeholder',
        // oxlint-disable-next-line require-await
        async transform({ tokens, setTransform }) {
          for (const id of Object.keys(tokens)) {
            setTransform(id, {
              format: 'placeholder',
              value: `tokens.${id}`,
              mode: '.',
              meta: { 'token-listing': { name: `tokens.${id}` } },
            });
          }
        },
      };
      const output = await setupTest(
        './fixtures/build-default/',
        { filename: 'actual.listing.json', platforms: { js: 'placeholder' } },
        [placeholder],
        inputSrc,
      );
      expect(output.data[0].$extensions.listing.platforms.js).toEqual({
        name: 'tokens.color.brand',
      });
    });
  });

  describe('meta.groups', () => {
    const options = { filename: 'actual.listing.json' };
    const token = { $type: 'color', $value: gray(0) };

    it('lists groups with a description or a deprecation, including inherited ones', async () => {
      const { meta, data } = await setupTest('./fixtures/build-default/', options, [], {
        color: {
          $description: 'All color tokens.',
          brand: { $description: 'Brand palette.', deep: { 500: token } },
          text: { primary: token },
        },
        old: { $deprecated: 'use new', a: { b: token }, kept: { $deprecated: false, c: token } },
      });
      expect(meta.groups).toEqual([
        group('color', { $description: 'All color tokens.' }),
        group('color.brand', { $description: 'Brand palette.' }),
        group('old', { $deprecated: 'use new' }),
        group('old.a', { $deprecated: 'use new' }),
      ]);
      const deprecated = data.filter((d: ListedToken) => '$deprecated' in d);
      expect(deprecated.map((d: ListedToken) => [d.$name, d.$deprecated])).toEqual([
        ['old.a.b', 'use new'],
        ['old.kept.c', false],
      ]);
    });

    it('lists what groups get from the ones that they extend', async () => {
      const files = {
        base: { color: { $description: 'Colors', $deprecated: true, in: { a: token } } },
        copy: { copy: { $extends: '{color}', $description: 'Copy' } },
      };
      const { meta } = await setupTest('./fixtures/build-default/', options, [], {
        version: '2025.10',
        sets: { all: { sources: [files.base, files.copy] } },
        resolutionOrder: [{ $ref: '#/sets/all' }],
      });
      expect(meta.groups).toEqual([
        group('color', { $description: 'Colors', $deprecated: true }),
        group('color.in', { $deprecated: true }),
        group('copy', { $description: 'Copy', $deprecated: true }),
        group('copy.in', { $deprecated: true }),
      ]);
    });

    it('lists groups once per combination of the modes that change them', async () => {
      const { meta } = await setupTest('./fixtures/build-mode-conflicts/', options);
      const [acme, globex] = [{ brand: 'acme' }, { brand: 'globex' }];
      const [comfortable, compact] = [{ density: 'comfortable' }, { density: 'compact' }];
      const space = 'Space between elements';
      expect(meta.groups).toEqual([
        group('space', { $description: space }, { ...acme, ...comfortable }),
        group('space', { $description: `${space}, at Globex` }, { ...globex, ...comfortable }),
        group('space', { $description: `${space}, in dense layouts` }, { ...acme, ...compact }),
        group('space', { $description: `${space}, in dense layouts` }, { ...globex, ...compact }),
        group('target', { $description: 'Sizes for touch devices' }, comfortable),
        group('target', { $description: 'Sizes for mouse devices' }, compact),
        group('legacy', { $deprecated: 'Use space instead' }, globex),
        group('legacy.card', { $deprecated: 'Use space instead' }, globex),
        group('promo', { $description: 'Only for promotions at Globex' }, globex),
      ]);
    });

    it('omits meta.groups entirely when no group has description or deprecated', async () => {
      const output = await setupTest('./fixtures/build-default/', options, [], {
        color: {
          $type: 'color',
          black: { $value: { colorSpace: 'srgb', components: [0, 0, 0], alpha: 1 } },
        },
      });
      expect(output.meta.groups).toBeUndefined();
    });
  });

  describe('previewValue coercion', () => {
    it('coerces numeric custom previewValue returns to strings', async () => {
      const options = {
        filename: 'actual.listing.json',
        previewValue: () => 42 as const,
      };
      const output = await setupTest('./fixtures/build-default/', options);
      const listed = output.data.find((d: any) => d.$name === 'base.color.black');
      expect(listed.$extensions.listing.previewValue).toBe('42');
      expect(typeof listed.$extensions.listing.previewValue).toBe('string');
    });
  });

  describe('extension key', () => {
    it('emits "listing" as the per-token extension key (not "app.terrazzo.listing")', async () => {
      const options = { filename: 'actual.listing.json' };
      const output = await setupTest('./fixtures/build-default/', options);
      const listed = output.data.find((d: any) => d.$name === 'base.color.black');
      expect(listed.$extensions.listing).toBeDefined();
      expect(listed.$extensions['app.terrazzo.listing']).toBeUndefined();
    });
  });

  describe('resolver integration', () => {
    const resolverSrc = {
      $schema: 'https://www.designtokens.org/schemas/2025.10/resolver.json',
      name: 'test',
      version: '2025.10',
      sets: {
        palette: {
          description: 'Brand palette',
          sources: [
            {
              color: {
                $type: 'color',
                brand: { $value: { colorSpace: 'srgb', components: [1, 0, 0], alpha: 1 } },
              },
            },
          ],
        },
      },
      modifiers: {
        theme: {
          description: 'Color theme',
          contexts: {
            light: [
              {
                color: {
                  $type: 'color',
                  bg: { $value: { colorSpace: 'srgb', components: [1, 1, 1], alpha: 1 } },
                },
              },
            ],
            dark: [
              {
                color: {
                  $type: 'color',
                  bg: { $value: { colorSpace: 'srgb', components: [0, 0, 0], alpha: 1 } },
                },
              },
            ],
          },
          default: 'light',
        },
      },
      resolutionOrder: [{ $ref: '#/sets/palette' }, { $ref: '#/modifiers/theme' }],
    };

    it('infers modes from resolver modifiers', async () => {
      const options = { filename: 'actual.listing.json' };
      const output = await setupTest('./fixtures/build-default/', options, [], resolverSrc);
      expect(output.meta.modes).toEqual([
        {
          name: 'theme',
          values: ['light', 'dark'],
          default: 'light',
          description: 'Color theme',
        },
      ]);
    });

    it('does not log errors when modes are only declared by the resolver', async () => {
      const options = { filename: 'actual.listing.json' };
      await setupTest('./fixtures/build-default/', options, [], resolverSrc);
      expect(mockLogger.error).toHaveBeenCalledTimes(0);
    });

    it('lets options.modes enrich the description when name/values/default match the resolver', async () => {
      const options = {
        filename: 'actual.listing.json',
        modes: [
          {
            name: 'theme',
            values: ['light', 'dark'],
            default: 'light',
            description: 'Custom description',
          },
        ],
      };
      const output = await setupTest('./fixtures/build-default/', options, [], resolverSrc);
      expect(output.meta.modes![0].description).toBe('Custom description');
      expect(mockLogger.error).toHaveBeenCalledTimes(0);
    });

    it('errors when options.modes references a name not in the resolver', async () => {
      const options = {
        filename: 'actual.listing.json',
        modes: [{ name: 'nonExistent', values: ['a', 'b'] }],
      };
      await setupTest('./fixtures/build-default/', options, [], resolverSrc);
      expect(mockLogger.error).toHaveBeenCalled();
      const calls = (mockLogger.error as any).mock.calls;
      expect(calls.some((c: any) => c[0].message.includes('nonExistent'))).toBe(true);
    });

    it('errors when options.modes values do not match the resolver contexts', async () => {
      const options = {
        filename: 'actual.listing.json',
        modes: [{ name: 'theme', values: ['light', 'dark', 'extra'] }],
      };
      await setupTest('./fixtures/build-default/', options, [], resolverSrc);
      expect(mockLogger.error).toHaveBeenCalled();
      const calls = (mockLogger.error as any).mock.calls;
      expect(calls.some((c: any) => c[0].message.includes('values'))).toBe(true);
    });

    it('errors when options.modes default does not match the resolver default', async () => {
      const options = {
        filename: 'actual.listing.json',
        modes: [{ name: 'theme', values: ['light', 'dark'], default: 'dark' }],
      };
      await setupTest('./fixtures/build-default/', options, [], resolverSrc);
      expect(mockLogger.error).toHaveBeenCalled();
      const calls = (mockLogger.error as any).mock.calls;
      expect(calls.some((c: any) => c[0].message.includes('default'))).toBe(true);
    });

    it('lists every context of the tokens that a modifier changes', async () => {
      const options = { filename: 'actual.listing.json' };
      const output = await setupTest('./fixtures/build-default/', options, [], resolverSrc);
      const bg = output.data.filter((d: any) => d.$name === 'color.bg');
      expect(
        bg.map((d: any) => [
          d.$extensions.listing.mode,
          d.$value.components,
          d.$extensions.listing.source.via,
        ]),
      ).toEqual([
        [{ theme: 'light' }, [1, 1, 1], '#/modifiers/theme/contexts/light'],
        [{ theme: 'dark' }, [0, 0, 0], '#/modifiers/theme/contexts/dark'],
      ]);
    });

    it('lists tokens that no modifier changes once, without a mode', async () => {
      const options = { filename: 'actual.listing.json' };
      const output = await setupTest('./fixtures/build-default/', options, [], resolverSrc);
      const brand = output.data.filter((d: any) => d.$name === 'color.brand');
      expect(brand).toHaveLength(1);
      expect(brand[0].$extensions.listing).not.toHaveProperty('mode');
    });

    it('emits source.via for set tokens when a real resolver is provided', async () => {
      const options = { filename: 'actual.listing.json' };
      const output = await setupTest('./fixtures/build-default/', options, [], resolverSrc);
      const brand = output.data.find((d: any) => d.$name === 'color.brand');
      expect(brand.$extensions.listing.source.via).toBe('#/sets/palette');
    });

    it('emits source.via for modifier-context tokens when a real resolver is provided', async () => {
      const options = { filename: 'actual.listing.json' };
      const output = await setupTest('./fixtures/build-default/', options, [], resolverSrc);
      const bg = output.data.find((d: any) => d.$name === 'color.bg');
      expect(bg.$extensions.listing.source.via).toBe('#/modifiers/theme/contexts/light');
    });
  });

  describe('resolver with several files', () => {
    const options = { filename: 'actual.listing.json' };
    const cwd = new URL('./fixtures/build-resolver/', import.meta.url);

    it('outputs the file and position where each context sets the value of a token', async () => {
      const { data } = await setupTest('./fixtures/build-resolver/', options);
      const sources = [];
      for (const { $name, $value, $extensions } of data) {
        const { mode, source } = $extensions.listing;
        if (source) {
          const { $ref, via, loc } = source;
          const src = fs.readFileSync(new URL($ref.split('#')[0], cwd), 'utf8');
          const written = JSON.parse(src.slice(loc.start.offset, loc.end.offset));
          expect(written.$value).toMatchObject({ components: $value.components });
          expect(src.split('\n')[loc.start.line - 1]).toContain(`"${$name.split('.').at(-1)}": {`);
          sources.push([$name, mode?.theme, $ref, via]);
        }
      }
      expect(sources).toEqual([
        ['color.bg', 'light', 'theme/light.json#/color/bg', '#/modifiers/theme/contexts/light'],
        ['color.bg', 'dark', 'theme/dark.json#/color/bg', '#/modifiers/theme/contexts/dark'],
        ['color.brand', 'light', 'base.json#/color/brand', '#/sets/base'],
        ['color.brand', 'dark', 'theme/dark.json#/color/brand', '#/modifiers/theme/contexts/dark'],
        ['inline', undefined, 'tokens.json#/sets/base/sources/1/inline', '#/sets/base'],
      ]);
    });

    it('omits the source of tokens that are not in any file', async () => {
      const { data } = await setupTest('./fixtures/build-resolver/', options);
      const extended = data.filter((d: any) => d.$name.startsWith('copy.'));
      expect(extended.map((d: any) => d.$name)).toContain('copy.brand');
      for (const { $extensions } of extended) {
        expect($extensions.listing).not.toHaveProperty('source');
      }
    });
  });

  describe('conflicts between modes', () => {
    const cwd = './fixtures/build-mode-conflicts/';
    const options = { filename: 'actual.listing.json' };

    const space = [
      // Density comes after brand, so it wins for space.gap. At Globex, space.control is an alias
      // of space.inset, which varies by density.
      'space.control acme comfortable: 10',
      'space.control globex comfortable: 16',
      'space.control acme compact: 10',
      'space.control globex compact: 6',
      'space.gap acme comfortable: 8',
      'space.gap globex comfortable: 12',
      'space.gap acme compact: 4',
      'space.gap globex compact: 4',
      'space.inset * comfortable: 16',
      'space.inset * compact: 6',
    ];

    it('resolves them in the order of the resolver', async () => {
      const { data } = await setupTest(cwd, options);
      expect(summarize(data)).toEqual([
        'legacy.card.padding acme *: 20',
        'legacy.card.padding globex *: 20',
        'legacy.kept.padding * *: 24',
        'radius.sm * *: 2',
        ...space,
        'target.min * comfortable: 44',
        'target.min * compact: 24',
        'promo.banner globex *: 64',
      ]);
      const [atAcme, atGlobex, kept] = data;
      expect(atAcme).not.toHaveProperty('$deprecated');
      expect(atGlobex.$deprecated).toBe('Use space instead');
      expect(kept.$deprecated).toBe(false);
    });

    it('resolves them in the order of the modes option without a resolver', async () => {
      const source = {
        space: {
          control: { ...size(10), $extensions: { mode: { globex: '{space.inset}' } } },
          gap: {
            ...size(8),
            $extensions: { mode: { compact: size(4).$value, globex: size(12).$value } },
          },
          inset: { ...size(16), $extensions: { mode: { compact: size(6).$value } } },
        },
      };
      const modes = [
        { name: 'brand', values: ['acme', 'globex'], default: 'acme' },
        { name: 'density', values: ['comfortable', 'compact'], default: 'comfortable' },
      ];
      const { data } = await setupTest(cwd, { ...options, modes }, [], source);
      expect(summarize(data)).toEqual(space);
    });

    it('lists one entry at most for each combination of modes', async () => {
      const config = defineConfig(
        { lint: { rules: {} } },
        { cwd: new URL(cwd, import.meta.url), logger: mockLogger },
      );
      const filename = new URL('./tokens.json', new URL(cwd, import.meta.url));
      const { resolver } = await parse([{ filename, src: fs.readFileSync(filename, 'utf8') }], {
        config,
      });
      const { data } = await setupTest(cwd, options);
      for (const input of resolver.listPermutations!()) {
        const matches = data.filter(({ $extensions }: ListedToken) =>
          Object.entries($extensions.listing.mode ?? {}).every(([k, v]) => input[k] === v),
        );
        const tokens = Object.values(resolver.apply(input)).map(({ id, $value }) => [id, $value]);
        expect(matches.map((d: ListedToken) => [d.$name, d.$value]).toSorted()).toEqual(
          tokens.toSorted(),
        );
      }
    });
  });

  describe('resolver with several modifiers', () => {
    const resolverSrc = {
      version: '2025.10',
      sets: {
        base: {
          sources: [
            {
              white: { $type: 'color', $value: gray(1) },
              black: { $type: 'color', $value: gray(0) },
              // Varies through what it references, not where it is declared
              button: alias('bg'),
              // Varies with both modifiers
              card: alias('surface'),
            },
          ],
        },
      },
      modifiers: {
        // Both modifiers have a context named "default"
        theme: {
          contexts: {
            default: [{ bg: alias('white'), surface: alias('white') }],
            dark: [
              {
                bg: alias('black'),
                surface: alias('tint'),
                glow: { $type: 'color', $value: gray(0.5) },
              },
            ],
          },
          default: 'default',
        },
        density: {
          contexts: {
            default: [{ gap: size(8), tint: { $type: 'color', $value: gray(0.2) } }],
            compact: [{ gap: size(4), tint: { $type: 'color', $value: gray(0.3) } }],
          },
          default: 'default',
        },
      },
      resolutionOrder: [
        { $ref: '#/sets/base' },
        { $ref: '#/modifiers/theme' },
        { $ref: '#/modifiers/density' },
      ],
    };

    async function listContexts(
      options: TokenListingPluginOptions = {},
      permutationLimit?: number,
    ) {
      const output = await setupTest(
        './fixtures/build-default/',
        { filename: 'actual.listing.json', ...options },
        [],
        resolverSrc,
        permutationLimit,
      );
      return function getEntries(name: string) {
        const entries = output.data.filter((d: any) => d.$name === name);
        // oxlint-disable-next-line oxc/no-map-spread
        return entries.map((d: any) => ({ $value: d.$value, ...d.$extensions.listing }));
      };
    }

    it('only names the modifiers that change a token, even when contexts share a name', async () => {
      const entries = await listContexts();
      function modes(name: string) {
        return entries(name).map((e: any) => e.mode);
      }
      expect(modes('white')).toEqual([undefined]);
      expect(modes('bg')).toEqual([{ theme: 'default' }, { theme: 'dark' }]);
      expect(modes('gap')).toEqual([{ density: 'default' }, { density: 'compact' }]);
    });

    it('lists the contexts of tokens that vary through their references', async () => {
      const button = (await listContexts())('button');
      expect(button.map((e: any) => [e.mode, e.aliasChain, e.previewValue])).toEqual([
        [{ theme: 'default' }, ['bg', 'white'], '#fff'],
        [{ theme: 'dark' }, ['bg', 'black'], '#000'],
      ]);
    });

    it('lists each combination of contexts for tokens that several modifiers change', async () => {
      const card = (await listContexts())('card');
      expect(card.map((e: any) => [e.mode, e.$value.components[0]])).toEqual([
        [{ theme: 'default', density: 'default' }, 1],
        [{ theme: 'dark', density: 'default' }, 0.2],
        [{ theme: 'default', density: 'compact' }, 1],
        [{ theme: 'dark', density: 'compact' }, 0.3],
      ]);
    });

    it('lists tokens that only exist in some contexts for these contexts', async () => {
      const glow = (await listContexts())('glow');
      expect(glow.map((e: any) => e.mode)).toEqual([{ theme: 'dark' }]);
    });

    it('lists the values that plugins build for each context', async () => {
      const { glow: _, ...dark } = resolverSrc.modifiers.theme.contexts.dark[0]!;
      const src = structuredClone(resolverSrc);
      src.modifiers.theme.contexts.dark = [dark as any];
      const output = await setupTest(
        './fixtures/build-default/',
        { filename: 'actual.listing.json', platforms: { css: 'css' } },
        [
          css({
            filename: 'tokens.css',
            permutations: [
              { input: { theme: 'default' }, prepare: (c) => `:root { ${c} }` },
              { input: { theme: 'dark' }, prepare: (c) => `.dark { ${c} }` },
            ],
          }),
        ],
        src,
      );
      function values(name: string) {
        return output.data
          .filter((d: any) => d.$name === name)
          .map((d: any) => [d.$extensions.listing.mode, d.$extensions.listing.platforms.css]);
      }
      expect(values('bg')).toEqual([
        [{ theme: 'default' }, { name: '--bg', value: 'var(--white)' }],
        [{ theme: 'dark' }, { name: '--bg', value: 'var(--black)' }],
      ]);
      // No permutation builds the compact density: the name is known, the value is not
      expect(values('gap')).toEqual([
        [{ density: 'default' }, { name: '--gap', value: '8px' }],
        [{ density: 'compact' }, { name: '--gap' }],
      ]);
    });

    it('passes the modes and the token in these modes to custom functions', async () => {
      const name = vi.fn(({ token, mode, tokensSet }: CustomFunctionParams) =>
        JSON.stringify([mode, (token.$value as any).components?.[0], tokensSet.bg!.aliasOf]),
      );
      const entries = await listContexts({ platforms: { custom: { name } } });
      expect(entries('bg').map((e: any) => JSON.parse(e.platforms.custom.name))).toEqual([
        [{ theme: 'default' }, 1, 'white'],
        [{ theme: 'dark' }, 0, 'black'],
      ]);
      expect(JSON.parse(entries('white')[0].platforms.custom.name)[0]).toEqual({});
    });

    it('errors past the permutation limit, rather than listing wrong values', async () => {
      const entries = await listContexts({}, 3);
      expect(entries('card')).toEqual([]);
      expect(mockLogger.error).toHaveBeenCalledTimes(1);
      const [{ message }] = (mockLogger.error as any).mock.calls[0];
      expect(message).toContain('Modes have 4 combinations, but `permutationLimit` is 3');
    });
  });
});
