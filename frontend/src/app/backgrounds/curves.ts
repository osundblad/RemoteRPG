import type { Point } from '../core/point';
import { smoothstep } from '../objects/math';
import { Curve, CurvePoint, Handle } from './design';

/** A point, in whatever unit the curve is in. */
export type { Point };

/**
 * A span of a curve as a cubic Bézier curve: from {@code p0} to {@code p3}, pulled by {@code p1} and {@code p2}; with
 * the curve's full width at its two ends.
 */
export interface Span {
  p0: Point;
  p1: Point;
  p2: Point;
  p3: Point;
  w0: number;
  w3: number;
}

/** How strongly the smooth curve keeps to its points: 0.5, centripetal, which never loops or forms a cusp. */
const ALPHA = 0.5;

const add = (a: Point, b: Point): Point => ({ x: a.x + b.x, y: a.y + b.y });
const sub = (a: Point, b: Point): Point => ({ x: a.x - b.x, y: a.y - b.y });
const lerp = (a: Point, b: Point, t: number): Point => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
});
const distance = (a: Point, b: Point) => Math.sqrt((b.x - a.x) ** 2 + (b.y - a.y) ** 2);

/** The point a Bézier span reaches at {@code t}, from 0 at its start to 1 at its end. */
export function pointAt(span: Span, t: number): Point {
  const u = 1 - t;
  const a = u * u * u;
  const b = 3 * u * u * t;
  const c = 3 * u * t * t;
  const d = t * t * t;
  return {
    x: a * span.p0.x + b * span.p1.x + c * span.p2.x + d * span.p3.x,
    y: a * span.p0.y + b * span.p1.y + c * span.p2.y + d * span.p3.y,
  };
}

/**
 * The control points of the smooth curve's span from {@code p1} to {@code p2} (centripetal Catmull-Rom), with
 * {@code p0} before it and {@code p3} after it.
 */
function catmullRom(p0: Point, p1: Point, p2: Point, p3: Point): [Point, Point] {
  const d1 = distance(p0, p1) ** ALPHA;
  const d2 = distance(p1, p2) ** ALPHA;
  const d3 = distance(p2, p3) ** ALPHA;
  if (d2 === 0) {
    return [p1, p2];
  }
  const b1 =
    d1 === 0
      ? p1
      : {
          x:
            (d1 * d1 * p2.x - d2 * d2 * p0.x + (2 * d1 * d1 + 3 * d1 * d2 + d2 * d2) * p1.x) /
            (3 * d1 * (d1 + d2)),
          y:
            (d1 * d1 * p2.y - d2 * d2 * p0.y + (2 * d1 * d1 + 3 * d1 * d2 + d2 * d2) * p1.y) /
            (3 * d1 * (d1 + d2)),
        };
  const b2 =
    d3 === 0
      ? p2
      : {
          x:
            (d3 * d3 * p1.x - d2 * d2 * p3.x + (2 * d3 * d3 + 3 * d3 * d2 + d2 * d2) * p2.x) /
            (3 * d3 * (d3 + d2)),
          y:
            (d3 * d3 * p1.y - d2 * d2 * p3.y + (2 * d3 * d3 + 3 * d3 * d2 + d2 * d2) * p2.y) /
            (3 * d3 * (d3 + d2)),
        };
  return [b1, b2];
}

/** How many spans a curve has: one between each two points, and back to the first when it goes round. */
export function spanCount(curve: Curve): number {
  const n = curve.points.length;
  return n < 2 ? 0 : curve.closed ? n : n - 1;
}

/**
 * The curve as Bézier spans, one from each point to the next: smooth through its points, or as its handles pull it.
 * {@code width} is the feature's, for the points that have none of their own. The one way to a curve's shape.
 */
