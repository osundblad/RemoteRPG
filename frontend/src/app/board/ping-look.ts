/** A ping's whole life, the length of one ring's expansion and how far (screen pixels) the rings grow. */
export const PING_DURATION_MS = 2600;
export const PING_RING_MS = 900;
export const PING_RING_RADIUS = 38;
/** The radius of the dot in the middle of a ping, where its rings start (screen pixels). */
const PING_DOT_RADIUS = 6;
/** How long a moving ping takes to fade out at the end of its life. */
const PING_FADE_MS = 700;

/** One ring around a ping's dot: its radius (screen pixels) and opacity. */
export interface PingRing {
  radius: number;
  alpha: number;
}

/** How a ping looks at one moment of its life. */
export interface PingLook {
  /** The rings around the dot. */
  rings: PingRing[];
  /** The opacity of the dot, the name and the arrow: a moving ping fades out at the end. */
  fade: number;
  /** How bright the arrow at the window edge is (for a ping outside the view): it pulses while the ping moves. */
  pulse: number;
}

/**
 * How a ping looks {@code age} milliseconds after it started. A moving ping sends three rings out from its dot one
 * after another, its arrow pulses and it fades out at the end. A {@code still} one (the viewer asked for less motion)
 * is a single ring that stays as it is for the ping's whole life, so it needs no frame after the first.
 */
export function pingLook(age: number, still: boolean): PingLook {
  if (still) {
    return {
      rings: [{ radius: PING_DOT_RADIUS + PING_RING_RADIUS / 2, alpha: 1 }],
      fade: 1,
      pulse: 1,
    };
  }
  const fade = Math.max(0, Math.min(1, (PING_DURATION_MS - age) / PING_FADE_MS));
  const rings: PingRing[] = [];
  for (let i = 0; i < 3; i++) {
    const t = age - (i * PING_RING_MS) / 3;
    if (t >= 0) {
      const phase = (t % PING_RING_MS) / PING_RING_MS;
      rings.push({ radius: PING_DOT_RADIUS + phase * PING_RING_RADIUS, alpha: (1 - phase) * fade });
    }
  }
  return { rings, fade, pulse: 0.65 + 0.35 * Math.sin(age / 140) };
}

/** Whether the viewer asked for less motion (the system setting), so pings stand still. */
export function prefersReducedMotion(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}
