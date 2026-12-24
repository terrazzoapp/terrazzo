import type * as momoa from '@humanwhocodes/momoa';
import { encodeFragment, type InputSourceWithDocument } from '@terrazzo/json-schema-tools';
import type { TokenNormalizedSet } from '@terrazzo/token-tools';
import { tokenRawValuesFromNode } from '../parse/token.js';
import { isRecord } from '../utils.js';

export interface Origin {
  filename: string;
  node: momoa.ObjectNode;
  /** Path of the object in its file */
  path: string[];
}

/** The file and node that each evaluated object comes from */
export type Origins = WeakMap<object, Origin>;

/**
 * Map the objects of an evaluated bundle to their origin. Bundling moves the documents of other
 * files into $defs, but keeps their nodes, so entering the body of a document means entering its file.
 */
export function getOrigins(
  bundle: momoa.DocumentNode,
  evaluated: unknown,
  sources: InputSourceWithDocument[],
): Origins {
  const origins: Origins = new WeakMap();
  const filenames = new Map(sources.map((s) => [s.document.body, s.filename!.href]));

  function visit(node: momoa.ValueNode, value: any, parent: Pick<Origin, 'filename' | 'path'>) {
    const ownFilename = filenames.get(node);
    const { filename, path } = ownFilename ? { filename: ownFilename, path: [] } : parent;
    // A duplicate key is overridden, so its node may not match the value
    if (node.type === 'Object' && isRecord(value)) {
      origins.set(value, { filename, node, path });
      for (const { name, value: child } of node.members) {
        const key = name.type === 'String' ? name.value : name.name;
        visit(child, value[key], { filename, path: [...path, key] });
      }
    } else if (node.type === 'Array' && Array.isArray(value)) {
      for (const [i, { value: child }] of node.elements.entries()) {
        visit(child, value[i], { filename, path: [...path, String(i)] });
      }
    }
  }
  visit(bundle.body, evaluated, { filename: '', path: [] });

  return origins;
}

/** Index the origin of the tokens in a group by JSON ID, replacing the ones it overrides. */
export function indexTokenOrigins(
  group: unknown,
  { origins, index, path = [] }: { origins: Origins; index: Map<string, Origin>; path?: string[] },
): void {
  if (!isRecord(group)) {
    return;
  }
  for (const [key, value] of Object.entries(group)) {
    if (!isRecord(value) || (key.startsWith('$') && key !== '$root')) {
      continue;
    }
    const origin = origins.get(value);
    if ('$value' in value && origin) {
      index.set(encodeFragment([...path, key]), origin);
    }
    indexTokenOrigins(value, { origins, index, path: [...path, key] });
  }
}

/** Make tokens point to where they were authored, rather than to the merged document. */
export function applyTokenOrigins(tokens: TokenNormalizedSet, index: Map<string, Origin>): void {
  for (const token of Object.values(tokens)) {
    const origin = index.get(token.jsonID);
    const raw = origin && tokenRawValuesFromNode(origin.node, origin);
    if (!raw) {
      continue;
    }
    token.source = { ...raw.source, pointer: raw.jsonID };
    for (const [mode, { source }] of Object.entries(raw.mode)) {
      if (token.mode[mode]) {
        token.mode[mode].source = source;
      }
    }
  }
}
