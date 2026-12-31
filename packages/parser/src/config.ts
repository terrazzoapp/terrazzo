import { merge } from 'merge-anything';
import coreLintPlugin, { RECOMMENDED_CONFIG } from './lint/plugin-core/index.js';
import Logger from './logger.js';
import type { Config, ConfigInit, ConfigOptions, LintRuleSeverity } from './types.js';

const TRAILING_SLASH_RE = /\/*$/;
const WINDOWS_DRIVE_RE = /^[a-z]:[\\/]/i;

/** Resolve a path to a URL. A Windows drive letter would otherwise be read as the URL scheme. */
function resolvePath(path: string, cwd: URL): URL {
  if (WINDOWS_DRIVE_RE.test(path)) {
    const pathname = path.split(/[\\/]/).map(encodeURIComponent);
    pathname[0] = path.slice(0, 2);
    return new URL(`file:///${pathname.join('/')}`);
  }
  return new URL(path, cwd);
}

/**
 * Validate and normalize a config
 */
export default function defineConfig(
  rawConfig: Config,
  { logger = new Logger(), cwd }: ConfigOptions = {} as ConfigOptions,
): ConfigInit {
  const configStart = performance.now();

  if (!cwd) {
    logger.error({
      group: 'config',
      label: 'core',
      message: 'defineConfig() missing `cwd` for JS API',
    });
  }

  const config = merge({}, rawConfig) as unknown as ConfigInit;

  // 1. normalize and init
  normalizeTokens({ rawConfig, config, logger, cwd });
  normalizeOutDir({ config, cwd, logger });
  normalizePlugins({ config, logger });
  normalizeLint({ config, logger });
  normalizeIgnore({ config, logger });
  normalizePermutationLimit({ config, logger });

  // 2. Start build by calling config()
  for (const plugin of config.plugins) {
    plugin.config?.({ ...config }, { logger });
  }

  // 3. finish
  logger.debug({
    group: 'parser',
    label: 'config',
    message: 'Finish config validation',
    timing: performance.now() - configStart,
  });
  return config;
}

/** Normalize config.tokens */
function normalizeTokens({
  rawConfig,
  config,
  logger,
  cwd,
}: {
  rawConfig: Config;
  config: ConfigInit;
  logger: Logger;
  cwd: URL;
}) {
  if (rawConfig.tokens === undefined) {
    config.tokens = [
      // @ts-expect-error we’ll normalize in next step
      './tokens.json',
    ];
  } else if (typeof rawConfig.tokens === 'string') {
    config.tokens = [
      // @ts-expect-error we’ll normalize in next step
      rawConfig.tokens,
    ];
  } else if (Array.isArray(rawConfig.tokens)) {
    config.tokens = [];
    for (const file of rawConfig.tokens) {
      if (typeof file === 'string' || (file as URL) instanceof URL) {
        config.tokens.push(
          // @ts-expect-error we’ll normalize in next step
          file,
        );
      } else {
        logger.error({
          group: 'config',
          message: `tokens: Expected array of strings, encountered ${JSON.stringify(file)}`,
        });
      }
    }
  } else {
    logger.error({
      group: 'config',
      message: `tokens: Expected string or array of strings, received ${typeof rawConfig.tokens}`,
    });
  }
  for (let i = 0; i < config.tokens!.length; i++) {
    const filepath = config.tokens[i]!;
    if (filepath instanceof URL) {
      continue; // skip if already resolved
    }
    try {
      config.tokens[i] = resolvePath(filepath, cwd);
    } catch {
      logger.error({ group: 'config', label: 'tokens', message: `Invalid URL ${filepath}` });
    }
  }

  config.alphabetize = rawConfig.alphabetize ?? true;
}

/** Normalize config.outDir */
function normalizeOutDir({
  config,
  cwd,
  logger,
}: {
  config: ConfigInit;
  logger: Logger;
  cwd: URL;
}) {
  if (config.outDir instanceof URL) {
    // noop
  } else if (config.outDir === undefined) {
    config.outDir = new URL('./tokens/', cwd);
  } else if (typeof config.outDir === 'string') {
    config.outDir = resolvePath(config.outDir, cwd);
    // always add trailing slash so URL treats it as a directory.
    // do AFTER it has been normalized to POSIX paths with `href` (don’t use Node internals here! This may run in the browser)
    config.outDir = new URL(config.outDir.href.replace(TRAILING_SLASH_RE, '/'));
  } else {
    logger.error({
      group: 'config',
      message: `outDir: Expected string, received ${JSON.stringify(config.outDir)}`,
    });
  }
}

/** Normalize config.plugins */
function normalizePlugins({ config, logger }: { config: ConfigInit; logger: Logger }) {
  if (config.plugins === undefined) {
    config.plugins = [];
  }
  if (!Array.isArray(config.plugins)) {
    logger.error({
      group: 'config',
      message: `plugins: Expected array of plugins, received ${JSON.stringify(config.plugins)}`,
    });
  }
  config.plugins.push(coreLintPlugin());
  for (let n = 0; n < config.plugins.length; n++) {
    const plugin = config.plugins[n];
    if (typeof plugin !== 'object') {
      logger.error({
        group: 'config',
        message: `plugin#${n}: Expected output plugin, received ${JSON.stringify(plugin)}`,
      });
    } else if (!plugin.name) {
      logger.error({ group: 'config', label: `plugin[${n}]`, message: `Missing "name"` });
    }
  }
  // order plugins with "enforce"
  config.plugins.sort((a, b) => {
    if (a.enforce === 'pre' && b.enforce !== 'pre') {
      return -1;
    } else if (a.enforce === 'post' && b.enforce !== 'post') {
      return 1;
    }
    return 0;
  });
}

