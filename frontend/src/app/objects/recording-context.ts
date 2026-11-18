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
