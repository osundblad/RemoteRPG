import { materialized, pointAt, smoothed, split, toBeziers } from './curves';
import {
  BackgroundDesign,
  CurveMode,
  CurvePoint,
  Feature,
  fewestPoints,
  Handle,
  MAX_FEATURES,
  MAX_POINTS,
} from './design';

/**
 * The changes made to a background design in the generator, each giving a new design (or feature) and leaving the old
 * one as it was, so the history can keep both.
 */

/** The design with a feature added on top of the others; as it was when it has as many as it may. */
export function addFeature(design: BackgroundDesign, feature: Feature): BackgroundDesign {
  return design.features.length >= MAX_FEATURES
    ? design
    : { ...design, features: [...design.features, feature] };
}

/** The design with a feature changed; as it was when it has no feature of that id. */
export function changeFeature(
  design: BackgroundDesign,
  id: string,
  change: (feature: Feature) => Feature,
): BackgroundDesign {
  return design.features.some((f) => f.id === id)
    ? { ...design, features: design.features.map((f) => (f.id === id ? change(f) : f)) }
    : design;
}

/** The design without a feature. */
export function removeFeature(design: BackgroundDesign, id: string): BackgroundDesign {
  return { ...design, features: design.features.filter((f) => f.id !== id) };
}

/** The design with a feature moved up the list (drawn later, over more) or down; as it was at either end. */
export function reorder(design: BackgroundDesign, id: string, by: number): BackgroundDesign {
  const from = design.features.findIndex((f) => f.id === id);
  const to = from + by;
  if (from < 0 || to < 0 || to >= design.features.length) {
    return design;
  }
  const features = [...design.features];
  const [moved] = features.splice(from, 1);
  features.splice(to, 0, moved);
  return { ...design, features };
}

/** The feature's width, for the kinds that have one; 0 for lakes and areas. */
export function widthOf(feature: Feature): number {
  return 'width' in feature ? feature.width : 0;
}

/** A feature with its curve's points changed. */
function withPoints(feature: Feature, points: CurvePoint[]): Feature {
  return { ...feature, curve: { ...feature.curve, points } } as Feature;
}

/** The feature with a point added at its end, as one draws it; as it was when it has as many as it may. */
export function addPoint(feature: Feature, x: number, y: number): Feature {
  return feature.curve.points.length >= MAX_POINTS
    ? feature
    : withPoints(feature, [...feature.curve.points, { x, y }]);
}

/** The feature with a point moved to (x, y), its handles with it. */
export function movePoint(feature: Feature, index: number, x: number, y: number): Feature {
  return withPoints(
    feature,
    feature.curve.points.map((p, i) => (i === index ? { ...p, x, y } : p)),
  );
}

/** The whole feature moved by (dx, dy). */
export function moveFeature(feature: Feature, dx: number, dy: number): Feature {
  return withPoints(
    feature,
    feature.curve.points.map((p) => ({ ...p, x: p.x + dx, y: p.y + dy })),
  );
}

/**
 * The feature with one of a point's handles set; {@code mirrored} turns the other one the opposite way, keeping its
 * length (or taking this one's where it has none), so the curve stays smooth there; otherwise the point becomes a
 * corner. Only in Bézier mode.
 */
export function moveHandle(
  feature: Feature,
  index: number,
  which: 'in' | 'out',
  handle: Handle,
  mirrored: boolean,
): Feature {
  const other = which === 'in' ? 'out' : 'in';
  return withPoints(
    feature,
    feature.curve.points.map((p, i) => {
      if (i !== index) {
        return p;
      }
      const moved: CurvePoint = { ...p, [which]: handle };
      const length = Math.sqrt(handle.x ** 2 + handle.y ** 2);
      if (mirrored && length > 0) {
        const kept = p[other] ? Math.sqrt(p[other].x ** 2 + p[other].y ** 2) : length;
        moved[other] = { x: (-handle.x / length) * kept, y: (-handle.y / length) * kept };
      }
      return moved;
    }),
  );
}

/**
 * The feature with a point put into its curve on span {@code span}, {@code t} of the way along it: in Bézier mode the
 * span is cut in two without changing the shape; smooth, the new point is where the curve ran, which bends its
 * neighbours a little. As it was when it has as many points as it may.
 */
export function insertPoint(feature: Feature, span: number, t: number): Feature {
  const points = feature.curve.points;
  const spans = toBeziers(feature.curve, widthOf(feature));
  if (points.length >= MAX_POINTS || span < 0 || span >= spans.length) {
    return feature;
  }
  const at = Math.min(1, Math.max(0, t));
  const next = (span + 1) % points.length;
  const [left, right] = split(spans[span], at);
  // A width of its own where its neighbours have one, eased between theirs as the renderer eases it.
  const width =
    points[span].width !== undefined || points[next].width !== undefined ? { width: left.w3 } : {};
  if (feature.curve.mode === 'smooth') {
    const p = pointAt(spans[span], at);
    return withPoints(feature, [
      ...points.slice(0, span + 1),
      { x: p.x, y: p.y, ...width },
      ...points.slice(span + 1),
    ]);
  }
  const middle: CurvePoint = {
    x: left.p3.x,
    y: left.p3.y,
    in: { x: left.p2.x - left.p3.x, y: left.p2.y - left.p3.y },
    out: { x: right.p1.x - right.p0.x, y: right.p1.y - right.p0.y },
    ...width,
  };
  const changed = points.map((p, i) =>
    i === span
      ? { ...p, out: { x: left.p1.x - p.x, y: left.p1.y - p.y } }
      : i === next
        ? { ...p, in: { x: right.p2.x - p.x, y: right.p2.y - p.y } }
        : p,
  );
  return withPoints(feature, [...changed.slice(0, span + 1), middle, ...changed.slice(span + 1)]);
}

/** The feature without a point; null when it would have too few left. */
export function deletePoint(feature: Feature, index: number): Feature | null {
  const points = feature.curve.points;
  if (points.length - 1 < fewestPoints(feature.curve.closed)) {
    return null;
  }
  return withPoints(
    feature,
    points.filter((_, i) => i !== index),
  );
}

/** The feature with a point's own width set, or none (the feature's width there). */
export function setPointWidth(feature: Feature, index: number, width: number | undefined): Feature {
  return withPoints(
    feature,
    feature.curve.points.map((p, i) => {
      if (i !== index) {
        return p;
      }
      const { width: _, ...rest } = p;
      return width === undefined ? rest : { ...rest, width };
    }),
  );
}

/** The feature's width the same all along: its points' own widths dropped. */
export function sameWidthAllAlong(feature: Feature): Feature {
  return withPoints(
    feature,
    feature.curve.points.map(({ width: _, ...rest }) => rest),
  );
}

/** The feature drawn smooth through its points, or with handles (which keep its shape when it gets them). */
export function setMode(feature: Feature, mode: CurveMode): Feature {
  const curve = mode === 'bezier' ? materialized(feature.curve) : smoothed(feature.curve);
  return { ...feature, curve } as Feature;
}
