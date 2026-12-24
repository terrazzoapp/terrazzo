import type { Logger, Resolver, TokenNormalized, TokenNormalizedSet } from '@terrazzo/parser';
import type { ListedMode, ModeOption } from '../lib.js';
import { error, warn } from './logger.js';

/** Resolver input: the context to use for each modifier. */
export type ResolverInput = Record<string, string>;

/** Mode under which the parser keeps the default value of tokens that use `$extensions.mode`. */
export const DEFAULT_LEGACY_MODE = '.';

/** Name that Terrazzo gives to the modifier it builds from `$extensions.mode`. */
const LEGACY_MODIFIER = 'tzMode';

/** What a token is in the modes of a listing entry. */
export interface TokenVariant {
  /** Modes that this variant is specific to. Empty when it is not specific to any. */
  mode: ListedMode;
  /** The token, as it is in these modes. */
  token: TokenNormalized;
  /** All tokens, as they are in these modes. */
  tokensSet: TokenNormalizedSet;
  /** Resolver inputs that all produce this variant. Empty without a resolver.json. */
  inputs: ResolverInput[];
  /** Whether plugins that only build the default resolver input build this variant. */
  isDefaultInput: boolean;
  /** Mode in `$extensions.mode` that this variant takes its value from. */
  legacyMode: string;
}

/**
 * The parser always provides a resolver: without a resolver.json, it synthesizes one whose only
 * modifier is the reserved `tzMode`. Returns the resolver only when the user wrote it.
 */
export function getUserResolver(resolver: Resolver): Resolver | undefined {
  return resolver.source.modifiers && LEGACY_MODIFIER in resolver.source.modifiers
    ? undefined
    : resolver;
}

function getModifiers(resolver: Resolver) {
  return resolver.source.resolutionOrder.filter((item) => item.type === 'modifier');
}

/** The input that the parser uses by default */
export function getDefaultInput(resolver: Resolver): ResolverInput {
  return Object.fromEntries(
    getModifiers(resolver).map(({ name, contexts }) => [
      name,
      resolver.inputDefault[name] ?? Object.keys(contexts)[0]!,
    ]),
  );
}

/** Lists the inputs of a resolver, starting with the default one. */
function listInputs(resolver: Resolver, logger: Logger): ResolverInput[] {
  const contexts = getModifiers(resolver).map(
    ({ name, contexts: c }) => [name, Object.keys(c)] as const,
  );
  const defaultInput = getDefaultInput(resolver);

  let inputs = resolver.listPermutations?.();
  if (!inputs) {
    warn(
      logger,
      'The resolver has more permutations than `permutationLimit`, so modifiers are listed one at a time, with the default context of the others. Tokens that depend on several modifiers may miss combinations. Raise `permutationLimit` to list them all.',
    );
    inputs = contexts.flatMap(([name, values]) =>
      values.map((value) => ({ ...defaultInput, [name]: value })),
    );
  }

  return [
    defaultInput,
    ...inputs.filter((input) => contexts.some(([name]) => input[name] !== defaultInput[name])),
  ];
}

/**
 * Lists the variants of every token: one for each combination of contexts of the modifiers that
 * change the token, and only of those. What a variant says of a token is therefore true whatever
 * the context of the modifiers that its mode does not mention.
 */
