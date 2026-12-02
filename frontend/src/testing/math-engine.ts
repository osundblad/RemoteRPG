import { fnv1a, hex } from './checksum';

/** The Math functions checked, each given arguments in its domain. */
const MATH: readonly ((a: number, b: number) => number)[] = [
  Math.sin,
  Math.cos,
  Math.tan,
  Math.atan,
  Math.atan2,
  (a) => Math.asin(Math.sin(a)),
  (a) => Math.acos(Math.cos(a)),
  (a) => Math.exp(a / 4),
  (a) => Math.expm1(a / 4),
  (a) => Math.log(Math.abs(a) + 0.001),
  (a) => Math.log2(Math.abs(a) + 0.001),
  (a) => Math.log10(Math.abs(a) + 0.001),
  (a) => Math.log1p(Math.abs(a)),
  (a, b) => Math.pow(Math.abs(a) + 0.001, b * 3),
  (a, b) => (Math.abs(b) + 0.001) ** (a / 8),
  Math.cbrt,
  Math.hypot,
  (a) => Math.sinh(a / 4),
  (a) => Math.cosh(a / 4),
  Math.tanh,
  Math.asinh,
  (a) => Math.acosh(1 + Math.abs(a)),
  (a) => Math.atanh(Math.tanh(a)),
];

/**
 * For tests: a checksum of what this JavaScript engine's Math functions give for fixed arguments, as eight hex digits.
 * Engines differ in the last bits of pow, log, atan2, tan and others: Node 25 and 26 do, and so do Node 26's builds for
 * different systems. A picture drawn with them can then differ wherever a value falls just either side of a threshold,
 * so pictures pinned by checksum (see goldens.spec.ts) hold for the engine they were made with only.
 */
export function mathEngineChecksum(): string {
  const values = new Float64Array(4096 * 2 * MATH.length);
  let at = 0;
  for (let i = 0; i < 4096; i++) {
    // Arguments spread over the ranges the generators use, the same on every engine (no Math in making them).
    const x = ((i * 7919) % 4096) / 64 - 32;
    const y = ((i * 104729) % 4096) / 4096 + 0.001;
    for (const f of MATH) {
      values[at++] = f(x, y);
      values[at++] = f(y, x);
    }
  }
  return hex(fnv1a(new Uint8Array(values.buffer)));
}