function normalizeLint({ config, logger }: { config: ConfigInit; logger: Logger }) {
  if (config.lint === undefined) {
    config.lint = {
      build: { enabled: true },
      rules: { ...RECOMMENDED_CONFIG },
    };
  } else {
    if (config.lint === null || typeof config.lint !== 'object' || Array.isArray(config.lint)) {
      logger.error({ group: 'config', label: 'lint', message: 'Must be an object' });
    }
    if (!config.lint.build) {
      config.lint.build = { enabled: true };
    }
    if (config.lint.build.enabled === undefined) {
      config.lint.build.enabled = true;
    } else if (typeof config.lint.build.enabled !== 'boolean') {
      logger.error({
        group: 'config',
        message: `lint.build.enabled: Expected boolean, received ${JSON.stringify(config.lint.build)}`,
      });
    }

    if (config.lint.rules === undefined) {
      config.lint.rules = { ...RECOMMENDED_CONFIG };
    } else {
      if (
        config.lint.rules === null ||
        typeof config.lint.rules !== 'object' ||
        Array.isArray(config.lint.rules)
      ) {
        logger.error({
          group: 'config',
          message: `lint.rules: Expected object, received ${JSON.stringify(config.lint.rules)}`,
        });
        return;
      }

      const allRules = new Map<string, string>();
      for (const plugin of config.plugins) {
        if (typeof plugin.lint !== 'function') {
          continue;
        }
        const pluginRules = plugin.lint();
        if (!pluginRules || Array.isArray(pluginRules) || typeof pluginRules !== 'object') {
          logger.error({
            group: 'config',
            message: `${plugin.name}: Expected object for lint() received ${JSON.stringify(pluginRules)}`,
          });
          continue;
        }
        for (const rule of Object.keys(pluginRules)) {
          // Note: sometimes plugins will be loaded multiple times, in which case it’s expected
          // they’re register rules again for lint(). Only throw an error if plugin A and plugin B’s
          // rules conflict.
          if (allRules.get(rule) && allRules.get(rule) !== plugin.name) {
            logger.error({
              group: 'config',
              message: `${plugin.name}: Duplicate rule ${rule} already registered by plugin ${allRules.get(rule)}`,
            });
          }
          allRules.set(rule, plugin.name);
        }
      }

      for (const id of Object.keys(config.lint.rules)) {
        if (!allRules.has(id)) {
          logger.error({
            group: 'config',
            message: `lint.rules.${id}: Unknown rule. Is the plugin installed?`,
          });
        }

        const value = config.lint.rules[id];
        let severity: LintRuleSeverity = 'off';
        let options: any = {};
        if (typeof value === 'number' || typeof value === 'string') {
          severity = value;
        } else if (Array.isArray(value)) {
          severity = value[0] as LintRuleSeverity;
          options = value[1];
        } else if (value !== undefined) {
          logger.error({
            group: 'config',
            message: `lint.rules.${id}: Invalid syntax. Expected \`string | number | Array\`, received ${JSON.stringify(value)}}`,
          });
        }
        config.lint.rules[id] = [severity, options];
        if (typeof severity === 'number') {
          if (severity !== 0 && severity !== 1 && severity !== 2) {
            logger.error({
              group: 'config',
              message: `lint.rules.${id}: Invalid number ${severity}. Specify 0 (off), 1 (warn), or 2 (error).`,
            });
          }
          config.lint.rules[id]![0] = (['off', 'warn', 'error'] as const)[severity]!;
        } else if (typeof severity === 'string') {
          if (severity !== 'off' && severity !== 'warn' && severity !== 'error') {
            logger.error({
              group: 'config',
              message: `lint.rules.${id}: Invalid string ${JSON.stringify(severity)}. Specify "off", "warn", or "error".`,
            });
          }
        } else if (value !== null) {
          logger.error({
            group: 'config',
            message: `lint.rules.${id}: Expected string or number, received ${JSON.stringify(value)}`,
          });
        }
      }
    }
  }
}

function normalizeIgnore({ config, logger }: { config: ConfigInit; logger: Logger }) {
  if (!config.ignore) {
    config.ignore = {} as typeof config.ignore;
  }
  config.ignore.tokens ??= [];
  config.ignore.deprecated ??= false;
  if (
    !Array.isArray(config.ignore.tokens) ||
    config.ignore.tokens.some((x) => typeof x !== 'string')
  ) {
    logger.error({
      group: 'config',
      message: `ignore.tokens: Expected array of strings, received ${JSON.stringify(config.ignore.tokens)}`,
    });
  }
  if (typeof config.ignore.deprecated !== 'boolean') {
    logger.error({
      group: 'config',
      message: `ignore.deprecated: Expected boolean, received ${JSON.stringify(config.ignore.deprecated)}`,
    });
  }
}

function normalizePermutationLimit({ config, logger }: { config: ConfigInit; logger: Logger }) {
  if (config.permutationLimit === undefined) {
    config.permutationLimit = 1000;
  } else {
    if (typeof config.permutationLimit !== 'number') {
      logger.error({
        group: 'config',
        message: `permutationLimit: Expected number, received ${JSON.stringify(config.ignore.deprecated)}`,
      });
    }
    if (config.permutationLimit < 0) {
      logger.error({
        group: 'config',
        message: `permutationLimit: Permutation limit must be greater than or equal to zero, received ${config.permutationLimit}`,
      });
    }
    if (config.permutationLimit === Number.POSITIVE_INFINITY) {
      logger.warn({
        group: 'config',
        message: `permutationLimit: Permutation limit set to infinity; use listPermutations with caution.`,
      });
    }
  }
}

/** Merge configs */
export function mergeConfigs(a: Config, b: Config): Config {
  return merge(a, b);
}
