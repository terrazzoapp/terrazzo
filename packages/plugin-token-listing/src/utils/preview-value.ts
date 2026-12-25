import type { Logger, TokenNormalized } from '@terrazzo/parser';
import { transformCSSValue } from '@terrazzo/token-tools/css';
import { warn } from './logger.js';

function isCompositeTypography(computed: ReturnType<typeof transformCSSValue>): computed is {
  'font-family'?: string;
  'font-size'?: string;
  'font-style'?: string;
  'font-weight'?: string;
  'line-height'?: string;
} {
  return (
    typeof computed === 'object' &&
    ('font-weight' in computed ||
      'font-size' in computed ||
      'font-family' in computed ||
      'line-height' in computed ||
      'font-style' in computed)
  );
}

export function computePreviewValue({
  tokensSet,
  token,
  mode,
  logger,
}: {
  tokensSet: Record<string, TokenNormalized>;
  token: TokenNormalized;
  mode?: string;
  logger: Logger;
}): string {
  const label = `@terrazzo/plugin-token-listing > build > ${token.id}`;

  // oxlint-disable-next-line func-style
  const recursiveNoAliasTransform = (rToken: TokenNormalized): string => {
    /* When a token aliases to another token, the aliased token often does not have values in
     * the same mode, so we revert to the default mode in that case, which will often, but not
     * always, yield the correct value. This algorithm prints wrong values when an aliased token
     * is affected by a different set of modes. The build doesn't pass a mode for this reason, but
     * tokens that already have the values of a combination of modes. */
    const modeToTransformWith = mode && rToken.mode && mode in rToken.mode ? mode : '.';
    const computed = transformCSSValue(
      {
        ...rToken,
        ...(modeToTransformWith === '.' ? undefined : (rToken.mode[modeToTransformWith] as any)),
      },
      {
        tokensSet,
        transformAlias: recursiveNoAliasTransform,
        color: { legacyHex: true },
        // Compatible with both legacy `permutation` shape and current `mode` shape of TransformCSSValueOptions.
        mode: modeToTransformWith,
        permutation: { tzMode: modeToTransformWith },
      } as any,
    );

    if (typeof computed === 'object') {
      if (token.$type === 'typography' && isCompositeTypography(computed)) {
        if (!computed['font-family'] || !computed['font-size']) {
          warn(
            logger,
            `Composite typography token '${token.id}' is missing a font-family or font-size, so a preview value cannot be computed`,
            { label },
          );
          return '';
        }

        return [
          computed['font-weight'] || '',
          computed['font-style'] || '',
          `${computed['font-size']}${computed['line-height'] ? `/${computed['line-height']}` : ''}`,
          computed['font-family'],
        ]
          .filter(Boolean)
          .join(' ');
      }

      // WideGamutColorValue
      if (
        typeof computed === 'object' &&
        '.' in computed &&
        'srgb' in computed &&
        'p3' in computed &&
        'rec2020' in computed
      ) {
        return computed.srgb;
      }

      warn(
        logger,
        `Preview value computation is not supported yet for: ${JSON.stringify(computed)}`,
        { label },
      );
      return '';
    }

    return computed ?? '';
  };

  return recursiveNoAliasTransform(token);
}
