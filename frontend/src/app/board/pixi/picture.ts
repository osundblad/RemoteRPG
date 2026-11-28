import { Container } from 'pixi.js';

/**
 * The parts of the board only there to work it (selections, previews, handles, the tools' marks, pings), left out of
 * pictures of the board. A weak set rather than a label, as some of them have a label of their own already, and so
 * that a part let go of is not kept for it.
 */
const UI_PARTS = new WeakSet<Container>();

/** Marks {@code part} as one only there to work the board, so pictures of the board leave it out; gives it back. */
export function markUi<T extends Container>(part: T): T {
  UI_PARTS.add(part);
  return part;
}

/**
 * Hides everything under {@code root} that is marked as there to work the board ({@link markUi}) and shown, for a
 * picture of the board, and gives back what shows it again. What is hidden already stays so, and what is under a
 * hidden part is not looked at.
 */
export function hideUi(root: Container): () => void {
  const hidden: Container[] = [];
  const walk = (node: Container): void => {
    if (UI_PARTS.has(node)) {
      if (node.visible) {
        node.visible = false;
        hidden.push(node);
      }
      return;
    }
    node.children.forEach(walk);
  };
  walk(root);
  return () => hidden.forEach((node) => (node.visible = true));
}
