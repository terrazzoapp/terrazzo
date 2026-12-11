import type { TokenTransformed } from '@terrazzo/token-tools';

export const FORMAT_ID = 'tailwind';
export const PLUGIN_NAME = '@terrazzo/plugin-tailwind';

export type ResolverInput = Record<string, string>;

export interface VariableNameContext {
  token: TokenTransformed;
  path: string[];
  relName: string;
}

export interface TailwindPluginOptions {
  /**
   * Path to a template file.
   *
   * @example "tailwind.template.css";
   *
   * @example
   * ```css
   * @import "tailwindcss";
   * /* Default theme *\/
   * @theme {
   * @tz (theme: "light");
   * }
   * /* Uncomment to change conditions for dark mode *\/
   * /* @custom-variant dark ([data-theme="dark"]); *\/
   *
   * /* Dark mode (@see https://tailwindcss.com/docs/dark-mode) *\/
   * @media (prefers-color-scheme: dark) {
   *   :root {
   *     @tz (theme: "dark");
   *   }
   * }
   *
   * /* Custom variant: light-high-contrast (shortened to "light-hc" in Tailwind) *\/
   * @custom-variant light-hc ([data-theme="light-hc"]);
   *
   * [data-theme="light-hc"] {
   *   @tz (theme: "light-high-contrast");
   * }
   *
   * /* Custom variant: dark-high-contrast (shortened to "dark-hc" in Tailwind) *\/
   * @custom-variant dark-hc ([data-theme="dark-hc"]);
   *
   * [data-theme="dark-hc"] {
   *   @tz (theme: "dark-high-contrast");
   * }
   *
   * /* Custom variant for reduced motion *\/
   * @custom-variant reduced-motion (@media (prefers-reduced-motion: reduce));
   *
   * @media (prefers-reduced-motion: reduce) {
   *   :root {
   *     @tz (motion: "reduced");
   *   }
   * }
   *
   * /* Custom CSS is allowed *\/
   * .my-custom-util {
   *   color: red;
   * }
   * ```
   */
  template: string;
  /**
   * Filename to output.
   * @default "tailwind-theme.css"
   */
  filename?: string;
  /** @see https://tailwindcss.com/docs/theme */
  theme: Record<string, unknown>;
  /** Default permutation */
  defaultTheme?: ResolverInput;
  /**
   * Associate Tailwind custom variants with Resolver permutations
   * @see https://tailwindcss.com/docs/dark-mode#toggling-dark-mode-manually
   */
  customVariants?: Record<
    string,
    {
      /** The CSS selector to apply to this variant */
      selector: string;
      /** The resolver input to load for this custom variant */
      input: ResolverInput;
    }
  >;
  /** Control the final CSS variable name */
  variableName?: (defaultName: string, context: VariableNameContext) => string;
}

/** Flatten an arbitrarily-nested object */
export function flattenThemeObj(
  themeObj: Record<string, unknown>,
): { path: string[]; value: string | string[] }[] {
  const result: { path: string[]; value: string | string[] }[] = [];

  function traverse(obj: Record<string, unknown>, path: string[]) {
    for (const [key, value] of Object.entries(obj)) {
      const newPath = [...path, key];
      if (typeof value === 'string' || Array.isArray(value)) {
        if (
          Array.isArray(value) &&
          (value.length === 0 || value.some((v) => typeof v !== 'string'))
        ) {
          throw new Error(
            `Invalid value at path "${newPath.join('.')}": expected a string or an array of strings, but got ${JSON.stringify(value)}`,
          );
        }
        result.push({ path: newPath, value });
      } else if (typeof value === 'object' && value !== null) {
        traverse(value as Record<string, unknown>, newPath);
      }
    }
  }

  traverse(themeObj, []);
  return result;
}

/** Metadata namespace this plugin stores descriptions under */
export const META_KEY = 'plugin-tailwind';

/**
 * Get a token’s description. Both this plugin and @terrazzo/plugin-css store the
 * description of the _resolved_ token in metadata, which is more accurate than
 * the base token for aliases and resolver permutations. Fall back to the base
 * token otherwise.
 */
export function getTokenDescription(token: TokenTransformed): string | undefined {
  const meta = token.meta as Record<string, { description?: string } | undefined> | undefined;
  return (
    meta?.[META_KEY]?.description ?? meta?.['plugin-css']?.description ?? token.token.$description
  );
}

/**
 * Format a token description as a CSS comment. Any `*\/` in the description is
 * escaped so a description can’t terminate the comment early and break the
 * generated CSS.
 */
export function formatDescriptionComment(description: string, indent = ''): string {
  const lines = description
    .replaceAll('*/', String.raw`*\/`)
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.length === 0) {
    return '';
  }
  if (lines.length === 1) {
    return `/* ${lines[0]} */`;
  }
  return `/*\n${lines.map((line) => `${indent} * ${line}`).join('\n')}\n${indent} */`;
}

/**
 * For composite (multi-value) tokens, the sub-value that maps to the base
 * theme variable, per Tailwind conventions. e.g. a typography token mapped to
 * `text.tiny` generates `--text-tiny` from its font-size, while every other
 * sub-value uses Tailwind’s double-dash convention (`--text-tiny--line-height`).
 * @see https://tailwindcss.com/docs/font-size#customizing-your-theme
 */
