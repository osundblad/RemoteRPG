import { SheetLayout, SheetLayoutNode } from '../../core/models';
import { idsOf, newId, nodesOf, placedParts } from '../../core/sheet-layout';

/**
 * The chosen components to copy, in the sheet's reading order: a component inside another chosen one goes with that
 * one rather than on its own, and the sheet itself (the outermost box) is never copied.
 */
export function copiedNodes(layout: SheetLayout, ids: ReadonlySet<string>): SheetLayoutNode[] {
  const copied: SheetLayoutNode[] = [];
  const walk = (node: SheetLayoutNode) => {
    if (node.id !== layout.id && ids.has(node.id)) {
      copied.push(structuredClone(node));
    } else if (node.kind === 'box') {
      node.children.forEach(walk);
    }
  };
  walk(layout);
  return copied;
}

/** Copies of the components with ids of their own, none of them one the layout (or another copy) has. */
export function freshCopies(
  layout: SheetLayout,
  nodes: readonly SheetLayoutNode[],
): SheetLayoutNode[] {
  const taken = idsOf(layout);
  const copy = (node: SheetLayoutNode): SheetLayoutNode => {
    const id = newId(taken);
    taken.add(id);
    return node.kind === 'box'
      ? { ...structuredClone(node), id, children: node.children.map(copy) }
      : { ...structuredClone(node), id };
  };
  return nodes.map(copy);
}

/**
 * The parts of the sheet a paste of {@code nodes} takes from where the layout has them, as a part is placed once: in
 * lower case, as {@code placedParts} has them.
 */
export function partsMovedBy(layout: SheetLayout, nodes: readonly SheetLayoutNode[]): string[] {
  const placed = new Set(placedParts(layout).map((p) => p.toLowerCase()));
  return nodes
    .flatMap((n) => nodesOf(n))
    .flatMap((n) => (n.kind === 'part' && placed.has(n.part.toLowerCase()) ? [n.part] : []));
}
