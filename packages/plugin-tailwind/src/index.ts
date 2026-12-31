import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import { relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Plugin } from '@terrazzo/parser';
import { FORMAT_ID as FORMAT_CSS } from '@terrazzo/plugin-css';
import { makeCSSVar } from '@terrazzo/token-tools/css';
import {
  buildFileHeader,
  flattenThemeObj,
  FORMAT_ID as FORMAT_TAILWIND,
  formatCompositeDeclarations,
  formatDescriptionComment,
  getTokenDescription,
  META_KEY,
  parseTzAtRules,
  PLUGIN_NAME,
  type TailwindPluginOptions,
  type TzAtRule,
} from './lib.js';

export * from './lib.js';

/* oxlint-disable require-await */

export default function pluginTailwind(options: TailwindPluginOptions): Plugin {
  const filename = options?.filename ?? 'tailwind-theme.css';
  let cwd: URL;
  let template: string;
  const tzAtRules: TzAtRule[] = [];
  const msg = { group: 'plugin' as const, label: PLUGIN_NAME };

  return {
    name: PLUGIN_NAME,
    enforce: 'post', // ensure this comes after @terrazzo/plugin-css
    config(config, { logger, cwd: contextCwd }) {
      if (!config.plugins.some((p) => p.name === '@terrazzo/plugin-css')) {
        logger.error({
          ...msg,
          message:
            '@terrazzo/plugin-css missing! Please install and add to the plugins array to use the Tailwind plugin.',
        });
      }

      if (!options?.theme) {
        logger.error({ ...msg, message: 'Missing Tailwind `theme` option.' });
      }

      if (options && 'modeVariants' in options) {
        logger.error({
          ...msg,
          message: 'Migrate "modeVariants" to "variants" in config (see docs)',
        });
      }

      // Resolve template relative to project root (cwd), matching how parser resolves
      // tokens/outDir. Fall back to outDir for compatibility with older parser versions.
      cwd = new URL('./', contextCwd ?? config.outDir);
      if (!fsSync.existsSync(new URL(options.template, cwd))) {
        logger.error({
          ...msg,
          message: `Could not locate template "${options.template}". Does the file exist?`,
        });
      }
    },
    async transform({ getTransforms, setTransform, context: { logger } }) {
      // First, validate template, and parse the locations of all @tz at-rules.
      template = await fs.readFile(new URL(options.template, cwd), 'utf8');
      if (!template.includes('@tz')) {
        logger.error({
          ...msg,
          message: `${options.template}: missing @tz helper! Terrazzo won’t generate any output for Tailwind. See https://terrazzo.app/docs/integrations/tailwind.`,
        });
      }
      tzAtRules.push(...parseTzAtRules(template));

      // Next, iterate over the occurrences of @tz and generate the appropriate token values.
      const flatTheme = flattenThemeObj(options.theme);
      for (const { input } of tzAtRules) {
        const query = getTokenQuery(input);
        // Note: it’s important to remember that under-the-hood, getting/setting modes is NOT the same as having an { tzMode: value } input.
        // The former allows glob searching across all modes, the latter does not. Especially in the Tailwind plugin, confusing the two
        // will result in many dropped tokens.
        for (const { path, value } of flatTheme) {
          const variantTokens = getTransforms({ ...query, format: FORMAT_CSS, id: value });
          // Warn the user if they are trying to generate an empty Tailwind variant
          if (variantTokens.length === 0) {
            logger.warn({ ...msg, message: `${value} matched 0 tokens` });
          }

          for (const token of variantTokens) {
            let relName = token.id.split('.').at(-1) ?? token.id;
            const valueAsArray = Array.isArray(value) ? value : [value];
            for (const subgroup of valueAsArray) {
              const match = subgroup.replace(/\*.*/, '');
              relName = token.id.replace(match, '');
            }
            const defaultName = makeCSSVar(`${path.join('-')}-${relName.replaceAll('.', '-')}`);
            const localID = options?.variableName
              ? options.variableName(defaultName, { token, path, relName })
              : defaultName;
            const description = getTokenDescription(token);
            setTransform(token.id, {
              ...query,
              format: FORMAT_TAILWIND,
              localID,
              // Wide-gamut values (marked by a "." key) flatten to their default; composite
              // tokens (e.g. typography) keep their sub-values for build() to expand.
              value:
                typeof token.value === 'object' && typeof token.value['.'] === 'string'
                  ? token.value['.']
                  : token.value,
              // Carry the description over so build() can emit it as a comment
              ...(description ? { meta: { [META_KEY]: { description } } } : {}),
            });
          }
        }
      }
    },
    async build({ getTransforms, outputFile }) {
      // Classic replacement hack: If we replace back-to-front, rather than
      // front-to-back, all our start/end locations will still be valid and we
      // won’t have to reparse the template every time.
      const reversedAtRules = tzAtRules.toReversed();
      let generatedTemplate = template;
      for (const { start, end, input } of reversedAtRules) {
        const tokens = getTransforms({ ...getTokenQuery(input), format: FORMAT_TAILWIND });
        const indent = getIndentAtPos(template, start);
        const declarations = tokens.map((t) => {
          const localID = t.localID ?? t.token.id;
          const description = getTokenDescription(t);
          const comment = description ? formatDescriptionComment(description, indent) : '';
          const decls =
            typeof t.value === 'string'
              ? [`${localID}: ${t.value};`]
              : formatCompositeDeclarations(localID, t.value, t.token.$type);
          return [comment, ...decls].filter(Boolean).join(`\n${indent}`);
        });
        generatedTemplate = `${generatedTemplate.slice(0, start)}${declarations.join(`\n${indent}`)}${generatedTemplate.slice(end)}`;
      }
      // Note: don’t append the header till the end, otherwise start/end will all be wrong
      const templateRel = relative(
        fileURLToPath(cwd),
        fileURLToPath(new URL(options.template, cwd)),
      )
        .split(sep)
        .join('/');
      outputFile(filename, `${buildFileHeader(templateRel)}\n\n${generatedTemplate}`);
    },
  };
}

/** Convert modes to inputs */
function isLegacyModes(input: Record<string, string>): boolean {
  return Object.keys(input).length === 0 && 'tzMode' in input;
}

/** Build query for both resolvers and legacy modes */
function getTokenQuery(input: Record<string, string>) {
  return isLegacyModes(input) ? { mode: input.tzMode ?? '.' } : { input };
}

/** Get the current indent based on the previous line break from char */
function getIndentAtPos(text: string, pos: number) {
  return text.slice(0, pos).match(/\n(( |\t)+)$/)?.[1] || '';
}
