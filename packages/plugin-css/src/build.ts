import type { BuildHookOptions, Config, Logger, TokenTransformed } from '@terrazzo/parser';
import { generateShorthand, makeCSSVar } from '@terrazzo/token-tools/css';
import {
  addDeclUnique,
  cachedMatcher,
  createSubValueIdFormatter,
  type CSSDeclaration,
  type CSSPluginOptions,
  type CSSRule,
  decl,
  FORMAT_ID,
  getIndentFromPrepare,
  isSelfReference,
  PLUGIN_NAME,
  printRules,
  rule,
} from './lib.js';
import generateUtilityCSS from './utility-css.js';

const P3_MQ = '@media (color-gamut: p3)';
const REC2020_MQ = '@media (color-gamut: rec2020)';

/**
 * Get description from metadata with fallback to token.$description
 * Preserves the descriptions and alias descriptions.
 */
function getDescription(token: any): string | undefined {
  return token.meta?.['plugin-css']?.description ?? token.token.$description;
}

export interface BuildFormatOptions {
  logger: Logger;
  include: CSSPluginOptions['include'];
  exclude: CSSPluginOptions['exclude'];
  getTransforms: BuildHookOptions['getTransforms'];
  modeSelectors: CSSPluginOptions['modeSelectors'];
  alphabetize?: Config['alphabetize'];
  permutations: CSSPluginOptions['permutations'];
  utility: CSSPluginOptions['utility'];
  baseSelector: string;
  baseScheme: CSSPluginOptions['baseScheme'];
  propertyDefinitions: boolean;
  omitTypographyShorthand: CSSPluginOptions['omitTypographyShorthand'];
  subValueVariableName: CSSPluginOptions['subValueVariableName'];
}

const TOKEN_TYPE_SYNTAX: Record<string, string> = {
  color: '<color>',
  dimension: '<length>',
  duration: '<time>',
  fontWeight: '<integer>',
  number: '<number>',
  boolean: '<integer>',
  fontFamily: '*',
  string: '*',
  cubicBezier: '*',
  border: '*',
  shadow: '*',
  gradient: '*',
  typography: '*',
  transition: '*',
  strokeStyle: '*',
  link: '<url>',
};

const SUB_PROPERTY_SYNTAX: Record<string, Record<string, string>> = {
  border: { color: '<color>', width: '<length>', style: '*' },
  shadow: {
    color: '<color>',
    'offset-x': '<length>',
    'offset-y': '<length>',
    blur: '<length>',
    spread: '<length>',
  },
  transition: { duration: '<time>', delay: '<time>', 'timing-function': '*' },
  typography: {
    'font-family': '*',
    'font-size': '<length>',
    'font-weight': '<integer>',
    'line-height': '*',
    'letter-spacing': '<length>',
    'font-style': '*',
    'font-variant': '*',
    'font-variation-settings': '*',
    'text-decoration': '*',
    'text-transform': '*',
  },
  strokeStyle: { 'dash-array': '*', 'line-cap': '*' },
};

function generatePropertyDefinition(
  localID: string,
  syntax: string,
  initialValue?: string,
): CSSRule {
  const children: CSSDeclaration[] = [decl('syntax', `'${syntax}'`), decl('inherits', 'true')];
  if (initialValue) {
    children.push(decl('initial-value', initialValue));
  }
  return rule([`@property ${localID}`], children);
}

function generatePropertyDefinitions(
  tokens: TokenTransformed[],
  options: {
    include: (id: string) => boolean;
    exclude: (id: string) => boolean;
    formatSubValueId: (
      variableName: string,
      subValueName: string,
      token: TokenTransformed,
    ) => string;
  },
): CSSRule[] {
  const properties: CSSRule[] = [];
  const seen = new Set<string>();

  for (const token of tokens) {
    const localID = token.localID;
    if (!localID) {
      continue;
    }
    if (!options.include(token.token.id) || options.exclude(token.token.id)) {
      continue;
    }

    const cssSyntax = TOKEN_TYPE_SYNTAX[token.token.$type] ?? '*';

    let singleValue: string | undefined;
    if (token.type === 'SINGLE_VALUE') {
      singleValue = token.value;
    } else if (token.value.srgb && token.value.p3 && token.value.rec2020) {
      singleValue = token.value.srgb;
    }

    if (singleValue !== undefined) {
      if (seen.has(localID)) {
        continue;
      }
      seen.add(localID);
      if (!token.token.aliasOf && cssSyntax !== '*') {
        properties.push(generatePropertyDefinition(localID, cssSyntax, singleValue));
      } else {
        properties.push(generatePropertyDefinition(localID, '*'));
      }
    } else if (token.type === 'MULTI_VALUE') {
      for (const [name, subValue] of Object.entries(token.value)) {
        const subID = name === '.' ? localID : options.formatSubValueId(localID, name, token);
        if (seen.has(subID)) {
          continue;
        }
        seen.add(subID);
        const subSyntax = SUB_PROPERTY_SYNTAX[token.token.$type]?.[name] ?? '*';
        if (!token.token.aliasOf && subSyntax !== '*') {
          properties.push(generatePropertyDefinition(subID, subSyntax, subValue));
        } else {
          properties.push(generatePropertyDefinition(subID, '*'));
        }
      }
      if (!seen.has(localID)) {
        seen.add(localID);
        properties.push(generatePropertyDefinition(localID, '*'));
      }
    }
  }

  return properties;
}

