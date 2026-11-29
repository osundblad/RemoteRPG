import { bounds, BuildingDesign, WORKSPACE } from './building-design';
import type { PreviewFrame } from './object-renderer';

/**
 * What the building designer's plan shows fitted, as a preview's frame: the whole workspace, the design's middle where
 * it is in it. Zoomed and moved by the plan's view (see `viewedFrame`), it is what the plan shows.
 */
export function designFrame(design: BuildingDesign): PreviewFrame {
  const box = bounds(design)!;
  return {
    squares: WORKSPACE,
    left: 0,
    top: 0,
    // The design is in half squares.
    x: (box.left + box.right) / 4,
    y: (box.top + box.bottom) / 4,
  };
}
