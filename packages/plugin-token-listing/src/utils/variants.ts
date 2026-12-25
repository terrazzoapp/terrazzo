import type { TokenNormalized, TokenNormalizedSet } from '@terrazzo/parser';
import type { ListedMode } from '../lib.js';
import { type Combination, splitByMode } from './combinations.js';
import { DEFAULT_LEGACY_MODE, type ResolverInput } from './modes.js';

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
 * Lists the variants of every token: one for each combination of the modes that change the token,
 * and only of those. What a variant says of a token is therefore true whatever the value of the
 * modes that it does not mention.
 */
export function listVariants(
  combinations: Combination[],
  /** Finds the resolver entry that a token comes from */
  getVia: (tokenID: string, input: ResolverInput | undefined) => string | undefined,
): TokenVariant[] {
  const ids = new Set(combinations.flatMap(({ tokens }) => Object.keys(tokens)));
  return [...ids].flatMap((id) =>
    splitByMode(combinations, ({ tokens, input }) => {
      const token = tokens[id];
      return token && serialize(token, getVia(id, input));
    }).map(({ mode, matches }) => {
      const { tokens, getLegacyMode } = matches[0]!;
      return {
        mode,
        token: tokens[id]!,
        tokensSet: tokens,
        inputs: matches.flatMap(({ input }) => (input ? [input] : [])),
        isDefaultInput: matches.some(({ isDefaultInput }) => isDefaultInput),
        legacyMode: getLegacyMode(id),
      };
    }),
  );
}

/** Serializes all that a listing entry says of a token, to find out what changes it. */
function serialize(token: TokenNormalized, via: string | undefined): string {
  const { $type, $description, $deprecated, $value, aliasChain, mode } = token;
  const { originalValue } = mode[DEFAULT_LEGACY_MODE]!;
  return JSON.stringify([$type, $description, $deprecated, $value, aliasChain, originalValue, via]);
}
