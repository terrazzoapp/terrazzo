import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type {
  Logger,
  Plugin,
  Resolver,
  TokenNormalized,
  TokenTransformed,
  TransformParams,
} from '@terrazzo/parser';
import {
  type BuildListingExtensionOptions,
  FORMAT_ID,
  type ListedTokenPlatform,
  type ModeOption,
  type PlatformOption,
  type TokenListing,
  type TokenListingExtension,
  type TokenListingPluginOptions,
} from './lib.js';
import { error } from './utils/logger.js';
import { computePreviewValue } from './utils/preview-value.js';

export * from './lib.js';

/* oxlint-disable require-await */

function lookupTransformed({
  getTransforms,
  plugin,
  mode,
  tokenID,
}: {
  getTransforms: (params: TransformParams) => TokenTransformed[];
  plugin: string;
  mode: string | undefined;
  tokenID: string;
}): TokenTransformed | undefined {
  const direct = getTransforms({ format: plugin, id: tokenID, mode });
  if (direct[0]) {
    return direct[0];
  }
  const fallback = getTransforms({
    format: plugin.replace('@terrazzo/plugin-', ''),
    id: tokenID,
    mode,
  });
  return fallback[0];
}

function pluginExists({
  getTransforms,
  plugin,
}: {
  getTransforms: (params: TransformParams) => TokenTransformed[];
  plugin: string;
}): boolean {
  return (
    getTransforms({ format: plugin, id: '*' }).length > 0 ||
    getTransforms({ format: plugin.replace('@terrazzo/plugin-', ''), id: '*' }).length > 0
  );
}

/**
 * Get the value a plugin wrote for a token, as is: it may be a reference such as
 * `var(--color-brand)`. Tokens written as several values don't have one, except for wide gamut
 * colors, whose default is their sRGB value.
 */
function getBuiltValue({ meta, value }: TokenTransformed): string | undefined {
  if (typeof value !== 'string') {
    return value.srgb;
  }
  // Plugins that don't transform values (e.g. plugin-js) register the name in place of the value.
  return value === meta?.['token-listing']?.name ? undefined : value;
}

function getPluginField<T>({
  getTransforms,
  logger,
  mode,
  pid,
  plugin,
  field,
  token,
}: {
  getTransforms: (params: TransformParams) => TokenTransformed[];
  logger: Logger;
  mode: string | undefined;
  pid: string;
  plugin: string;
  field: 'name' | 'value' | 'deprecated';
  token: TokenNormalized;
}): T | undefined {
  const transformed = lookupTransformed({ getTransforms, plugin, mode, tokenID: token.id });
  if (transformed) {
    const meta = transformed.meta?.['token-listing'] as Record<string, unknown> | undefined;
    if (field === 'value' && meta?.value === undefined) {
      return getBuiltValue(transformed) as T | undefined;
    }
    return meta?.[field] as T | undefined;
  }
  if (!pluginExists({ getTransforms, plugin })) {
    error(
      logger,
      `Could not find format "${plugin}" to compute token "${field}" for platform "${pid}", please check your configuration matches the format documented in the plugin you're attempting to use.`,
    );
  }
  return undefined;
}

