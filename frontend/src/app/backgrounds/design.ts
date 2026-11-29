import { BackgroundSettings, MAX_BACKGROUND_SQUARES, PATCH_SIZES } from './settings';
import { MATERIALS } from './materials';

/**
 * A background design: the ground (as {@link BackgroundSettings}) and the features drawn on it, roads, rivers, lakes,
 * areas of another material and boundaries, each along a curve. Kept with a map so its GM can open it again; all
 * lengths are in squares, from the picture's top left corner.
 */
export interface BackgroundDesign {
  version: 1;
  base: BackgroundSettings;
  features: Feature[];
}

/** The version of the design's format this page writes and reads. */
export const DESIGN_VERSION = 1;
/** The most features a design has. */
export const MAX_FEATURES = 100;
/** The most points a feature's curve has. */
export const MAX_POINTS = 400;
/** How far past the picture's edges a point may lie, in squares: well beyond the margin the editor shows. */
const REACH = MAX_BACKGROUND_SQUARES;

/** A handle of a Bézier point, from the point, in squares. */
export interface Handle {
  x: number;
  y: number;
}

/** A point of a curve; its handles only in Bézier mode, its width only for features that have one. */
export interface CurvePoint {
  x: number;
  y: number;
  in?: Handle;
  out?: Handle;
  /** The feature's full width here, in squares; the feature's own width where missing. */
  width?: number;
}

/** How a curve is drawn through its points: smoothly through each, or as Bézier curves with handles. */
export type CurveMode = 'smooth' | 'bezier';

export interface Curve {
  points: CurvePoint[];
  /** Whether it goes round, from its last point back to its first. */
  closed: boolean;
  mode: CurveMode;
}

/** What a feature is. */
export type FeatureKind = 'road' | 'river' | 'lake' | 'area' | 'boundary';

interface FeatureBase {
  id: string;
  name: string;
  /** Left out of the picture, for now. */
  hidden?: boolean;
  /** The feature's own noise, chosen at random when it is made, so it looks the same wherever it is in the list. */
  seed: number;
  curve: Curve;
}

/** A road: its surface of a material, a worn verge either side. */
export interface RoadFeature extends FeatureBase {
  kind: 'road';
  material: string;
  width: number;
  /** How far the worn ground beside it reaches, in squares. */
  verge: number;
  /** How ragged its edges are, from 0 (straight) to 1. */
  roughness: number;
}

/** A river or stream: deep in the middle, shallow at its sides, a bank of a material along it. */
export interface RiverFeature extends FeatureBase {
  kind: 'river';
  width: number;
  /** How far in from its edges the water is shallow, in squares. */
  shallows: number;
  /** The bank's material; null for none. */
  bank: string | null;
  bankWidth: number;
}

/** A lake or pond: a closed outline of water, shallow round its shore. */
export interface LakeFeature extends FeatureBase {
  kind: 'lake';
  shallows: number;
  bank: string | null;
  bankWidth: number;
  roughness: number;
}

/** An area of another material: a field, a clearing, a paved square. */
export interface AreaFeature extends FeatureBase {
  kind: 'area';
  material: string;
  /** A soft edge fades out; a ragged one is torn. */
  edge: 'soft' | 'ragged';
  /** How wide the edge is, in squares. */
  edgeWidth: number;
}

/** What a boundary is. */
export type BoundaryStyle = 'fence' | 'stone-wall' | 'palisade' | 'hedge';

/** What a new boundary of each kind is like: a fence slim, a wall broader, a hedge broad and tall. */
export const BOUNDARY_DEFAULTS: Record<BoundaryStyle, { width: number; height: number }> = {
  fence: { width: 0.2, height: 0.6 },
  'stone-wall': { width: 0.5, height: 0.4 },
  palisade: { width: 0.35, height: 1.2 },
  hedge: { width: 0.9, height: 0.9 },
};

/** A boundary along a line: a fence, a dry stone wall or a hedge, with its shadow. */
export interface BoundaryFeature extends FeatureBase {
  kind: 'boundary';
  style: BoundaryStyle;
  width: number;
  /** How tall it is, in squares: how far its shadow falls. */
  height: number;
}

export type Feature = RoadFeature | RiverFeature | LakeFeature | AreaFeature | BoundaryFeature;

