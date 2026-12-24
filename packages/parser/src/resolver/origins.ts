import type * as momoa from '@humanwhocodes/momoa';
import type { InputSourceWithDocument } from '@terrazzo/json-schema-tools';
import type { Group } from '../types.js';
import { isRecord } from '../utils.js';

export interface Origin {
  filename: string;
  /** Path within the file */
  path: string[];
  node: momoa.ValueNode;
}

/** Where tokens were authored. Not stored on tokens, because `resolver.source` is public. */
const origins = new WeakMap<object, Origin>();

/** Remember where the tokens of a bundle come from, as evaluating it loses track of nodes */
export function trackOrigins(
  bundle: momoa.DocumentNode,
  evaluated: unknown,
  sources: InputSourceWithDocument[],
): void {
  // Bundling moves other files into $defs, but keeps their nodes
  const files = new Map<momoa.ValueNode, string>(
    sources.map((s) => [s.document.body, s.filename.href]),
  );

  function visit(value: unknown, origin: Origin) {
    const filename = files.get(origin.node);
    const { node, ...file } = filename ? { filename, path: [], node: origin.node } : origin;
    // Note: with duplicate keys, only the last node matches the value
    if (node.type === 'Object' && isRecord(value)) {
      if ('$value' in value) {
        origins.set(value, { ...file, node });
      }
      for (const { name, value: child } of node.members) {
        const key = name.type === 'String' ? name.value : name.name;
        visit(value[key], { ...file, path: [...file.path, key], node: child });
      }
    } else if (node.type === 'Array' && Array.isArray(value)) {
      for (const [i, { value: child }] of node.elements.entries()) {
        visit(value[i], { ...file, path: [...file.path, String(i)], node: child });
      }
    }
  }
  visit(evaluated, { filename: '', path: [], node: bundle.body });
}

/** Mark an object as coming from the same place as the one it was copied from */
export function copyOrigin(from: object, to: object): void {
  const origin = origins.get(from);
  if (origin) {
    origins.set(to, origin);
  }
}

/** Find where a token was authored, i.e. in the last of the merged groups that has it */
export function findOrigin(groups: Group[], path: string[]): Origin | undefined {
  for (const group of groups.toReversed()) {
    let token: unknown = group;
    for (const key of path) {
      token = isRecord(token) ? token[key] : undefined;
    }
    if (isRecord(token) && '$value' in token) {
      return origins.get(token);
    }
  }
}
