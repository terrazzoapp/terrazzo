import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Plugin, Resolver, TokenNormalized } from '@terrazzo/parser';
import {
  type CustomFunctionParams,
  FORMAT_ID,
  type ListedToken,
  type ListedTokenPlatform,
  type ModeOption,
  type PlatformOption,
  type TokenListing,
  type TokenListingExtension,
  type TokenListingPluginOptions,
} from './lib.js';
import { error } from './utils/logger.js';
import {
  getUserResolver,
  listVariants,
  resolveModes,
  type ResolverInput,
  type TokenVariant,
} from './utils/modes.js';
import { computePreviewValue } from './utils/preview-value.js';
import { createTransformLookup, getBuiltValue, type TransformLookup } from './utils/transforms.js';

export * from './lib.js';

/* oxlint-disable require-await */

function buildPlatformEntry({
  params,
  pid,
  platform,
  lookup,
  variant,
}: {
  params: CustomFunctionParams;
  pid: string;
  platform: PlatformOption;
  lookup: TransformLookup;
  variant: TokenVariant;
}): ListedTokenPlatform | undefined {
  function readPlugin<T>(plugin: string, field: 'name' | 'value' | 'deprecated'): T | undefined {
    const found = lookup.get(plugin, variant);
    if (!found) {
      if (!lookup.hasFormat(plugin, variant.inputs)) {
        error(
          params.logger,
          `Could not find format "${plugin}" to compute token "${field}" for platform "${pid}", please check your configuration matches the format documented in the plugin you're attempting to use.`,
        );
      }
      return undefined;
    }
    const meta = found.transformed.meta?.['token-listing'] as Record<string, unknown> | undefined;
    if (field === 'value' && meta?.value === undefined) {
      return (found.isExact ? getBuiltValue(found.transformed) : undefined) as T | undefined;
    }
    return meta?.[field] as T | undefined;
  }

  /** A field is either computed by a function, or read from a plugin. */
  function resolve<T>(
    source: string | ((params: CustomFunctionParams) => T | undefined) | undefined,
    field: 'name' | 'value' | 'deprecated',
  ): T | undefined {
    if (typeof source === 'function') {
      return source(params);
    }
    return source === undefined ? undefined : readPlugin<T>(source, field);
  }

  const option = typeof platform === 'string' ? { name: platform } : platform;

  const { filter } = option;
  if (typeof filter === 'function' ? !filter(params) : filter && !readPlugin(filter, 'name')) {
    return undefined;
  }

  const name = resolve<string>(option.name, 'name');
  if (!name) {
    return undefined;
  }
  const entry: ListedTokenPlatform = { name };

  // When the name is sourced from a plugin, the value and deprecation are too by default.
  const namePlugin = typeof option.name === 'string' ? option.name : undefined;
  const value = resolve<string>(option.value ?? namePlugin, 'value');
  if (value !== undefined && value !== '') {
    entry.value = value;
  }
  const deprecated = resolve<string | boolean>(option.deprecated ?? namePlugin, 'deprecated');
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
 * Find which resolver entry (set or modifier context) a token comes from, for the given input.
 * Returns an RFC 6901 same-document JSON Pointer string, or undefined if not found.
 */
function deriveVia(resolver: Resolver, tokenID: string, input: ResolverInput): string | undefined {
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

  // The latest source wins.
  for (const item of resolver.source.resolutionOrder.toReversed()) {
    const name = encodePointerSegment(item.name);
    if (item.type === 'set') {
      if (item.sources.some((source) => containsToken(source))) {
        return `#/sets/${name}`;
      }
    } else {
      const context = input[item.name];
      if (
        context !== undefined &&
        item.contexts[context]?.some((source) => containsToken(source))
      ) {
        return `#/modifiers/${name}/contexts/${encodePointerSegment(context)}`;
      }
    }
  }
  return undefined;
}

function encodePointerSegment(segment: string): string {
  return segment.replaceAll('~', '~0').replaceAll('/', '~1');
}

/**
 * Convert a TokenNormalized's source filename to a path relative to the anchor (resolver dir or cwd),
 * or leave it as is for remote files.
 */
function relativeSourcePath(filename: string, anchor: string): string {
  const url = new URL(filename);
  if (url.protocol !== 'file:') {
    return filename;
  }
  // path.relative on POSIX uses /, on Windows uses \. Normalize to /.
  return path.relative(anchor, fileURLToPath(url)).split(path.sep).join('/');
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

function computeMeta(
  options: TokenListingPluginOptions,
  modes: ModeOption[],
  tokens: Record<string, TokenNormalized>,
): TokenListing['meta'] {
  const meta: TokenListing['meta'] = {
    version: 1,
    authoringTool: 'Terrazzo',
  };
  if (modes.length > 0) {
    meta.modes = modes;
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

export default function BuildTokenListing(options: TokenListingPluginOptions): Plugin['build'] {
  const { platforms = {} } = options;

  return async function build({
    context: { logger },
    getTransforms,
    outputFile,
    resolver: anyResolver,
    tokens,
  }) {
    const resolver = getUserResolver(anyResolver);
    // Source paths are relative to the resolver document, or to the cwd without one.
    const resolverFile = resolver?.source._source.filename;
    const rootDir =
      resolverFile?.protocol === 'file:'
        ? path.dirname(fileURLToPath(resolverFile))
        : process.cwd();
    const lookup = createTransformLookup(getTransforms);

    function buildListingExtension(variant: TokenVariant): TokenListingExtension {
      const { mode, token, tokensSet, legacyMode, inputs } = variant;
      const params: CustomFunctionParams = { logger, mode, token, tokensSet };

      const output: TokenListingExtension = { platforms: {} };
      for (const [pid, platform] of Object.entries(platforms)) {
        const entry = buildPlatformEntry({ params, pid, platform, lookup, variant });
        if (entry) {
          output.platforms[pid] = entry;
        }
      }

      if (token.aliasChain && token.aliasChain.length > 0) {
        output.aliasChain = [...token.aliasChain];
      }

      const previewValue =
        options.previewValue?.(params) ??
        computePreviewValue({ logger, mode: legacyMode, tokensSet, token });
      if (previewValue !== '') {
        output.previewValue = String(previewValue);
      }

      const subtype = options.subtype?.(params);
      if (subtype) {
        output.subtype = subtype;
      }

      if (Object.keys(mode).length > 0) {
        output.mode = mode;
      }

      const sourceOfTruth =
        typeof options.sourceOfTruth === 'object'
          ? options.sourceOfTruth.custom?.(params)
          : undefined;
      if (sourceOfTruth) {
        output.sourceOfTruth = sourceOfTruth;
      }

      // With a resolver, tokens created by $extends are not in any file, and have no pointer.
      const { filename, node, pointer = resolver ? undefined : token.jsonID } = token.source;
      if (filename && pointer) {
        output.source = { $ref: `${relativeSourcePath(filename, rootDir)}${pointer}` };
        const via = resolver && deriveVia(resolver, token.id, inputs[0]!);
        if (via) {
          output.source.via = via;
        }
        if (node?.loc) {
          const { start, end } = node.loc;
          output.source.loc = {
            start: { line: start.line, column: start.column, offset: start.offset },
            end: { line: end.line, column: end.column, offset: end.offset },
          };
        }
      }

      return output;
    }

    const { modes, nameLegacyMode } = resolveModes({
      configModes: options.modes,
      resolver,
      tokens,
      logger,
    });
    const variants = listVariants({
      tokens,
      resolver,
      logger,
      nameLegacyMode,
      getVia: (tokenID, input) => resolver && deriveVia(resolver, tokenID, input),
    });

    const data: ListedToken[] = [];
    for (const variant of variants) {
      const { id, $type, $value, $description, $deprecated } = variant.token;
      data.push({
        $name: id,
        $type,
        ...($description ? { $description } : {}),
        $value,
        ...($deprecated === undefined ? {} : { $deprecated }),
        $extensions: { [FORMAT_ID]: buildListingExtension(variant) },
      });
    }
    const content: TokenListing = { meta: computeMeta(options, modes, tokens), data };

    // Accounting for typos.
    const filename = options.filename ?? (options as any)?.fileName ?? 'tokens.listing.json';
    outputFile(filename, JSON.stringify(content, null, 2));
  };
}