/** Whether a feature's curve goes round: lakes and areas always do; the others may. */
export function alwaysClosed(kind: FeatureKind): boolean {
  return kind === 'lake' || kind === 'area';
}

/** The fewest points a curve needs: three round, two otherwise. */
export function fewestPoints(closed: boolean): number {
  return closed ? 3 : 2;
}

/** A design of just the ground. */
export function designOf(base: BackgroundSettings): BackgroundDesign {
  return { version: DESIGN_VERSION, base, features: [] };
}

/** Whether a value is a plain object. */
function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** A finite number within limits, or the fallback. */
function numberIn(value: unknown, least: number, most: number, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.min(most, Math.max(least, value))
    : fallback;
}

/** A material's id, or the fallback when it is not one. */
function materialOr<T extends string | null>(value: unknown, fallback: T): string | T {
  return typeof value === 'string' && MATERIALS.some((m) => m.id === value) ? value : fallback;
}

/** Whole squares within what a generated background allows. */
function squaresOf(value: unknown, fallback: number): number {
  return Math.round(numberIn(value, 1, MAX_BACKGROUND_SQUARES, fallback));
}

/** The patches' size as kept, when it is not their usual one. */
function patchSizeOf(value: unknown): { patchSize?: number } {
  const size = numberIn(value, PATCH_SIZES.least, PATCH_SIZES.most, 1);
  return size === 1 ? {} : { patchSize: size };
}

/** The ground's settings as kept, each one usable: what is missing or wrong takes the default. */
export function usableBase(raw: unknown): BackgroundSettings {
  const base = isObject(raw) ? raw : {};
  return {
    material: materialOr(base['material'], MATERIALS[0].id),
    patch: materialOr(base['patch'], null),
    patchAmount: numberIn(base['patchAmount'], 0.05, 0.95, 0.3),
    // Their usual size unless another is chosen: kept only then, so a design made before reads as it was.
    ...patchSizeOf(base['patchSize']),
    widthSquares: squaresOf(base['widthSquares'], 30),
    heightSquares: squaresOf(base['heightSquares'], 20),
    seed: Math.floor(numberIn(base['seed'], 0, 2 ** 32 - 1, 1)),
    // Shadows unless turned off: kept only then, so a design made before the choice reads as it was.
    ...(base['shadows'] === false ? { shadows: false } : {}),
  };
}

/** A handle as kept, or none. */
function usableHandle(raw: unknown): Handle | undefined {
  if (!isObject(raw)) {
    return undefined;
  }
  const { x, y } = raw;
  return typeof x === 'number' && Number.isFinite(x) && typeof y === 'number' && Number.isFinite(y)
    ? { x: numberIn(x, -REACH, REACH, 0), y: numberIn(y, -REACH, REACH, 0) }
    : undefined;
}

/** A point as kept, or null when it is not one. */
function usablePoint(raw: unknown): CurvePoint | null {
  if (!isObject(raw)) {
    return null;
  }
  const { x, y } = raw;
  if (
    typeof x !== 'number' ||
    !Number.isFinite(x) ||
    typeof y !== 'number' ||
    !Number.isFinite(y)
  ) {
    return null;
  }
  const point: CurvePoint = {
    x: numberIn(x, -REACH, 2 * REACH, 0),
    y: numberIn(y, -REACH, 2 * REACH, 0),
  };
  const handleIn = usableHandle(raw['in']);
  const handleOut = usableHandle(raw['out']);
  if (handleIn) {
    point.in = handleIn;
  }
  if (handleOut) {
    point.out = handleOut;
  }
  if (typeof raw['width'] === 'number' && Number.isFinite(raw['width'])) {
    point.width = numberIn(raw['width'], 0.05, 20, 1);
  }
  return point;
}

/** A curve as kept, or null when it has too few points. */
function usableCurve(raw: unknown, kind: FeatureKind): Curve | null {
  const curve = isObject(raw) ? raw : {};
  const closed = alwaysClosed(kind) || curve['closed'] === true;
  const points = (Array.isArray(curve['points']) ? curve['points'] : [])
    .slice(0, MAX_POINTS)
    .map(usablePoint)
    .filter((p): p is CurvePoint => p !== null);
  return points.length >= fewestPoints(closed)
    ? { points, closed, mode: curve['mode'] === 'bezier' ? 'bezier' : 'smooth' }
    : null;
}

