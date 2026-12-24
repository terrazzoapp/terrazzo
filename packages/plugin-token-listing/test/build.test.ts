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
    it('outputs one listing entry for each mode of a token', async () => {
      const options = {
        filename: 'actual.listing.json',
        modes: [
          {
            name: 'theme',
            values: ['Light', 'Dark', 'Dark blue'],
            description: 'Color mode',
          },
        ],
      };
      const output = await setupTest('./fixtures/build-default/', options);

      const listed = output.data.filter((d: any) => d.$name === 'base.color.black');
      expect(listed.length).toBe(9);
      expect(listed[0].$extensions.listing.mode).toBeUndefined();
      expect(listed[0].$value).toMatchObject({
        alpha: 1,
        colorSpace: 'srgb',
        components: [0.12156862745098039, 0.13725490196078433, 0.1568627450980392],
      });

      expect(listed[1].$extensions.listing.mode).toBe('light');
      expect(listed[1].$value).toMatchObject({
        alpha: 1,
        colorSpace: 'srgb',
        components: [0.12156862745098039, 0.13725490196078433, 0.1568627450980392],
      });

      expect(listed[2].$extensions.listing.mode).toBe('light-colorblind');
      expect(listed[2].$value).toMatchObject({
        alpha: 1,
        colorSpace: 'srgb',
        components: [0.10588235294117647, 0.12156862745098039, 0.1411764705882353],
      });

      expect(listed[3].$extensions.listing.mode).toBe('light-high-contrast');
      expect(listed[3].$value).toMatchObject({
        alpha: 1,
        colorSpace: 'srgb',
        components: [0.00392156862745098, 0.01568627450980392, 0.03529411764705882],
      });
    });

    it('outputs mode meta', async () => {
      const options = {
        filename: 'actual.listing.json',
        modes: [
          {
            name: 'theme',
            values: ['Light', 'Dark', 'Dark blue'],
            description: 'Color mode',
          },
        ],
      };
      const output = await setupTest('./fixtures/build-default/', options);

      expect(output.meta.modes).toEqual([
        {
          name: 'theme',
          values: ['Light', 'Dark', 'Dark blue'],
          description: 'Color mode',
        },
      ]);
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
      expect(mockNameFn).toHaveBeenCalledTimes(1294);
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
      expect(mockLogger.error).toHaveBeenCalledTimes(1294);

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

      expect(output.data.length).toBe(1294);
      expect(
        output.data
          .map((token: ListedToken) => token.$extensions.listing.platforms?.css?.name)
          .filter((n: string | undefined) => n !== undefined).length,
      ).toBe(0);
      expect(filter).toHaveBeenCalledTimes(1294);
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

      expect(output.data.length).toBe(1294);
      expect(
        output.data
          .map((token: ListedToken) => token.$extensions.listing.platforms?.css?.name)
          .filter((n: string | undefined) => n !== undefined).length,
      ).toBe(0);
      expect(filter).toHaveBeenCalledTimes(1294);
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

      expect(output.data.length).toBe(1294);
      expect(
        output.data
          .map((token: ListedToken) => token.$extensions.listing.platforms?.css?.name)
          .filter((n: string | undefined) => n !== undefined).length,
      ).toBe(0);
      expect(name).toHaveBeenCalledTimes(1294);
      expect(filter).toHaveBeenCalledTimes(1294);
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
      expect(previewValue).toHaveBeenCalledTimes(1294);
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
      expect(subtype).toHaveBeenCalledTimes(1294);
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
        (d: any) => d.$name === 'color.semantic' && d.$extensions.listing.mode === 'light',
      );
      expect(lightListed.$extensions.listing.aliasChain).toEqual(['color.white']);
      const darkListed = output.data.find(
        (d: any) => d.$name === 'color.semantic' && d.$extensions.listing.mode === 'dark',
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
    it('emits group descriptions cascaded from DTCG groups', async () => {
      const options = { filename: 'actual.listing.json' };
      const output = await setupTest('./fixtures/build-default/', options, [], {
        color: {
          $type: 'color',
          $description: 'All color tokens',
          brand: {
            $description: 'Brand-defined palette',
            primary: {
              $value: { colorSpace: 'srgb', components: [1, 0, 0], alpha: 1 },
            },
          },
        },
      });
      // Cascade: child group inherits from parent if child has no own description.
      // Both color.brand (own description) and color (parent description) appear via leaf-parent emission.
      expect(output.meta.groups['color.brand']).toBeDefined();
      expect(typeof output.meta.groups['color.brand'].description).toBe('string');
    });

    it('emits group deprecated when a group is marked deprecated', async () => {
      const options = { filename: 'actual.listing.json' };
      const output = await setupTest('./fixtures/build-default/', options, [], {
        color: {
          $type: 'color',
          legacy: {
            $deprecated: 'use color.modern instead',
            primary: {
              $value: { colorSpace: 'srgb', components: [1, 0, 0], alpha: 1 },
            },
          },
        },
      });
      expect(output.meta.groups['color.legacy']).toEqual({
        deprecated: 'use color.modern instead',
      });
    });

    it('omits meta.groups entirely when no group has description or deprecated', async () => {
      const options = { filename: 'actual.listing.json' };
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
});
