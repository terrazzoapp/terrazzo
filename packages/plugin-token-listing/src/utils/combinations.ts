import * as momoa from '@humanwhocodes/momoa';
import {
  type BuildHookOptions,
  type ConfigInit,
  type Logger,
  parse,
  type Resolver,
  type TokenNormalized,
  type TokenNormalizedSet,
} from '@terrazzo/parser';
import type { ListedMode, ModeOption } from '../lib.js';
import { error } from './logger.js';
import { DEFAULT_LEGACY_MODE, getDefaultInput, getModifiers, type ResolverInput } from './modes.js';

type Sources = BuildHookOptions['sources'];

/** The project as it is for a value of each mode, with all conflicts between modes resolved. */
export interface Combination {
  mode: ListedMode;
  tokens: TokenNormalizedSet;
  /** Input of the resolver.json, if there is one. */
  input: ResolverInput | undefined;
  isDefaultInput: boolean;
  /** Finds the value of `$extensions.mode` that a token takes in this combination. */
  getLegacyMode: (tokenID: string) => string;
}

export interface ListCombinationsOptions {
  tokens: TokenNormalizedSet;
  /** The resolver written by the user, if any */
  resolver: Resolver | undefined;
  sources: Sources;
  /** Modes that `$extensions.mode` has values of. When a token has several, the last one wins. */
  legacyModes: ModeOption[];
  config: ConfigInit;
  logger: Logger;
}

/** Resolves tokens for each combination of modes. */
export async function listCombinations(options: ListCombinationsOptions): Promise<Combination[]> {
  const { tokens, resolver, legacyModes, config, logger } = options;

  const sizes = [
    ...(resolver ? getModifiers(resolver) : []).map(({ contexts }) => Object.keys(contexts).length),
    ...legacyModes.map(({ values }) => values.length),
  ];
  const count = sizes.reduce((total, size) => total * size, 1);
  if (count > config.permutationLimit) {
    error(
      logger,
      `Modes have ${count} combinations, but \`permutationLimit\` is ${config.permutationLimit}. Raise it in your config, as tokens can only be listed with the right values if all combinations are resolved.`,
    );
    return [];
  }

  const defaultInput = resolver && getDefaultInput(resolver);
  const inputs = resolver ? listInputs(resolver) : [undefined];
  const usedValues = new Set(Object.values(tokens).flatMap(({ mode }) => Object.keys(mode)));
  usedValues.delete(DEFAULT_LEGACY_MODE);
  const combinations: Combination[] = [];
  for (const legacyMode of combine(legacyModes)) {
    const legacyValues = Object.values(legacyMode).filter((value) => usedValues.has(value));
    const isAuthored = legacyValues.length === 0;
    // oxlint-disable-next-line no-await-in-loop -- parsing is synchronous, for the most part
    const project = isAuthored ? { tokens, resolver } : await parseWithModes(legacyValues, options);

    for (const input of inputs) {
      const authored = input ? resolver!.apply(input) : tokens;
      const resolved = input ? project.resolver!.apply(input) : project.tokens;
      combinations.push({
        mode: { ...input, ...legacyMode },
        tokens: isAuthored ? resolved : restoreSources(resolved, authored),
        input,
        isDefaultInput: input === undefined || isSameInput(input, defaultInput!),
        getLegacyMode: (tokenID) => findLegacyMode(authored[tokenID], legacyValues),
      });
    }
  }
  return combinations;
}

/**
 * Finds which modes change something, and lists it once per combination of these modes. Each
 * combination of all modes hence matches one item at most.
 */
export function splitByMode(
  combinations: Combination[],
  /** What it is in a combination. Undefined if it doesn't exist. */
  serialize: (combination: Combination) => string | undefined,
): { mode: ListedMode; matches: Combination[] }[] {
  const contents = new Map(combinations.map((c) => [c, serialize(c)]));

  const changedBy = Object.keys(combinations[0]?.mode ?? {}).filter((name) => {
    // Combinations that only differ by this mode
    const siblings = groupBy(combinations, ({ mode }) =>
      JSON.stringify({ ...mode, [name]: undefined }),
    );
    return [...siblings.values()].some((s) =>
      s.some((c) => contents.get(c) !== contents.get(s[0]!)),
    );
  });

  const items = groupBy(
    combinations.filter((c) => contents.get(c) !== undefined),
    ({ mode }) => JSON.stringify(changedBy.map((name) => [name, mode[name]])),
  );
  return [...items].map(([key, matches]) => ({
    mode: Object.fromEntries(JSON.parse(key)),
    matches,
  }));
}

