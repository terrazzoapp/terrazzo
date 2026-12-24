import * as momoa from '@humanwhocodes/momoa';
import type { BuildHookOptions, Resolver, TokenNormalizedSet } from '@terrazzo/parser';
import type { ListedGroup } from '../lib.js';
import { getDefaultInput } from './modes.js';

/**
 * Lists what each group declares for `meta.groups`. This can't come from `token.group`, which only
 * has the direct parents of tokens, along with everything that they inherit.
 */
export function listGroups({
  resolver,
  sources,
  tokens,
}: {
  /** The resolver written by the user, if any */
  resolver: Resolver | undefined;
  sources: BuildHookOptions['sources'];
  tokens: TokenNormalizedSet;
}): Record<string, ListedGroup> | undefined {
  const groups = resolver
    ? readResolverGroups(resolver)
    : readGroups(getFileTrees(sources, tokens));

  /** What a group inherits from the closest parent that says whether it is deprecated */
  function isParentDeprecated(id: string): boolean {
    const parentID = id.slice(0, Math.max(id.lastIndexOf('.'), 0));
    const { deprecated } = groups.get(parentID) ?? {};
    return parentID !== '' && Boolean(deprecated ?? isParentDeprecated(parentID));
  }

  const listed = [...groups].flatMap(([id, { description, deprecated }]) => {
    const group: ListedGroup = {
      ...(description && { description }),
      ...((deprecated || (deprecated === false && isParentDeprecated(id))) && { deprecated }),
    };
    return Object.keys(group).length > 0 ? [[id, group] as const] : [];
  });
  return listed.length > 0 ? Object.fromEntries(listed) : undefined;
}

/** Reads the groups of trees that are merged together, by ID */
function readGroups(trees: unknown[]): Map<string, ListedGroup> {
  const groups = new Map<string, ListedGroup>();

  function visit(node: unknown, path: string[]) {
    if (!isRecord(node) || '$value' in node) {
      return;
    }
    if (path.length > 0) {
      const { $description, $deprecated } = node;
      const group = groups.get(path.join('.')) ?? {};
      if (typeof $description === 'string') {
        group.description = $description;
      }
      if (typeof $deprecated === 'string' || typeof $deprecated === 'boolean') {
        group.deprecated = $deprecated;
      }
      groups.set(path.join('.'), group);
    }
    for (const [key, child] of Object.entries(node)) {
      if (!key.startsWith('$')) {
        visit(child, [...path, key]);
      }
    }
  }
  for (const tree of trees) {
    visit(tree, []);
  }

  return groups;
}

/** Reads groups as they are by default, and adds the ones that only exist in other contexts */
function readResolverGroups(resolver: Resolver): Map<string, ListedGroup> {
  const input = getDefaultInput(resolver);
  const trees: unknown[] = [];
  const otherTrees: unknown[] = [];
  for (const item of resolver.source.resolutionOrder) {
    if (item.type === 'set') {
      trees.push(...item.sources);
    } else {
      for (const [context, sources] of Object.entries(item.contexts)) {
        (context === input[item.name] ? trees : otherTrees).push(...sources);
      }
    }
  }
  return new Map([...readGroups(otherTrees), ...readGroups(trees)]);
}

/** Token trees of files, except of those that are only the target of a $ref in another file. */
function getFileTrees(sources: BuildHookOptions['sources'], tokens: TokenNormalizedSet): unknown[] {
  const filenames = new Set(Object.values(tokens).map(({ source }) => source.filename));
  return sources
    .filter(({ filename }) => filenames.has(filename.href))
    .map(({ document }) => momoa.evaluate(document));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}