export function toBeziers(curve: Curve, width = 0): Span[] {
  const points = curve.points;
  const n = points.length;
  const at = (i: number): Point => points[(i + n) % n];
  const before = (i: number): Point =>
    curve.closed ? at(i - 1) : i === 0 ? sub(add(points[0], points[0]), points[1]) : points[i - 1];
  const after = (j: number): Point =>
    curve.closed
      ? at(j + 1)
      : j === n - 1
        ? sub(add(points[n - 1], points[n - 1]), points[n - 2])
        : points[j + 1];
  const spans: Span[] = [];
  for (let i = 0; i < spanCount(curve); i++) {
    const j = (i + 1) % n;
    const a = points[i];
    const b = points[j];
    const [p1, p2] =
      curve.mode === 'bezier'
        ? [add(a, a.out ?? { x: 0, y: 0 }), add(b, b.in ?? { x: 0, y: 0 })]
        : catmullRom(before(i), a, b, after(j));
    spans.push({
      p0: { x: a.x, y: a.y },
      p1,
      p2,
      p3: { x: b.x, y: b.y },
      w0: a.width ?? width,
      w3: b.width ?? width,
    });
  }
  return spans;
}

/** A handle from a point to a position, or none where they are the same. */
function handleTo(point: Point, to: Point): Handle | undefined {
  const handle = sub(to, point);
  return handle.x === 0 && handle.y === 0 ? undefined : handle;
}

/** A point without handles. */
function bare(point: CurvePoint): CurvePoint {
  const { in: _in, out: _out, ...rest } = point;
  return rest;
}

/**
 * The curve with handles of its own, in Bézier mode, shaped exactly as it was smooth: each point gets the handles the
 * smooth curve had there. An open curve's ends, with one span each, get their other handle mirrored. A curve already
 * in Bézier mode stays as it is.
 */
export function materialized(curve: Curve): Curve {
  if (curve.mode === 'bezier') {
    return curve;
  }
  const spans = toBeziers(curve);
  const n = curve.points.length;
  const points = curve.points.map((p) => bare(p));
  spans.forEach((span, i) => {
    const j = (i + 1) % n;
    const out = handleTo(span.p0, span.p1);
    const handleIn = handleTo(span.p3, span.p2);
    if (out) {
      points[i].out = out;
    }
    if (handleIn) {
      points[j].in = handleIn;
    }
  });
  if (!curve.closed && n >= 2) {
    if (points[0].out && !points[0].in) {
      points[0].in = { x: -points[0].out.x, y: -points[0].out.y };
    }
    const last = points[n - 1];
    if (last.in && !last.out) {
      last.out = { x: -last.in.x, y: -last.in.y };
    }
  }
  return { ...curve, mode: 'bezier', points };
}

/** The curve smooth through its points again, its handles dropped (its shape changes where they pulled it). */
export function smoothed(curve: Curve): Curve {
  return curve.mode === 'smooth'
    ? curve
    : { ...curve, mode: 'smooth', points: curve.points.map((p) => bare(p)) };
}

/**
 * A curve flattened to straight segments, as the renderer measures it: its vertices, the length along it up to each
 * one ({@code us}) and its half width there ({@code hws}); and for each segment (vertex i to i + 1) the span it is of
 * and where on it it runs ({@code segSpans}, {@code segT0}, {@code segT1}). A closed curve ends where it began.
 */
export interface Flat {
  xs: Float64Array;
  ys: Float64Array;
  us: Float64Array;
  hws: Float64Array;
  segSpans: Int32Array;
  segT0: Float64Array;
  segT1: Float64Array;
  closed: boolean;
}

/** How long a segment of a flattened curve is at most, along its span's control points. */
const SEGMENT = 6;

/**
 * Flattens a curve into segments about {@link SEGMENT} long or shorter, in units {@code scale} times the curve's
 * (squares to board pixels: 70), its width eased from point to point.
 */