export function listVariants({
  tokens,
  resolver,
  logger,
  nameLegacyMode,
  getVia,
}: {
  tokens: TokenNormalizedSet;
  /** The resolver written by the user, if any */
  resolver: Resolver | undefined;
  logger: Logger;
  /** Names the mode that a value of `$extensions.mode` belongs to */
  nameLegacyMode: (value: string) => string;
  /** Finds the resolver entry that a token comes from */
  getVia: (tokenID: string, input: ResolverInput) => string | undefined;
}): TokenVariant[] {
  const inputs = resolver ? listInputs(resolver, logger) : [{}];
  const sets = resolver ? inputs.map((input) => resolver.apply(input)) : [tokens];
  const modifiers = resolver ? getModifiers(resolver).map(({ name }) => name) : [];

  // For each modifier, inputs that only differ by its context
  const siblings = modifiers.map((modifier) => {
    const groups = new Map<string, number[]>();
    for (const [i, input] of inputs.entries()) {
      const key = JSON.stringify(modifiers.map((name) => name !== modifier && input[name]));
      groups.set(key, [...(groups.get(key) ?? []), i]);
    }
    return [modifier, [...groups.values()]] as const;
  });

  const variants: TokenVariant[] = [];
  for (const id of new Set(sets.flatMap((set) => Object.keys(set)))) {
    const contents = sets.map((set, i) => set[id] && serialize(set[id], getVia(id, inputs[i]!)));
    const changedBy = siblings
      .filter(([, groups]) => groups.some((g) => g.some((i) => contents[i] !== contents[g[0]!])))
      .map(([modifier]) => modifier);

    const inputsByMode = new Map<string, number[]>();
    for (const [i, input] of inputs.entries()) {
      if (sets[i]![id]) {
        const key = JSON.stringify(changedBy.map((modifier) => [modifier, input[modifier]]));
        inputsByMode.set(key, [...(inputsByMode.get(key) ?? []), i]);
      }
    }

    for (const [key, indices] of inputsByMode) {
      const tokensSet = sets[indices[0]!]!;
      const token = tokensSet[id]!;
      const mode: ListedMode = Object.fromEntries(JSON.parse(key));
      for (const [legacyMode, value] of Object.entries(token.mode)) {
        const isDefault = legacyMode === DEFAULT_LEGACY_MODE;
        variants.push({
          mode: isDefault ? mode : { ...mode, [nameLegacyMode(legacyMode)]: legacyMode },
          token: isDefault
            ? token
            : ({
                ...token,
                $value: value.$value,
                aliasOf: value.aliasOf,
                aliasChain: value.aliasChain,
                originalValue: value.originalValue,
              } as TokenNormalized),
          tokensSet,
          inputs: resolver ? indices.map((i) => inputs[i]!) : [],
          isDefaultInput: indices[0] === 0,
          legacyMode,
        });
      }
    }
  }
  return variants;
}

/** Serializes all that a listing entry says of a token, to find out what changes it. */
function serialize(token: TokenNormalized, via: string | undefined): string {
  return JSON.stringify([
    token.$type,
    token.$description,
    token.$deprecated,
    Object.entries(token.mode).map(([name, { $value, aliasChain, originalValue }]) => [
      name,
      $value,
      aliasChain,
      originalValue,
    ]),
    via,
  ]);
}

/**
 * Builds the modes catalog, and a function that names the mode of `$extensions.mode` values.
 *
 * With a resolver, modes are derived from its modifiers, and the plugin config may only override
 * their descriptions: any other divergence is an error, as the resolver is the source of truth
 * for mode identity. Without one, modes come from the plugin config.
 *
 * Values of `$extensions.mode` don't say which mode they belong to, so they are looked up in the
 * plugin config, and otherwise go to a `tzMode` mode, as in Terrazzo's own resolver inputs.
 */
export function resolveModes({
  configModes = [],
  resolver,
  tokens,
  logger,
}: {
  configModes: ModeOption[] | undefined;
  resolver: Resolver | undefined;
  tokens: TokenNormalizedSet;
  logger: Logger;
}): { modes: ModeOption[]; nameLegacyMode: (value: string) => string } {
  const modes = resolver ? getResolverModes({ configModes, resolver, logger }) : [...configModes];

  const names = new Map<string, string>();
  const undeclared: string[] = [];
  const legacyModes = new Set(Object.values(tokens).flatMap((token) => Object.keys(token.mode)));
  legacyModes.delete(DEFAULT_LEGACY_MODE);
  for (const value of legacyModes) {
    const [mode, ...others] = resolver ? [] : modes.filter(({ values }) => values.includes(value));
    if (others.length > 0) {
      error(
        logger,
        `Mode value "${value}" is declared by several modes (${[mode!, ...others].map(({ name }) => name).join(', ')}), but $extensions.mode can't tell them apart. Give each mode distinct values, or use a resolver.json.`,
      );
    }
    if (mode) {
      names.set(value, mode.name);
    } else {
      undeclared.push(value);
    }
  }
  if (undeclared.length > 0) {
    modes.push({
      name: LEGACY_MODIFIER,
      values: undeclared,
      description: 'Built from $extensions.mode',
    });
  }

  return { modes, nameLegacyMode: (value) => names.get(value) ?? LEGACY_MODIFIER };
}

function getResolverModes({
  configModes,
  resolver,
  logger,
}: {
  configModes: ModeOption[];
  resolver: Resolver;
  logger: Logger;
}): ModeOption[] {
  const modes = new Map<string, ModeOption>();
  for (const { name, contexts, description, default: defaultValue } of getModifiers(resolver)) {
    modes.set(name, {
      name,
      values: Object.keys(contexts),
      ...(description ? { description } : {}),
      ...(defaultValue === undefined ? {} : { default: defaultValue }),
    });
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
