import type { Logger, Resolver, TokenNormalizedSet } from '@terrazzo/parser';
import type { ModeOption } from '../lib.js';
import { error } from './logger.js';

/** Resolver input: the context to use for each modifier. */
export type ResolverInput = Record<string, string>;

/** Mode under which the parser keeps the default value of tokens that use `$extensions.mode`. */
export const DEFAULT_LEGACY_MODE = '.';

/** Name that Terrazzo gives to the modifier it builds from `$extensions.mode`. */
const LEGACY_MODIFIER = 'tzMode';

/**
 * The parser always provides a resolver: without a resolver.json, it synthesizes one whose only
 * modifier is the reserved `tzMode`. Returns the resolver only when the user wrote it.
 */
export function getUserResolver(resolver: Resolver): Resolver | undefined {
  return resolver.source.modifiers && LEGACY_MODIFIER in resolver.source.modifiers
    ? undefined
    : resolver;
}

export function getModifiers(resolver: Resolver) {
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

/**
 * Builds the modes catalog, and tells which of its modes come from `$extensions.mode`.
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
}): { modes: ModeOption[]; legacyModes: ModeOption[] } {
  const declared = resolver ? [] : configModes;
  const values = new Set(Object.values(tokens).flatMap((token) => Object.keys(token.mode)));
  values.delete(DEFAULT_LEGACY_MODE);

  const undeclared: string[] = [];
  for (const value of values) {
    const owners = declared.filter((mode) => mode.values.includes(value));
    if (owners.length > 1) {
      error(
        logger,
        `Mode value "${value}" is declared by several modes (${owners.map(({ name }) => name).join(', ')}), but $extensions.mode can't tell them apart. Give each mode distinct values, or use a resolver.json.`,
      );
    }
    if (owners.length === 0) {
      undeclared.push(value);
    }
  }

  const legacyModes = declared.filter((mode) => mode.values.some((value) => values.has(value)));
  for (const mode of legacyModes) {
    checkDefaultValue(mode, tokens, logger);
  }

  const modes = resolver ? getResolverModes({ configModes, resolver, logger }) : [...configModes];
  if (undeclared.length > 0) {
    const legacyMode: ModeOption = {
      name: LEGACY_MODIFIER,
      values: [DEFAULT_LEGACY_MODE, ...undeclared],
      default: DEFAULT_LEGACY_MODE,
      description: 'Built from $extensions.mode',
    };
    modes.push(legacyMode);
    legacyModes.push(legacyMode);
  }
  return { modes, legacyModes };
}

/** Tokens can have a value for all the modes that are declared, and another one by default. */
function checkDefaultValue(mode: ModeOption, tokens: TokenNormalizedSet, logger: Logger): void {
  if (mode.default !== undefined) {
    return;
  }
  const token = Object.values(tokens).find(
    ({ $value, mode: modeValues }) =>
      mode.values.every((v) => v in modeValues) &&
      mode.values.every((v) => JSON.stringify(modeValues[v]!.$value) !== JSON.stringify($value)),
  );
  if (token) {
    error(
      logger,
      `Mode "${mode.name}" has no value (${mode.values.join(', ')}) for which token "${token.id}" uses its default value. Add one in the \`modes\` option, and set it as the \`default\` of the mode.`,
    );
  }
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
