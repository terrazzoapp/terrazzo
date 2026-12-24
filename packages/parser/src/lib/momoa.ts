import * as momoa from '@humanwhocodes/momoa';

/** Momoa’s default parser, with preferred settings. */
export function toMomoa(srcRaw: any): momoa.DocumentNode {
  return momoa.parse(typeof srcRaw === 'string' ? srcRaw : JSON.stringify(srcRaw, undefined, 2), {
    mode: 'jsonc',
    ranges: true,
    tokens: true,
  });
}

/**
 * Copy a node, with the positions of its original in another document. Parts that the original
 * doesn’t have, such as the content of inlined $refs, get the position of what contains them.
 */
export function moveNode<T extends momoa.ValueNode>(node: T, original: momoa.ValueNode): T {
  const { loc, range } = original;
  if (node.type === 'Object') {
    const originals = original.type === 'Object' ? original.members : [];
    const members = node.members.map((member) => {
      const twin = originals.findLast((o) => getMemberKey(o) === getMemberKey(member));
      return {
        ...member,
        ...(twin && { loc: twin.loc, range: twin.range, name: twin.name }),
        value: moveNode(member.value, twin?.value ?? original),
      };
    });
    return { ...node, loc, range, members };
  }
  if (node.type === 'Array') {
    const originals = original.type === 'Array' ? original.elements : [];
    const elements = node.elements.map((element, i) => ({
      ...element,
      ...(originals[i] && { loc: originals[i].loc, range: originals[i].range }),
      value: moveNode(element.value, originals[i]?.value ?? original),
    }));
    return { ...node, loc, range, elements };
  }
  return { ...node, loc, range };
}

function getMemberKey({ name }: momoa.MemberNode) {
  return name.type === 'String' ? name.value : name.name;
}