/** A bank's material: mud unless another is chosen, or none (null). */
function bankOf(raw: Record<string, unknown>): string | null {
  return raw['bank'] === null ? null : materialOr(raw['bank'], 'mud');
}

/**
 * A feature as kept (or as changed in the page), each value within its limits; null when it is none this page knows.
 * {@code index} names one without an id.
 */
export function usableFeature(raw: unknown, index: number): Feature | null {
  if (!isObject(raw)) {
    return null;
  }
  const kind = raw['kind'];
  if (
    kind !== 'road' &&
    kind !== 'river' &&
    kind !== 'lake' &&
    kind !== 'area' &&
    kind !== 'boundary'
  ) {
    return null;
  }
  const curve = usableCurve(raw['curve'], kind);
  if (!curve) {
    return null;
  }
  const base = {
    id: typeof raw['id'] === 'string' && raw['id'] ? raw['id'] : `feature-${index + 1}`,
    name: typeof raw['name'] === 'string' ? raw['name'].slice(0, 80) : '',
    seed: Math.floor(numberIn(raw['seed'], 0, 2 ** 32 - 1, index + 1)),
    curve,
    ...(raw['hidden'] === true ? { hidden: true } : {}),
  };
  const width = (fallback: number) => numberIn(raw['width'], 0.05, 20, fallback);
  switch (kind) {
    case 'road':
      return {
        ...base,
        kind,
        material: materialOr(raw['material'], 'dirt'),
        width: width(2),
        verge: numberIn(raw['verge'], 0, 5, 0.5),
        roughness: numberIn(raw['roughness'], 0, 1, 0.3),
      };
    case 'river':
      return {
        ...base,
        kind,
        width: width(2),
        shallows: numberIn(raw['shallows'], 0, 10, 0.5),
        bank: bankOf(raw),
        bankWidth: numberIn(raw['bankWidth'], 0, 5, 0.4),
      };
    case 'lake':
      return {
        ...base,
        kind,
        shallows: numberIn(raw['shallows'], 0, 10, 1),
        bank: bankOf(raw),
        bankWidth: numberIn(raw['bankWidth'], 0, 5, 0.4),
        roughness: numberIn(raw['roughness'], 0, 1, 0.4),
      };
    case 'area':
      return {
        ...base,
        kind,
        material: materialOr(raw['material'], 'dirt'),
        edge: raw['edge'] === 'soft' ? 'soft' : 'ragged',
        edgeWidth: numberIn(raw['edgeWidth'], 0, 5, 0.5),
      };
    case 'boundary':
      return {
        ...base,
        kind,
        style:
          raw['style'] === 'fence' || raw['style'] === 'palisade' || raw['style'] === 'hedge'
            ? raw['style']
            : 'stone-wall',
        width: width(0.4),
        height: numberIn(raw['height'], 0, 3, 0.5),
      };
  }
}

/**
 * A new feature of a kind along points, with that kind's defaults: a curve smooth through the points, round for the
 * kinds that always are. Null when there are too few points for it.
 */
export function newFeature(
  kind: FeatureKind,
  points: CurvePoint[],
  id: string,
  seed: number,
  closed = alwaysClosed(kind),
): Feature | null {
  return usableFeature({ kind, id, seed, name: '', curve: { points, closed, mode: 'smooth' } }, 0);
}

/**
 * A design as kept (on the server, in this browser), each part usable: null when it is no design of this version;
 * otherwise what is wrong in it takes the default and features this page does not know, or too short, are left out.
 */
export function usableDesign(raw: unknown): BackgroundDesign | null {
  if (!isObject(raw) || raw['version'] !== DESIGN_VERSION) {
    return null;
  }
  const features: Feature[] = [];
  const ids = new Set<string>();
  for (const [index, item] of (Array.isArray(raw['features']) ? raw['features'] : [])
    .slice(0, MAX_FEATURES)
    .entries()) {
    const feature = usableFeature(item, index);
    if (feature) {
      while (ids.has(feature.id)) {
        feature.id += '+';
      }
      ids.add(feature.id);
      features.push(feature);
    }
  }
  return { version: DESIGN_VERSION, base: usableBase(raw['base']), features };
}
