import * as momoa from '@humanwhocodes/momoa';
import { bundle, encodeFragment, parseRef, replaceNode } from '@terrazzo/json-schema-tools';
import type yamlToMomoa from 'yaml-to-momoa';
import type Logger from '../logger.js';
import type { Group, ReferenceObject, ResolverSourceNormalized } from '../types.js';
import { isRecord, isReferenceObject } from '../utils.js';
import { copyOrigin, trackOrigins } from './origins.js';

export interface NormalizeResolverOptions {
  logger: Logger;
  yamlToMomoa?: typeof yamlToMomoa;
  filename: URL;
  req: (url: URL, origin: URL) => Promise<string>;
  src?: string | Record<string, unknown>;
}

/** Normalize resolver (assuming it’s been validated) */
export async function normalizeResolver(
  document: momoa.DocumentNode,
  { logger, filename, req, src, yamlToMomoa }: NormalizeResolverOptions,
): Promise<ResolverSourceNormalized> {
  // Important note: think about sets, modifiers, and resolutionOrder all
  // containing their own partial tokens documents. Now think about JSON $refs
  // inside those. Because we want to treat them all as one _eventual_ document,
  // we defer resolving $refs until the very last step. In most setups, this has
  // no effect on the final result, however, in the scenario where remote
  // documents are loaded and they conflict in unexpected ways, resolving too
  // early will produce incorrect results.
  //
  // To prevent this, we bundle ONCE at the very top level, with the `$defs` at
  // the top level now containing all partial documents (as opposed to bundling
  // every sub document individually). So all that said, we are deciding to
  // choose the “all-in-one“ method for closer support with DTCG aliases, but at
  // the expense of some edge cases of $refs behaving unexpectedly.
  const resolverBundle = await bundle([{ filename, src }], { req, yamlToMomoa });
  const resolverSource = momoa.evaluate(
    resolverBundle.document,
  ) as unknown as ResolverSourceNormalized;
  const sources = Object.values(resolverBundle.sources);
  for (const source of sources) {
    source.document.tokens = undefined; // unused, and takes a lot of memory
  }
  trackOrigins(resolverBundle.document, resolverSource, sources);
  // Resolve $refs, but in a very different way than everywhere else These are
  // all _evaluated_, meaning initialized in JS memory. Unlike in the AST, when
  // we resolve these they’ll share memory points (which isn’t possible in the
  // AST—values must be duplicated). This code is unique because it’s the only
  // place where we’re dealing with shared, initialized JS memory.
  replaceNode(document, resolverBundle.document); // inject $defs into the root document
  for (const set of Object.values(resolverSource.sets ?? {})) {
    resolveGroups(set.sources, resolverSource, logger);
  }
  for (const modifier of Object.values(resolverSource.modifiers ?? {})) {
    for (const context of Object.values(modifier.contexts)) {
      resolveGroups(context, resolverSource, logger);
    }
  }
  for (const item of resolverSource.resolutionOrder ?? []) {
    resolvePartials(item, resolverSource, logger);
  }

  return {
    name: resolverSource.name,
    version: resolverSource.version,
    description: resolverSource.description,
    sets: resolverSource.sets,
    modifiers: resolverSource.modifiers,
    resolutionOrder: resolverSource.resolutionOrder,
    _source: {
      filename,
      document,
      sources,
    },
  };
}

/** Resolve $refs for already-initialized JS */
function resolvePartials(
  source: Group | ReferenceObject,
  resolver: ResolverSourceNormalized,
  logger: Logger,
) {
  if (!source) {
    return;
  }
  const entry = { group: 'parser' as const, label: 'resolver' };
  if (Array.isArray(source)) {
    for (const item of source) {
      resolvePartials(item, resolver, logger);
    }
  } else if (typeof source === 'object') {
    const $ref = isReferenceObject(source) && parseRef(source.$ref);
    if ($ref) {
      const { url, subpath = [] } = $ref;
      if (url !== '.' || subpath.length === 0) {
        logger.error({ ...entry, message: `Could not load $ref ${JSON.stringify($ref)}` });
      }
      const found = findObject(resolver, subpath ?? [], logger);
      if (found) {
        if (subpath[0] === 'sets' || subpath[0] === 'modifiers') {
          found.type = subpath[0].replace(/s$/, '');
          found.name = subpath[1];
        }
        Object.assign(source, found);
        copyOrigin(found, source);
        Reflect.deleteProperty(source, '$ref');
      } else {
        logger.error({ ...entry, message: `Could not find ${JSON.stringify($ref)}` });
      }
    } else {
      for (const value of Object.values(source)) {
        resolvePartials(value, resolver, logger);
      }
    }
  }
}

function findObject(dict: unknown, path: string[], logger: Logger) {
  let node = dict;
  for (const idRaw of path) {
    const id = idRaw.replaceAll('~', '~0').replaceAll('/', '~1');
    if (!isRecord(node) || !(id in node)) {
      logger.error({
        group: 'parser',
        label: 'resolver',
        message: `Could not load $ref ${encodeFragment(path)}`,
      });
      return;
    }
    node = node[id];
  }
  return isRecord(node) ? node : undefined;
}

function resolveGroups(
  sources: (Group | ReferenceObject)[],
  resolver: ResolverSourceNormalized,
  logger: Logger,
) {
  for (let i = 0; i < sources.length; i++) {
    const source = sources[i];
    if (!source) {
      continue;
    }
    const ref = isReferenceObject(source) && parseRef(source.$ref);
    // if the source is a referenced set, add its previously resolved sources to the sources array
    if (ref && ref.subpath?.[0] === 'sets' && typeof ref.subpath?.[1] === 'string') {
      const setName = ref.subpath[1];
      const set = resolver.sets?.[setName];
      if (!set) {
        logger.error({
          group: 'parser',
          label: 'resolver',
          message: `Could not find ${JSON.stringify(source.$ref)}`,
        });
        continue;
      }
      sources.splice(i, 1, ...set.sources);
      i += set.sources.length - 1;
    } else {
      // if the source is not a locally referenced set, it can be resolved as a normal Group
      resolvePartials(source, resolver, logger);
    }
  }
}