/**
 * Lists the files that groups and tokens are read from, in order. Files that are only the target
 * of a `$ref` in another file are in `sources` too, but aren't part of the project on their own.
 */
export function getTokenFiles({
  sources,
  tokens,
  config,
}: Pick<ListCombinationsOptions, 'sources' | 'tokens' | 'config'>): Sources {
  const filenames = new Set([
    ...Object.values(tokens).map(({ source }) => source.filename),
    ...config.tokens.map(({ href }) => href),
  ]);
  // All the tokens of a file may be overridden by other files
  function hasToken(node: unknown, path: string[] = []): boolean {
    return (
      isRecord(node) &&
      ('$value' in node
        ? path.join('.') in tokens
        : Object.entries(node).some(([key, child]) => hasToken(child, [...path, key])))
    );
  }
  return sources.filter(
    ({ filename, document }) => filenames.has(filename.href) || hasToken(momoa.evaluate(document)),
  );
}

/** Lists the inputs of a resolver, starting with the default one. */
function listInputs(resolver: Resolver): ResolverInput[] {
  const defaultInput = getDefaultInput(resolver);
  const inputs = resolver.listPermutations?.() ?? [];
  return [defaultInput, ...inputs.filter((input) => !isSameInput(input, defaultInput))];
}

function groupBy<T>(items: T[], getKey: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const key = getKey(item);
    const group = groups.get(key);
    if (group) {
      group.push(item);
    } else {
      groups.set(key, [item]);
    }
  }
  return groups;
}

function isSameInput(a: ResolverInput, b: ResolverInput): boolean {
  return Object.keys(b).every((name) => a[name] === b[name]);
}

function combine(modes: ModeOption[]): ListedMode[] {
  return modes.reduce<ListedMode[]>(
    (combinations, { name, values }) =>
      values.flatMap((value) => combinations.map((mode) => ({ ...mode, [name]: value }))),
    [{}],
  );
}

/**
 * Parses the project as if tokens only had the value of `$extensions.mode` that applies to them.
 * The parser resolves these values on their own, so an alias to a token that varies by another
 * mode has the wrong value when both modes apply, and so do composite tokens in any mode.
 */
async function parseWithModes(
  values: string[],
  { tokens, resolver, sources, config, logger }: ListCombinationsOptions,
) {
  const text = new Map(
    sources.map((source) => [
      source.filename.href,
      JSON.stringify(applyModes(readSource(source), values)),
    ]),
  );
  const filenames = resolver
    ? [resolver.source._source.filename!]
    : getTokenFiles({ sources, tokens, config }).map(({ filename }) => filename);
  return await parse(
    filenames.map((filename) => ({ filename, src: text.get(filename.href)! })),
    {
      config,
      logger,
      skipLint: true,
      // oxlint-disable-next-line require-await
      req: async ({ href }) => text.get(href)!,
    },
  );
}

/** Reads a file as it was written: the parser replaces the $refs of JSON documents. */
function readSource({ src, document }: Sources[number]): unknown {
  const isJSON = /^\s*[{["]/.test(src);
  return momoa.evaluate(isJSON ? momoa.parse(src, { mode: 'jsonc' }) : document);
}

function applyModes(node: unknown, values: string[]): unknown {
  if (Array.isArray(node)) {
    return node.map((item) => applyModes(item, values));
  }
  if (!isRecord(node)) {
    return node;
  }
  const { mode, ...$extensions } = isRecord(node.$extensions) ? node.$extensions : {};
  if (isRecord(mode)) {
    const value = values.findLast((v) => Object.hasOwn(mode, v));
    return { ...node, $extensions, ...(value !== undefined && { $value: mode[value] }) };
  }
  if ('$value' in node) {
    return node;
  }
  return Object.fromEntries(Object.entries(node).map(([k, v]) => [k, applyModes(v, values)]));
}

/** Points tokens to the sources written by the user, rather than to the ones modes are applied to. */
function restoreSources(tokens: TokenNormalizedSet, authored: TokenNormalizedSet) {
  return Object.fromEntries(
    Object.entries(tokens).map(([id, token]) => [
      id,
      { ...token, source: authored[id]?.source ?? token.source } as TokenNormalized,
    ]),
  );
}

function findLegacyMode(token: TokenNormalized | undefined, values: string[]): string {
  const authored = isRecord(token?.$extensions?.mode) ? token.$extensions.mode : {};
  return (
    values.findLast((value) => value in authored) ??
    // Tokens also have the modes of the tokens that they are aliases of
    values.findLast((value) => value in (token?.mode ?? {})) ??
    DEFAULT_LEGACY_MODE
  );
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}
