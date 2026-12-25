import * as momoa from '@humanwhocodes/momoa';
import type { Resolver } from '@terrazzo/parser';
import { FORMAT_ID, type ListedGroup } from '../lib.js';
import {
  type Combination,
  getTokenFiles,
  isRecord,
  type ListCombinationsOptions,
  splitByMode,
} from './combinations.js';

type GroupInfo = Pick<ListedGroup, '$description' | '$deprecated'>;

/**
 * Lists the groups that have a description or a deprecation, once per combination of the modes
 * that change them. This can't come from `token.group`, which only has the direct parents of
 * tokens, and repeats the descriptions of groups on the ones that they contain.
 */
export function listGroups(
  combinations: Combination[],
  {
    resolver,
    ...files
  }: Pick<ListCombinationsOptions, 'resolver' | 'sources' | 'tokens' | 'config'>,
): ListedGroup[] {
  // Values of $extensions.mode only affect tokens, so there is a single version without a resolver
  const authored = resolver ? undefined : readGroups(getTokenFiles(files).map(evaluate));
  const groupsOf = new Map(
    combinations.map((c) => [c, authored ?? readGroups(listTrees(resolver!, c))]),
  );

  const listed: ListedGroup[] = [];
  for (const id of new Set(combinations.flatMap((c) => [...groupsOf.get(c)!.keys()]))) {
    const items = splitByMode(combinations, (c) => {
      const info = groupsOf.get(c)!.get(id);
      return info && JSON.stringify([info.$description, info.$deprecated]);
    });
    for (const { mode, matches } of items) {
      listed.push({
        $name: id,
        ...groupsOf.get(matches[0]!)!.get(id),
        $extensions: { [FORMAT_ID]: Object.keys(mode).length > 0 ? { mode } : {} },
      });
    }
  }
  return listed;
}

/** Reads the groups of token trees that are merged together, by ID. */
function readGroups(trees: unknown[]): Map<string, GroupInfo> {
  const root: Record<string, unknown> = {};
  for (const tree of trees) {
    merge(root, tree);
  }
  const groups = new Map<string, GroupInfo>();

  /** Applies $extends, whose validity was checked by the parser */
  function extend(group: Record<string, unknown>): Record<string, unknown> {
    const { $extends, ...own } = group;
    if (typeof $extends !== 'string') {
      return group;
    }
    let target: unknown = root;
    for (const key of $extends.replaceAll(/[{}]/g, '').split('.')) {
      target = isRecord(target) ? target[key] : undefined;
    }
    return isRecord(target) ? merge(merge({}, extend(target)), own) : own;
  }

  function visit(group: Record<string, unknown>, path: string[], inherited?: string | boolean) {
    const { $description, $deprecated = inherited, ...children } = extend(group);
    // Deprecations are inherited in DTCG, descriptions are not
    const info = {
      ...(typeof $description === 'string' && $description && { $description }),
      ...(isDeprecation($deprecated) && { $deprecated }),
    };
    if (path.length > 0 && (info.$description || info.$deprecated)) {
      groups.set(path.join('.'), info);
    }
    for (const [key, child] of Object.entries(children)) {
      if (isRecord(child)) {
        visit(child, [...path, key], isDeprecation($deprecated) ? $deprecated : undefined);
      }
    }
  }
  visit(root, []);

  return groups;
}

/** Merges a tree into another, without its tokens */
function merge(target: Record<string, unknown>, tree: unknown): Record<string, unknown> {
  for (const [key, value] of Object.entries(isRecord(tree) ? tree : {})) {
    if (!isRecord(value)) {
      target[key] = value;
    } else if (!key.startsWith('$') && !('$value' in value)) {
      target[key] = merge(isRecord(target[key]) ? target[key] : {}, value);
    }
  }
  return target;
}

function listTrees(resolver: Resolver, { input }: Combination): unknown[] {
  return resolver.source.resolutionOrder.flatMap((item) =>
    item.type === 'set' ? item.sources : item.contexts[input![item.name]!]!,
  );
}

function evaluate({ document }: ListCombinationsOptions['sources'][number]): unknown {
  return momoa.evaluate(document);
}

function isDeprecation(value: unknown): value is string | boolean {
  return typeof value === 'string' || typeof value === 'boolean';
}