export default function buildCSS({
  logger,
  getTransforms,
  include: userInclude,
  exclude: userExclude,
  utility,
  permutations,
  modeSelectors,
  baseSelector,
  baseScheme,
  propertyDefinitions = false,
  omitTypographyShorthand,
  subValueVariableName,
}: BuildFormatOptions): string {
  const formatSubValueId = createSubValueIdFormatter({ subValueVariableName, logger });

  const include = userInclude ? cachedMatcher.tokenIDMatch(userInclude) : () => true;
  const exclude = userExclude ? cachedMatcher.tokenIDMatch(userExclude) : () => false;
  function matchesOutput(id: string) {
    return include(id) && !exclude(id);
  }
  let propertyDefsNodes: CSSRule[] = [];
  if (propertyDefinitions) {
    const defaultPermutation =
      permutations?.find((p) => Object.keys(p.input ?? {}).length === 0) ?? permutations?.[0];
    const tokens = defaultPermutation
      ? getTransforms({ format: FORMAT_ID, input: defaultPermutation.input ?? {} })
      : getTransforms({ format: FORMAT_ID });
    propertyDefsNodes = generatePropertyDefinitions(tokens, {
      include,
      exclude,
      formatSubValueId,
    });
  }
  if (permutations?.length) {
    let output = '';

    for (const p of permutations) {
      if (typeof p.prepare !== 'function') {
        logger.error({
          group: 'plugin',
          label: PLUGIN_NAME,
          message: 'prepare(css) must be a function!',
        });
      }

      const tokens = getTransforms({ format: FORMAT_ID, input: p.input });
      if (tokens.length === 0) {
        continue;
      }

      const root: (CSSRule | CSSDeclaration)[] = [];
      const hdrColors = {
        p3: [] as CSSDeclaration[],
        rec2020: [] as CSSDeclaration[],
      };

      const pInclude = p.include ? cachedMatcher.tokenIDMatch(p.include) : () => true;
      const pExclude = p.exclude ? cachedMatcher.tokenIDMatch(p.exclude) : () => false;

      // oxlint-disable-next-line func-style
      const includeToken = (tokenId: string): boolean =>
        matchesOutput(tokenId) && pInclude(tokenId) && !pExclude(tokenId);

      for (const token of tokens) {
        if (!includeToken(token.id)) {
          continue;
        }
        const localID = token.localID ?? makeCSSVar(token.token.id);
        const aliasTokens = token.token.aliasedBy?.length
          ? getTransforms({ format: FORMAT_ID, id: token.token.aliasedBy, input: p.input }).filter(
              (alias) => includeToken(alias.id),
            )
          : [];

        // single-value token
        if (token.type === 'SINGLE_VALUE') {
          addDeclUnique(root, decl(localID, token.value, getDescription(token)));
        }

        // multi-value token (wide gamut color)
        else if (token.value.srgb && token.value.p3 && token.value.rec2020) {
          addDeclUnique(root, decl(localID, token.value.srgb!, getDescription(token)));

          if (token.value.p3 !== token.value.srgb) {
            addDeclUnique(hdrColors.p3, decl(localID, token.value.p3!, getDescription(token)));
            addDeclUnique(
              hdrColors.rec2020,
              decl(localID, token.value.rec2020!, getDescription(token)),
            );

            // handle aliases within color gamut media queries
            for (const alias of aliasTokens) {
              if (alias.localID && typeof alias.value === 'string') {
                addDeclUnique(
                  hdrColors.p3,
                  decl(alias.localID, alias.value, getDescription(alias)),
                );
                addDeclUnique(
                  hdrColors.rec2020,
                  decl(alias.localID, alias.value, getDescription(alias)),
                );
              }
            }
          }
        }

        // multi-value token
        else {
          for (const [name, subValue] of Object.entries(token.value)) {
            const subValueID = name === '.' ? localID : formatSubValueId(localID, name, token);
            if (isSelfReference(subValueID, subValue)) {
              continue;
            }
            addDeclUnique(root, decl(subValueID, subValue, getDescription(token)));
          }
          // Note: always generate shorthand AFTER other declarations
          const shorthand = generateShorthand({
            token: { ...token.token, $value: token.value as any },
            localID,
            omitTypographyShorthand,
            subValueVariableName: (variableName, subValueName) =>
              formatSubValueId(variableName, subValueName, token),
          });
          if (shorthand) {
            addDeclUnique(root, decl(localID, shorthand, getDescription(token)));
          }
        }

        // redeclare aliases so they have the correct scope
        for (const alias of aliasTokens) {
          if (alias.localID && typeof alias.value === 'string') {
            addDeclUnique(
              root,
              decl(alias.localID, alias.value, getDescription(alias) ?? getDescription(token)),
            );
          }
        }
      }

      const indentRules = getIndentFromPrepare(p.prepare);
      if (output) {
        output += '\n';
      }
      output += `${p.prepare(printRules(root, indentRules))}\n`;

      // declare P3 and Rec2020 gamuts, if needed
      for (const gamut of ['p3', 'rec2020'] as const) {
        if (hdrColors[gamut].length > 0) {
          output += `\n@media (color-gamut: ${gamut}) {\n`;
          output += indentRules.indentChar;
          output += p
            .prepare(printRules(hdrColors[gamut], indentRules))
            .replaceAll(/\n(?!\n)/g, `\n${indentRules.indentChar}`); // indent every line an extra level
          output += '\n}\n';
        }
      }
    }

    // add utility CSS
    if (utility && Object.keys(utility).length > 0) {
      if (output) {
        output += '\n';
      }
      output += printRules(
        generateUtilityCSS(
          utility,
          getTransforms({ format: FORMAT_ID, input: permutations[0]?.input ?? {} }),
          {
            logger,
            subValueVariableName,
          },
        ),
      );
    }

    if (propertyDefsNodes.length > 0 && output) {
      output = `${printRules(propertyDefsNodes)}\n\n${output}`;
    }

    return output;
  }

  // legacy plugin (will be deprecated in 3.0)
  let output = '';
  const rootTokens = getTransforms({ format: FORMAT_ID, mode: '.' });
  if (rootTokens.length > 0) {
    const rules: CSSRule[] = [
      rule([baseSelector], []),
      rule([P3_MQ], [rule([baseSelector])]),
      rule([REC2020_MQ], [rule([baseSelector])]),
    ];

    const rootRule = rules[0]!;
    const p3Rule = rules[1]!.children[0] as CSSRule;
    const rec2020Rule = rules[2]!.children[0] as CSSRule;

    // add base color-scheme declaration first if configured
    // (must be before other properties to ensure it appears first in output)
    if (baseScheme) {
      rootRule.children.unshift(decl('color-scheme', baseScheme));
    }

    for (const token of rootTokens) {
      // handle exclude (if any)
      if (!matchesOutput(token.token.id)) {
        continue;
      }

      const localID = token.localID ?? makeCSSVar(token.token.id);
      const aliasTokens = token.token.aliasedBy?.length
        ? getTransforms({ format: FORMAT_ID, id: token.token.aliasedBy }).filter((alias) =>
            matchesOutput(alias.id),
          )
        : [];

      // single-value token
      if (token.type === 'SINGLE_VALUE') {
        addDeclUnique(rootRule.children, decl(localID, token.value, getDescription(token)));
      }

      // multi-value token (wide gamut color)
      else if (token.value.srgb && token.value.p3 && token.value.rec2020) {
        addDeclUnique(rootRule.children, decl(localID, token.value.srgb!, getDescription(token)));

        if (token.value.p3 !== token.value.srgb) {
          addDeclUnique(p3Rule.children, decl(localID, token.value.p3!, getDescription(token)));
          addDeclUnique(
            rec2020Rule.children,
            decl(localID, token.value.rec2020!, getDescription(token)),
          );
          // handle aliases within color gamut media queries
          for (const alias of aliasTokens) {
            if (alias.localID && typeof alias.value === 'string') {
              addDeclUnique(
                p3Rule.children,
                decl(alias.localID, alias.value, getDescription(alias)),
              );
              addDeclUnique(
                rec2020Rule.children,
                decl(alias.localID, alias.value, getDescription(alias)),
              );
            }
          }
        }
      }

      // multi-value token
      else if (token.type === 'MULTI_VALUE') {
        for (const [name, value] of Object.entries(token.value)) {
          const property = name === '.' ? localID : formatSubValueId(localID, name, token);
          if (isSelfReference(property, value)) {
            continue;
          }
          addDeclUnique(rootRule.children, decl(property, value, getDescription(token)));
        }
        // Note: always place shorthand after other values
        const shorthand = generateShorthand({
          token: { ...token.token, $value: token.value as any },
          localID,
          omitTypographyShorthand,
          subValueVariableName: (variableName, subValueName) =>
            formatSubValueId(variableName, subValueName, token),
        });
        if (shorthand) {
          addDeclUnique(rootRule.children, decl(localID, shorthand, getDescription(token)));
        }
      }
    }

    output += printRules(rules);
  }

  // legacy modeSelectors
  // Delete this behavior in 3.0.
  // This code is intentionally left-alone as a separate code path so it behaves as it did with 0.x.
  for (const selector of modeSelectors ?? []) {
    const selectorTokens = getTransforms({
      format: FORMAT_ID,
      id: selector.tokens,
      mode: selector.mode,
    });
    if (selectorTokens.length === 0) {
      continue;
    }

    const modeRule: CSSRule = rule(selector.selectors);

    // add color-scheme declaration first if configured for this mode
    // (must be before other properties to ensure it appears first in output)
    if (selector.scheme) {
      modeRule.children.unshift(decl('color-scheme', selector.scheme));
    }
    const hdrColors = {
      p3: [] as CSSDeclaration[],
      rec2020: [] as CSSDeclaration[],
    };
    for (const token of selectorTokens) {
      if (!matchesOutput(token.id)) {
        continue;
      }
      const localID = token.localID ?? makeCSSVar(token.token.id);
      const aliasedBy = token.token.mode[selector.mode]?.aliasedBy?.length
        ? token.token.mode[selector.mode]!.aliasedBy
        : token.token.aliasedBy;
      let aliasTokens = aliasedBy?.length
        ? getTransforms({ format: FORMAT_ID, id: aliasedBy, mode: selector.mode }).filter((alias) =>
            matchesOutput(alias.id),
          )
        : [];
      // Note: this will grab aliases from alternate and default modes. If we have duplicates, discard the default modes
      const uniqueAliasIDs = new Set(aliasTokens.map((t) => t.id));
      if (uniqueAliasIDs.size !== aliasTokens.length && selector.mode !== '.') {
        aliasTokens = aliasTokens.filter(
          (t, i) => !aliasTokens.some((t2, i2) => t.id === t2.id && i !== i2 && t.mode === '.'),
        );
      }

      // single-value token
      if (token.type === 'SINGLE_VALUE') {
        addDeclUnique(modeRule.children, decl(localID, token.value, getDescription(token)));
      }

      // multi-value token (wide gamut color)
      else if (token.value.srgb && token.value.p3 && token.value.rec2020) {
        addDeclUnique(modeRule.children, decl(localID, token.value.srgb!, getDescription(token)));
        if (token.value.p3 !== token.value.srgb) {
          addDeclUnique(hdrColors.p3, decl(localID, token.value.p3!, getDescription(token)));
          addDeclUnique(
            hdrColors.rec2020,
            decl(localID, token.value.rec2020!, getDescription(token)),
          );

          // handle aliases within color gamut media queries
          for (const alias of aliasTokens) {
            if (alias.localID && typeof alias.value === 'string') {
              for (const gamut of ['p3', 'rec2020'] as const) {
                addDeclUnique(
                  hdrColors[gamut],
                  decl(alias.localID, alias.value, getDescription(alias)),
                );
              }
            }
          }
        }
      }

      // multi-value token
      else {
        for (const [name, subValue] of Object.entries(token.value)) {
          const subValueID = name === '.' ? localID : formatSubValueId(localID, name, token);
          if (isSelfReference(subValueID, subValue)) {
            continue;
          }
          addDeclUnique(modeRule.children, decl(subValueID, subValue, getDescription(token)));
        }
        // Note: always generate shorthand after other declarations
        const shorthand = generateShorthand({
          token: { ...token.token, $value: token.value as any },
          localID,
          omitTypographyShorthand,
          subValueVariableName: (variableName, subValueName) =>
            formatSubValueId(variableName, subValueName, token),
        });
        if (shorthand) {
          addDeclUnique(modeRule.children, decl(localID, shorthand, getDescription(token)));
        }
      }

      // redeclare aliases so they have the correct scope
      for (const alias of aliasTokens) {
        if (alias.localID && typeof alias.value === 'string') {
          addDeclUnique(
            modeRule.children,
            decl(alias.localID, alias.value, getDescription(alias) ?? getDescription(token)),
          );
        }
      }
    }

    if (output) {
      output += '\n\n';
    }
    output += printRules([
      modeRule,
      rule([P3_MQ], [rule(selector.selectors, hdrColors.p3)]),
      rule([REC2020_MQ], [rule(selector.selectors, hdrColors.rec2020)]),
    ]);
  }

  // add utility CSS
  if (utility && Object.keys(utility).length > 0) {
    if (output) {
      output += '\n\n';
    }
    output += printRules(
      generateUtilityCSS(utility, getTransforms({ format: FORMAT_ID, mode: '.' }), {
        logger,
        subValueVariableName,
      }),
    );
  }

  if (propertyDefsNodes.length > 0 && output) {
    output = `${printRules(propertyDefsNodes)}\n\n${output}`;
  }

  return output;
}
