import type { TokenTransformed, TransformParams } from '@terrazzo/parser';
import type { ResolverInput } from './modes.js';
import type { TokenVariant } from './variants.js';

export interface TransformLookup {
  /**
   * Find what a plugin transformed a variant of a token into. When the plugin only transformed
   * the token for other modes, `isExact` is `false`: its name is right, but not its value.
   */
  get: (
    plugin: string,
    variant: TokenVariant,
  ) => { transformed: TokenTransformed; isExact: boolean } | undefined;
  /** Whether a plugin transformed anything. */
  hasFormat: (plugin: string, inputs: ResolverInput[]) => boolean;
}

/** Plugins can be referred to by package name, or by the format they register. */
function getFormats(plugin: string) {
  return [plugin, plugin.replace('@terrazzo/plugin-', '')];
}

/** Look up transformed tokens by format, resolver input and mode, indexing them on first use. */
export function createTransformLookup(
  getTransforms: (params: TransformParams) => TokenTransformed[],
): TransformLookup {
  const indices = new Map<string, Map<string, TokenTransformed>>();

  function getIndex(format: string, input?: ResolverInput) {
    const key = JSON.stringify([format, input]);
    let index = indices.get(key);
    if (!index) {
      index = new Map();
      for (const transformed of getTransforms({ format, input })) {
        const tokenKey = JSON.stringify([transformed.id, transformed.mode]);
        if (!index.has(tokenKey)) {
          index.set(tokenKey, transformed);
        }
      }
      indices.set(key, index);
    }
    return index;
  }

  return {
    get(plugin, { token, legacyMode, inputs, isDefaultInput }) {
      const key = JSON.stringify([token.id, legacyMode]);
      for (const format of getFormats(plugin)) {
        for (const input of inputs) {
          const transformed = getIndex(format, input).get(key);
          if (transformed) {
            return { transformed, isExact: true };
          }
        }
        const transformed = getIndex(format).get(key);
        if (transformed) {
          return { transformed, isExact: inputs.length === 0 || isDefaultInput };
        }
      }
      return undefined;
    },
    hasFormat(plugin, inputs) {
      return getFormats(plugin).some((format) =>
        [undefined, ...inputs].some((input) => getIndex(format, input).size > 0),
      );
    },
  };
}

/**
 * Get the value a plugin wrote for a token, as is: it may be a reference such as
 * `var(--color-brand)`. Tokens written as several values don't have one, except for wide gamut
 * colors, whose default is their sRGB value.
 */
export function getBuiltValue({ meta, value }: TokenTransformed): string | undefined {
  if (typeof value !== 'string') {
    return value.srgb;
  }
  // Plugins that don't transform values (e.g. plugin-js) register the name in place of the value.
  return value === meta?.['token-listing']?.name ? undefined : value;
}