export const BASE_SUB_VALUES: Record<string, string> = {
  typography: 'font-size',
};

/**
 * Format a composite (multi-value) token as Tailwind theme declarations,
 * using Tailwind’s double-dash convention for sub-values:
 *
 * ```css
 * --text-tiny: 0.625rem;
 * --text-tiny--line-height: 1.5rem;
 * --text-tiny--letter-spacing: 0.125rem;
 * --text-tiny--font-weight: 500;
 * ```
 */
export function formatCompositeDeclarations(
  localID: string,
  value: Record<string, string>,
  $type: string,
): string[] {
  const baseSubValue = BASE_SUB_VALUES[$type];
  const declarations: string[] = [];
  if (baseSubValue && value[baseSubValue]) {
    declarations.push(`${localID}: ${value[baseSubValue]};`);
  }
  for (const [name, subValue] of Object.entries(value)) {
    if (name === baseSubValue) {
      continue;
    }
    declarations.push(`${localID}--${name}: ${subValue};`);
  }
  return declarations;
}

export const FILE_HEADER = `/* -------------------------------------------
 *  Autogenerated by ⛋ Terrazzo. DO NOT EDIT!
 * ------------------------------------------- */`;

export function buildFileHeader(templatePath?: string): string {
  if (templatePath) {
    return `/* -------------------------------------------
 *  Autogenerated by ⛋ Terrazzo. DO NOT EDIT!
 *  template: ${templatePath}
 * ------------------------------------------- */`;
  }
  return FILE_HEADER;
}

export interface TzAtRule {
  start: number;
  end: number;
  input: Record<string, string>;
}

/**
 * Parse @tz at-rules in CSS.
 */
export function parseTzAtRules(css: string): TzAtRule[] {
  let i = 0;
  const atRules: TzAtRule[] = [];
  while (i < css.length) {
    const next = parseTzAtRule(css.slice(i));
    if (!next) {
      break;
    }
    next.start += i;
    next.end += i;
    atRules.push(next);
    i = next.end;
  }
  return atRules;
}

/**
 * Parse an individual @tz at-rule in CSS.
 *
 * This algorithm requires 2 passes:
 * 1. Determine the beginning and end of the expression, accounting for arbitrary whitespace, comments, and even CSS-omittable semicolons
 * 2. Take the inner body of the at-rule and parse the parameters.
 */
export function parseTzAtRule(css: string): TzAtRule | undefined {
  // Cheap optimization: don’t bother doing work if something _looks_ like it contains @tz.
  // But note that this will match comments and at-rules like "@tzap" so we have to parse
  // to verify it’s valid.
  if (!css.includes('@tz')) {
    return;
  }
  let start = -1;
  let end = -1;
  const input: Record<string, string> = {};

  // first pass: determine the end of the expression, taking comments into account as well as omitting semicolons
  for (let i = 0; i < css.length; i++) {
    const char = css[i];
    // skip over comments, while still keeping count
    if (char === '/' && css[i + 1] === '*') {
      const commentEnd = css.slice(i + 1).indexOf('*/');
      i += commentEnd + '*/'.length;
      continue;
    }

    // We’ve found a match (not in a comment!) begin the search
    if (
      char === '@' &&
      css[i + 1] === 't' &&
      css[i + 2] === 'z' &&
      !/[A-Za-z0-9]/.test(css[i + 3] || '')
    ) {
      start = i;
    }

    // Only calculate once we’ve found @tz outside a comment
    if (start !== -1) {
      // handle semi-colon or end-of-file
      if (char === ';' || i === css.length - 1) {
        end = i + 1;
        break;
      }
      // handle end of block
      if (char === '}') {
        end = i;
        break;
      }
    }
  }

  // We never found a valid @tz match; return
  if (start === -1) {
    return;
  }

  const syntaxErr = new Error(
    `Invalid syntax: ${css.slice(start, end)}. Expected @tz(modifier1: "value", modifier2: "value", …).`,
  );

  // second pass: now that we know where the expression ends, parse the inner body (if any), and extract the inputs
  const bodyRaw = css
    .slice(start + '@tz'.length, end)
    .replaceAll(/\/\*.*\*\//g, '')
    .trim();
  // because we ignored parens in parsing, make sure we don’t have mismatched pairs
  if (
    (bodyRaw.includes('(') && !bodyRaw.includes(')')) ||
    (!bodyRaw.includes('(') && bodyRaw.includes(')'))
  ) {
    throw syntaxErr;
  }
  const body = bodyRaw
    .replace(/^\(\s*/, '') // discard opening paren, and any whitespace
    .replace(/\s*[)}]?;?$/, ''); // discard closing paren, or terminating semicolon or bracket, along with whitespace
  if (body) {
    const params = body.split(',');
    for (const param of params) {
      const [name, value] = param.split(':');
      if (!name || !value) {
        throw syntaxErr;
      }
      try {
        input[name.trim()] = JSON.parse(value.trim());
      } catch {
        throw syntaxErr;
      }
    }
  }

  return {
    start,
    end,
    input,
  };
}