function buildPlatformEntry({
  getTransforms,
  logger,
  mode,
  pid,
  platform,
  token,
  tokensSet,
}: {
  getTransforms: (params: TransformParams) => TokenTransformed[];
  logger: Logger;
  mode: string;
  pid: string;
  platform: PlatformOption;
  token: TokenNormalized;
  tokensSet: Record<string, TokenNormalized>;
}): ListedTokenPlatform | undefined {
  // Whole platform shorthand — plugin name string.
  if (typeof platform === 'string') {
    const name = getPluginField<string>({
      getTransforms,
      logger,
      mode,
      pid,
      plugin: platform,
      field: 'name',
      token,
    });
    if (!name) {
      return undefined;
    }
    const entry: ListedTokenPlatform = { name };
    const value = getPluginField<string>({
      getTransforms,
      logger,
      mode,
      pid,
      plugin: platform,
      field: 'value',
      token,
    });
    if (value !== undefined && value !== '') {
      entry.value = value;
    }
    const deprecated = getPluginField<string | boolean>({
      getTransforms,
      logger,
      mode,
      pid,
      plugin: platform,
      field: 'deprecated',
      token,
    });
    if (deprecated !== undefined) {
      entry.deprecated = deprecated;
    }
    return entry;
  }

  // Object form. Resolve filter first.
  let included = true;
  if (typeof platform.filter === 'string') {
    included = !!getPluginField<string>({
      getTransforms,
      logger,
      mode,
      pid,
      plugin: platform.filter,
      field: 'name',
      token,
    });
  } else if (typeof platform.filter === 'function') {
    included = platform.filter({ logger, mode, tokensSet, token });
  }
  if (!included) {
    return undefined;
  }

  // Resolve name.
  let name: string | undefined;
  if (typeof platform.name === 'string') {
    name = getPluginField<string>({
      getTransforms,
      logger,
      mode,
      pid,
      plugin: platform.name,
      field: 'name',
      token,
    });
  } else if (typeof platform.name === 'function') {
    name = platform.name({ logger, mode, tokensSet, token });
  }
  if (!name) {
    return undefined;
  }
  const entry: ListedTokenPlatform = { name };

  // Resolve value.
  let value: string | undefined;
  if (typeof platform.value === 'string') {
    value = getPluginField<string>({
      getTransforms,
      logger,
      mode,
      pid,
      plugin: platform.value,
      field: 'value',
      token,
    });
  } else if (typeof platform.value === 'function') {
    value = platform.value({ logger, mode, tokensSet, token });
  } else if (typeof platform.name === 'string') {
    // Implicit: when name is sourced from a plugin, also try to source value from it.
    value = getPluginField<string>({
      getTransforms,
      logger,
      mode,
      pid,
      plugin: platform.name,
      field: 'value',
      token,
    });
  }
  if (value !== undefined && value !== '') {
    entry.value = value;
  }

  // Resolve deprecated.
  let deprecated: string | boolean | undefined;
  if (typeof platform.deprecated === 'string') {
    deprecated = getPluginField<string | boolean>({
      getTransforms,
      logger,
      mode,
      pid,
      plugin: platform.deprecated,
      field: 'deprecated',
      token,
    });
  } else if (typeof platform.deprecated === 'function') {
    deprecated = platform.deprecated({ logger, mode, tokensSet, token });
  } else if (typeof platform.name === 'string') {
    // Implicit: when name is sourced from a plugin, also try to source deprecated from it.
    deprecated = getPluginField<string | boolean>({
      getTransforms,
      logger,
      mode,
      pid,
      plugin: platform.name,
      field: 'deprecated',
      token,
    });
  }
  if (deprecated !== undefined) {
    entry.deprecated = deprecated;
  }

  return entry;
}

function getPlatformDescription(platform: PlatformOption): { description?: string } {
  if (typeof platform === 'string') {
    return { description: `Automatically generated from ${platform}` };
  }
  return { description: platform.description };
}

function mapValues<T, U>(
  obj: Record<string, T>,
  fn: (value: T, key: string) => U,
): Record<string, U> {
  const out: Record<string, U> = {};
  for (const [key, value] of Object.entries(obj)) {
    out[key] = fn(value as T, key);
  }
  return out;
}

/**
 * Find which resolver entry (set or modifier context) contains the given token id at the given mode.
 * Returns an RFC 6901 same-document JSON Pointer string, or undefined if not found.
 */
function deriveVia({
  resolver,
  tokenID,
  mode,
}: {
  resolver: Resolver;
  tokenID: string;
  mode: string;
}): string | undefined {
  const segments = tokenID.split('.');
  function containsToken(group: unknown): boolean {
    let node: unknown = group;
    for (const segment of segments) {
      if (!node || typeof node !== 'object') {
        return false;
      }
      node = (node as Record<string, unknown>)[segment];
    }
    if (!node || typeof node !== 'object') {
      return false;
    }
    return '$value' in (node as Record<string, unknown>);
  }

  // Walk resolutionOrder backwards so the latest source wins.
  const items = resolver.source.resolutionOrder ?? [];
  for (let i = items.length - 1; i >= 0; i--) {
    const item = items[i]!;
    if (item.type === 'set') {
      for (const source of item.sources) {
        if (containsToken(source)) {
          return `#/sets/${encodePointerSegment(item.name)}`;
        }
      }
    } else if (item.type === 'modifier') {
      // Try the listing's mode first if it matches one of this modifier's contexts.
      const ctxNames = Object.keys(item.contexts);
      const candidates: string[] = [];
      if (mode && ctxNames.includes(mode)) {
        candidates.push(mode);
      } else if (item.default && ctxNames.includes(item.default)) {
        candidates.push(item.default);
      }
      for (const ctxName of candidates) {
        for (const source of item.contexts[ctxName] ?? []) {
          if (containsToken(source)) {
            return `#/modifiers/${encodePointerSegment(item.name)}/contexts/${encodePointerSegment(ctxName)}`;
          }
        }
      }
    }
  }
  return undefined;
}

function encodePointerSegment(segment: string): string {
  return segment.replaceAll('~', '~0').replaceAll('/', '~1');
}

