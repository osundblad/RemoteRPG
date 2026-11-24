/**
 * For tests: a stand-in for a canvas's 2D context (jsdom has none) that records every drawing call, so a generator's
 * drawing can be checked to run, to be the same for the same seed, and to stay on the canvas.
 */
export interface RecordingContext {
  ctx: CanvasRenderingContext2D;
  /** Every call: its name and arguments. */
  calls: { name: string; args: unknown[] }[];
}

/** A gradient that keeps its color stops, so two drawings compare by what they use. */
class RecordedGradient {
  readonly stops: [number, string][] = [];

  addColorStop(offset: number, color: string): void {
    this.stops.push([offset, color]);
  }
}

export function recordingContext(width: number, height: number): RecordingContext {
  const calls: { name: string; args: unknown[] }[] = [];
  const state: Record<string | symbol, unknown> = {
    canvas: { width, height },
  };
  const ctx = new Proxy(state, {
    get(target, key) {
      if (key in target) {
        return target[key];
      }
      return (...args: unknown[]) => {
        calls.push({ name: String(key), args });
        if (key === 'createRadialGradient' || key === 'createLinearGradient') {
          return new RecordedGradient();
        }
        if (key === 'createImageData') {
          const [w, h] = args as [number, number];
          return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) };
        }
        return undefined;
      };
    },
    set(target, key, value) {
      target[key] = value;
      calls.push({ name: `set ${String(key)}`, args: [value] });
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
  return { ctx, calls };
}

/** The x and y coordinates the recorded path calls go to, to check they stay within bounds. */
export function pathPoints(calls: RecordingContext['calls']): { x: number; y: number }[] {
  const points: { x: number; y: number }[] = [];
  for (const { name, args } of calls) {
    const n = args as number[];
    if (name === 'moveTo' || name === 'lineTo') {
      points.push({ x: n[0], y: n[1] });
    } else if (name === 'quadraticCurveTo') {
      points.push({ x: n[2], y: n[3] });
    }
  }
  return points;
}

/** A 2D transform as the canvas has it: x' = a x + c y + e, y' = b x + d y + f. */
interface Transform {
  a: number;
  b: number;
  c: number;
  d: number;
  e: number;
  f: number;
}

/**
 * Where the recorded paths go on the canvas itself, moved, turned and scaled as they are drawn, with the rims of the
 * shapes in them (rectangles, circles, ellipses); without what is drawn clipped, which shows no further than its clip.
 */
export function placedPoints(calls: RecordingContext['calls']): { x: number; y: number }[] {
  const points: { x: number; y: number }[] = [];
  let at: Transform & { clipped: boolean } = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0, clipped: false };
  const stack: (typeof at)[] = [];
  const then = (t: Transform) => {
    const { a, b, c, d, e, f } = at;
    at = {
      ...at,
      a: a * t.a + c * t.b,
      b: b * t.a + d * t.b,
      c: a * t.c + c * t.d,
      d: b * t.c + d * t.d,
      e: a * t.e + c * t.f + e,
      f: b * t.e + d * t.f + f,
    };
  };
  const add = (x: number, y: number) => {
    if (!at.clipped) {
      points.push({ x: at.a * x + at.c * y + at.e, y: at.b * x + at.d * y + at.f });
    }
  };
  for (const { name, args } of calls) {
    const n = args as number[];
    switch (name) {
      case 'save':
        stack.push(at);
        break;
      case 'restore':
        at = stack.pop() ?? at;
        break;
      case 'translate':
        then({ a: 1, b: 0, c: 0, d: 1, e: n[0], f: n[1] });
        break;
      case 'rotate': {
        const [cos, sin] = [Math.cos(n[0]), Math.sin(n[0])];
        then({ a: cos, b: sin, c: -sin, d: cos, e: 0, f: 0 });
        break;
      }
      case 'scale':
        then({ a: n[0], b: 0, c: 0, d: n[1], e: 0, f: 0 });
        break;
      case 'clip':
        at = { ...at, clipped: true };
        break;
      case 'moveTo':
      case 'lineTo':
        add(n[0], n[1]);
        break;
      case 'quadraticCurveTo':
        add(n[2], n[3]);
        break;
      case 'rect':
      case 'roundRect':
        for (const [x, y] of [
          [n[0], n[1]],
          [n[0] + n[2], n[1]],
          [n[0], n[1] + n[3]],
          [n[0] + n[2], n[1] + n[3]],
        ]) {
          add(x, y);
        }
        break;
      case 'arc':
      case 'ellipse': {
        const [rx, ry, turn] = name === 'arc' ? [n[2], n[2], 0] : [n[2], n[3], n[4]];
        for (let i = 0; i < 24; i++) {
          const t = (i / 24) * Math.PI * 2;
          const [x, y] = [Math.cos(t) * rx, Math.sin(t) * ry];
          add(
            n[0] + x * Math.cos(turn) - y * Math.sin(turn),
            n[1] + x * Math.sin(turn) + y * Math.cos(turn),
          );
        }
        break;
      }
    }
  }
  return points;
}