export function flatten(curve: Curve, width = 0, scale = 1): Flat {
  const spans = toBeziers(curve, width);
  if (spans.length === 0) {
    const none = new Float64Array(0);
    return {
      xs: none,
      ys: none,
      us: none,
      hws: none,
      segSpans: new Int32Array(0),
      segT0: none,
      segT1: none,
      closed: curve.closed,
    };
  }
  const counts = spans.map((s) => {
    const around = distance(s.p0, s.p1) + distance(s.p1, s.p2) + distance(s.p2, s.p3);
    return Math.min(256, Math.max(1, Math.ceil((around * scale) / SEGMENT)));
  });
  const vertices = counts.reduce((sum, c) => sum + c, 0) + 1;
  const flat: Flat = {
    xs: new Float64Array(vertices),
    ys: new Float64Array(vertices),
    us: new Float64Array(vertices),
    hws: new Float64Array(vertices),
    segSpans: new Int32Array(vertices - 1),
    segT0: new Float64Array(vertices - 1),
    segT1: new Float64Array(vertices - 1),
    closed: curve.closed,
  };
  let v = 0;
  const put = (span: Span, t: number) => {
    const p = pointAt(span, t);
    flat.xs[v] = p.x * scale;
    flat.ys[v] = p.y * scale;
    flat.hws[v] = ((span.w0 + (span.w3 - span.w0) * smoothstep(0, 1, t)) / 2) * scale;
    if (v > 0) {
      flat.us[v] =
        flat.us[v - 1] +
        Math.sqrt((flat.xs[v] - flat.xs[v - 1]) ** 2 + (flat.ys[v] - flat.ys[v - 1]) ** 2);
    }
    v++;
  };
  put(spans[0], 0);
  spans.forEach((span, s) => {
    for (let k = 1; k <= counts[s]; k++) {
      const segment = v - 1;
      flat.segSpans[segment] = s;
      flat.segT0[segment] = (k - 1) / counts[s];
      flat.segT1[segment] = k / counts[s];
      put(span, k / counts[s]);
    }
  });
  return flat;
}

/** The two halves of a Bézier span cut at {@code t} (de Casteljau), together the same curve. */
export function split(span: Span, t: number): [Span, Span] {
  const a = lerp(span.p0, span.p1, t);
  const b = lerp(span.p1, span.p2, t);
  const c = lerp(span.p2, span.p3, t);
  const d = lerp(a, b, t);
  const e = lerp(b, c, t);
  const middle = lerp(d, e, t);
  const w = span.w0 + (span.w3 - span.w0) * smoothstep(0, 1, t);
  return [
    { p0: span.p0, p1: a, p2: d, p3: middle, w0: span.w0, w3: w },
    { p0: middle, p1: e, p2: c, p3: span.p3, w0: w, w3: span.w3 },
  ];
}

/** Where on a flattened curve a point is nearest: the segment, how far along it (0 to 1), and how far away. */
export interface Nearest {
  segment: number;
  t: number;
  distance: number;
  /** The span it is on, and where on it. */
  span: number;
  spanT: number;
}

/** The place on a flattened curve nearest to (x, y); null for a curve of no segments. */
export function nearestOnFlat(flat: Flat, x: number, y: number): Nearest | null {
  let best: Nearest | null = null;
  for (let i = 0; i + 1 < flat.xs.length; i++) {
    const ax = flat.xs[i];
    const ay = flat.ys[i];
    const dx = flat.xs[i + 1] - ax;
    const dy = flat.ys[i + 1] - ay;
    const length2 = dx * dx + dy * dy;
    const t =
      length2 === 0 ? 0 : Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / length2));
    const d = Math.sqrt((ax + dx * t - x) ** 2 + (ay + dy * t - y) ** 2);
    if (!best || d < best.distance) {
      best = {
        segment: i,
        t,
        distance: d,
        span: flat.segSpans[i],
        spanT: flat.segT0[i] + (flat.segT1[i] - flat.segT0[i]) * t,
      };
    }
  }
  return best;
}