/** Convert a TokenNormalized's source filename to a path relative to the anchor (resolver dir or cwd). */
function relativeSourcePath(filename: string, anchor: string): string {
  let absolute = filename;
  if (filename.startsWith('file://')) {
    try {
      absolute = fileURLToPath(filename);
    } catch {
      absolute = filename;
    }
  }
  const relative = path.relative(anchor, absolute);
  // path.relative on POSIX uses /, on Windows uses \. Normalize to /.
  return relative.split(path.sep).join('/');
}

/** Build meta.groups from all tokens' immediate parent groups. */
function buildGroupsMeta(
  tokens: Record<string, TokenNormalized>,
): Record<string, { description?: string; deprecated?: string | boolean }> | undefined {
  const groups: Record<string, { description?: string; deprecated?: string | boolean }> = {};
  for (const token of Object.values(tokens)) {
    const g = token.group;
    if (!g?.id || groups[g.id]) {
      continue;
    }
    const entry: { description?: string; deprecated?: string | boolean } = {};
    if (typeof g.$description === 'string' && g.$description.length > 0) {
      entry.description = g.$description;
    }
    if (g.$deprecated !== undefined && g.$deprecated !== false) {
      entry.deprecated = g.$deprecated;
    }
    if (entry.description !== undefined || entry.deprecated !== undefined) {
      groups[g.id] = entry;
    }
  }
  return Object.keys(groups).length > 0 ? groups : undefined;
}

/**
 * The parser always provides a resolver: without a resolver.json, it synthesizes one whose only
 * modifier is the reserved `tzMode`. Returns the resolver only when the user wrote it.
 */
function getUserResolver(resolver: Resolver): Resolver | undefined {
  return resolver.source.modifiers && 'tzMode' in resolver.source.modifiers ? undefined : resolver;
}

/**
 * Builds the modes catalog. Without a resolver, modes come from the plugin config. With one, they
 * are derived from its modifiers, and the config may only override their descriptions: any other
 * divergence is an error, as the resolver is the source of truth for mode identity.
 */
function resolveModes({
  configModes = [],
  resolver,
  logger,
}: {
  configModes: ModeOption[] | undefined;
  resolver: Resolver | undefined;
  logger: Logger;
}): ModeOption[] {
  if (!resolver) {
    return configModes;
  }

  const modes = new Map<string, ModeOption>();
  for (const item of resolver.source.resolutionOrder) {
    if (item.type === 'modifier') {
      modes.set(item.name, {
        name: item.name,
        values: Object.keys(item.contexts),
        ...(item.description ? { description: item.description } : {}),
        ...(item.default === undefined ? {} : { default: item.default }),
      });
    }
  }

  for (const { name, values, description, default: defaultValue } of configModes) {
    const mode = modes.get(name);
    if (!mode) {
      error(logger, `Mode "${name}" does not match any modifier in the resolver.`);
      continue;
    }
    const isSameValues =
      values.length === mode.values.length && values.every((value) => mode.values.includes(value));
    if (!isSameValues) {
      error(
        logger,
        `Mode "${name}" has values [${values.join(', ')}], but the resolver declares [${mode.values.join(', ')}].`,
      );
    }
    if (defaultValue !== undefined && defaultValue !== mode.default) {
      error(
        logger,
        `Mode "${name}" has default "${defaultValue}", but the resolver declares ${mode.default === undefined ? 'no default' : `default "${mode.default}"`}.`,
      );
    }
    if (description) {
      mode.description = description;
    }
  }

  return [...modes.values()];
}

function computeMeta(
  options: TokenListingPluginOptions,
  resolvedModes: ModeOption[],
  tokens: Record<string, TokenNormalized>,
): TokenListing['meta'] {
  const meta: TokenListing['meta'] = {
    version: 1,
    authoringTool: 'Terrazzo',
  };
  if (resolvedModes.length > 0) {
    meta.modes = resolvedModes;
  }
  if (options.platforms && Object.keys(options.platforms).length > 0) {
    meta.platforms = mapValues(options.platforms, getPlatformDescription);
  }
  const groups = buildGroupsMeta(tokens);
  if (groups) {
    meta.groups = groups;
  }
  const sourceOfTruthMeta =
    typeof options.sourceOfTruth === 'string'
      ? options.sourceOfTruth
      : options.sourceOfTruth?.default;
  if (sourceOfTruthMeta) {
    meta.sourceOfTruth = sourceOfTruthMeta;
  }

  return meta;
}

function computeData({
  buildListingExtension,
  tokensSet,
  ...context
}: Omit<BuildListingExtensionOptions, 'mode' | 'token'> & {
  buildListingExtension: (options: BuildListingExtensionOptions) => TokenListingExtension;
}): TokenListing['data'] {
  const data: TokenListing['data'] = [];
  for (const token of Object.values(tokensSet)) {
    for (const [mode, tokenInMode] of Object.entries(token.mode)) {
      data.push({
        $name: token.id,
        $type: token.$type,
        ...(token.$description ? { $description: token.$description } : {}),
        $value: tokenInMode ? tokenInMode.$value : token.$value,
        ...(token.$deprecated === undefined ? {} : { $deprecated: token.$deprecated }),
        $extensions: {
          [FORMAT_ID]: buildListingExtension({ ...context, mode, token, tokensSet }),
        },
      });
    }
  }
  return data;
}

export default function BuildTokenListing(options: TokenListingPluginOptions): Plugin['build'] {
  const { platforms = {} } = options;

  // oxlint-disable-next-line func-style
  const buildListingExtension = ({
    getTransforms,
    logger,
    mode,
    resolver,
    resolverRootDir,
    token,
    tokensSet,
  }: BuildListingExtensionOptions): TokenListingExtension => {
    const computedPlatforms: Record<string, ListedTokenPlatform> = {};
    for (const [pid, platform] of Object.entries(platforms)) {
      const entry = buildPlatformEntry({
        getTransforms,
        logger,
        mode,
        pid,
        platform,
        token,
        tokensSet,
      });
      if (entry) {
        computedPlatforms[pid] = entry;
      }
    }

    const output: TokenListingExtension = {
      platforms: computedPlatforms,
    };

    // aliasChain
    const modeValue = token.mode[mode];
    const aliasChain = modeValue?.aliasChain ?? token.aliasChain;
    if (aliasChain && aliasChain.length > 0) {
      output.aliasChain = [...aliasChain];
    }

    // previewValue
    const previewRaw = options.previewValue?.({ logger, mode, tokensSet, token });
    let previewValue: string | undefined;
    if (typeof previewRaw === 'number') {
      previewValue = String(previewRaw);
    } else if (typeof previewRaw === 'string') {
      previewValue = previewRaw;
    } else {
      previewValue = computePreviewValue({ logger, mode, tokensSet, token });
    }
    if (previewValue && previewValue !== '') {
      output.previewValue = previewValue;
    }

    // subtype
    const subtype = options.subtype?.({ logger, mode, tokensSet, token });
    if (subtype) {
      output.subtype = subtype;
    }

    // mode
    if (mode !== '.') {
      output.mode = mode;
    }

    // sourceOfTruth (per-token)
    const sourceOfTruth =
      typeof options.sourceOfTruth === 'object'
        ? options.sourceOfTruth?.custom?.({ logger, mode, tokensSet, token })
        : undefined;
    if (sourceOfTruth) {
      output.sourceOfTruth = sourceOfTruth;
    }

    // source
    const sourceFilename = token.source?.filename;
    if (sourceFilename) {
      const filePath = relativeSourcePath(sourceFilename, resolverRootDir);
      // token.jsonID already starts with '#/'.
      const $ref = filePath ? `${filePath}${token.jsonID}` : token.jsonID;
      const sourceField: TokenListingExtension['source'] = { $ref };
      if (resolver) {
        const via = deriveVia({ resolver, tokenID: token.id, mode });
        if (via) {
          sourceField.via = via;
        }
      }
      const loc = token.source.node?.loc;
      if (loc) {
        sourceField.loc = {
          start: { line: loc.start.line, column: loc.start.column, offset: loc.start.offset },
          end: { line: loc.end.line, column: loc.end.column, offset: loc.end.offset },
        };
      }
      output.source = sourceField;
    }

    return output;
  };

  return async function build({
    context: { logger },
    getTransforms,
    outputFile,
    resolver,
    tokens,
  }) {
    const userResolver = getUserResolver(resolver);
    // Source paths are relative to the resolver document, or to the cwd without one.
    const resolverFile = userResolver?.source._source.filename;
    const resolverRootDir =
      resolverFile?.protocol === 'file:'
        ? path.dirname(fileURLToPath(resolverFile))
        : process.cwd();

    const resolvedModes = resolveModes({
      configModes: options.modes,
      resolver: userResolver,
      logger,
    });

    const content: TokenListing = {
      meta: computeMeta(options, resolvedModes, tokens),
      data: computeData({
        buildListingExtension,
        getTransforms,
        logger,
        resolver: userResolver,
        resolverRootDir,
        tokensSet: tokens,
      }),
    };

    // Accounting for typos.
    const filename = options.filename ?? (options as any)?.fileName ?? 'tokens.listing.json';
    outputFile(filename, JSON.stringify(content, null, 2));
  };
}
