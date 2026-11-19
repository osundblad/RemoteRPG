/**
 * The look shared by all statue parts, carved stone rather than ink: each shape stands out by the soft shadow it casts
 * to the bottom right and by the light catching its top-left edge, with only a thin slate line at its edge; the stone
 * has a fine grain and a coarser mottling; hollows are shaded blue-grey, carved grooves have a dark depth and a lit lip. Parts are drawn in grey: the statue generator tints them to their material.
 */

/** The darkest line: a deep slate, never black. */
const INK = '#2a333e';
/** The shadow a shape casts on what lies under it. */
const SHADOW = '#1f2833';

/** A deterministic small wobble of every number in a path, so lines look drawn by hand. */
function wobble(d, seed, amount) {
  let state = (seed * 9301 + 49297) % 233280;
  const rand = () => (state = (state * 9301 + 49297) % 233280) / 233280;
  return d.replace(/-?\d+(\.\d+)?/g, (n) =>
    (parseFloat(n) + (rand() - 0.5) * 2 * amount).toFixed(1),
  );
}

/** A grey of lightness t (0 black, 1 white), a touch cool. */
function grey(t) {
  const v = Math.round(255 * t);
  return `rgb(${v},${v},${Math.min(255, v + 3)})`;
}

const list = (value) => [].concat(value ?? []);

/**
 * The SVG of a part {@code width} by {@code height} units: its shapes from back to front. A shape is
 * {@code { d, tone, shade, light, grooves, lines, dots, steady }}:
 * - d: its outline; tone: its lightness (0.8 by default)
 * - shade, light: paths washed darker or lighter, inside the outline
 * - grooves: carved lines; lines: fine ink lines; hatch: faint strokes (fur, hair, scales); dots: rivets and
 *   studs as [cx, cy, r]
 * - steady: no wobble, for straight blades and shafts
 * - evenodd: a shape with holes (a ring), filled by the even-odd rule
 * - thin: lighter ink, for small shapes (claws, spikes) that heavy ink would blacken
 * The statue generator draws the shadow on the ground under the whole statue, so a part has none unless asked for
 * (halo), as a part used on its own elsewhere might want.
 */
export function part({ id, width, height, shapes: raw, halo = false, seed = 3 }) {
  const shapes = raw.map((s, i) => ({
    ...s,
    d: wobble(s.d, seed + i, s.steady ? 0.12 : 0.45),
    grooves: list(s.grooves).map((g, k) => wobble(g, seed + i * 31 + k, s.steady ? 0.12 : 0.5)),
    lines: list(s.lines).map((g, k) => wobble(g, seed + i * 37 + k, 0.35)),
    hatch: list(s.hatch),
  }));
  const span = Math.max(width, height);
  const defs = [
    `<filter id="${id}-wash" filterUnits="userSpaceOnUse" x="${-span * 0.1}" y="${-span * 0.1}" width="${width + span * 0.2}" height="${height + span * 0.2}"><feGaussianBlur stdDeviation="${Math.max(1.3, span * 0.016).toFixed(2)}"/></filter>`,
    `<filter id="${id}-groove" filterUnits="userSpaceOnUse" x="${-span * 0.1}" y="${-span * 0.1}" width="${width + span * 0.2}" height="${height + span * 0.2}"><feGaussianBlur stdDeviation="0.7"/></filter>`,
    `<filter id="${id}-ground" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="${(span * 0.03).toFixed(2)}"/></filter>`,
    `<filter id="${id}-mottle" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="${(6 / span).toFixed(3)}" numOctaves="3" seed="${seed + 13}"/><feColorMatrix values="0 0 0 0 0.35  0 0 0 0 0.37  0 0 0 0 0.4  0 0 0 1.4 -0.45"/></filter>`,
    `<filter id="${id}-grain" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="0.35" numOctaves="3" seed="${seed + 7}"/><feColorMatrix values="0 0 0 0 0.5  0 0 0 0 0.5  0 0 0 0 0.5  0 0 0 0.9 -0.35"/></filter>`,
  ];
  const body = [];
  if (halo) {
    // The wash on the ground around the part, falling to the bottom right.
    body.push(
      `<g filter="url(#${id}-ground)" opacity="0.45" transform="translate(${(span * 0.02).toFixed(1)} ${(span * 0.03).toFixed(1)})">` +
        shapes
          .map(
            (s) =>
              `<path d="${s.d}" fill="#4f6580" stroke="#4f6580" stroke-width="${(span * 0.04).toFixed(1)}"/>`,
          )
          .join('') +
        `</g>`,
    );
  }
  shapes.forEach((s, i) => {
    const clip = `${id}-clip${i}`;
    const rule = s.evenodd ? ' fill-rule="evenodd" clip-rule="evenodd"' : '';
    defs.push(`<clipPath id="${clip}"><path d="${s.d}"${rule}/></clipPath>`);
    // No black ink: the shape stands out by the soft shadow it casts to the bottom right on what lies under it.
    const cast = s.thin ? 'translate(0.5 0.6)' : 'translate(1.3 1.6)';
    body.push(
      `<path d="${s.d}"${rule} fill="${SHADOW}" opacity="0.5" transform="${cast}" filter="url(#${id}-groove)"/>`,
    );
    body.push(`<path d="${s.d}"${rule} fill="${grey(s.tone ?? 0.8)}"/>`);
    body.push(`<g clip-path="url(#${clip})">`);
    if (!s.thin) {
      // The stone: a fine grain, and a coarser mottling over it.
      body.push(
        `<rect width="${width}" height="${height}" filter="url(#${id}-grain)" opacity="0.3"/>`,
      );
      body.push(
        `<rect width="${width}" height="${height}" filter="url(#${id}-mottle)" opacity="0.28"/>`,
      );
    }
    for (const d of list(s.shade)) {
      body.push(`<path d="${d}" fill="#4d5d70" opacity="0.6" filter="url(#${id}-wash)"/>`);
    }
    for (const d of list(s.light)) {
      body.push(`<path d="${d}" fill="#ffffff" opacity="0.55" filter="url(#${id}-wash)"/>`);
    }
    if (!s.thin) {
      // The form turning away from the light: dark inside its bottom-right edge, lit inside its top-left one.
      body.push(
        `<path d="${s.d}" fill="none" stroke="#3d4b5c" stroke-width="5" opacity="0.45" transform="translate(-1.5 -2)" filter="url(#${id}-wash)"/>`,
      );
      body.push(
        `<path d="${s.d}" fill="none" stroke="#ffffff" stroke-width="2.6" opacity="0.5" transform="translate(1.3 1.5)" filter="url(#${id}-groove)"/>`,
      );
    }
    for (const d of s.grooves) {
      // Carved: a dark, soft groove with a lit lip above it and a fine line in its depth.
      body.push(
        `<path d="${d}" fill="none" stroke="${SHADOW}" stroke-width="2.4" opacity="0.45" stroke-linecap="round" transform="translate(0.6 0.8)" filter="url(#${id}-groove)"/>`,
      );
      body.push(
        `<path d="${d}" fill="none" stroke="#ffffff" stroke-width="1.2" opacity="0.4" stroke-linecap="round" transform="translate(-0.9 -1)" filter="url(#${id}-groove)"/>`,
      );
      body.push(
        `<path d="${d}" fill="none" stroke="${INK}" stroke-width="0.7" stroke-linecap="round" opacity="0.5"/>`,
      );
    }
    if (s.hatch.length) {
      body.push(
        `<path d="${s.hatch.join(' ')}" fill="none" stroke="${INK}" stroke-width="0.6" stroke-linecap="round" opacity="0.25"/>`,
      );
    }
    for (const d of s.lines) {
      body.push(
        `<path d="${d}" fill="none" stroke="${INK}" stroke-width="0.9" stroke-linecap="round" opacity="0.6"/>`,
      );
    }
    for (const [cx, cy, r] of s.dots ?? []) {
      body.push(
        `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${grey(0.9)}" stroke="${INK}" stroke-width="0.7" stroke-opacity="0.6"/>`,
      );
    }
    body.push(`</g>`);
    // A thin, soft outline where the edge needs it, never black.
    body.push(
      `<path d="${s.d}"${rule} fill="none" stroke="${INK}" stroke-width="${s.thin ? 0.6 : 0.9}" stroke-opacity="0.55" stroke-linejoin="round"/>`,
    );
  });
  // Drawn at twice its size in units, so browsers that rasterise SVG images at their own size keep it sharp.
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width * 2}" height="${height * 2}">` +
    `<defs>${defs.join('')}</defs>${body.join('')}</svg>\n`
  );
}

/** An egg shape around (cx, cy), rx by ry, with the shading of a dome lit from the top left. */
export function dome(cx, cy, rx, ry, tone, extra = {}) {
  return {
    d:
      `M${cx - rx} ${cy} C${cx - rx} ${cy - ry * 0.75} ${cx - rx * 0.55} ${cy - ry} ${cx} ${cy - ry} ` +
      `C${cx + rx * 0.55} ${cy - ry} ${cx + rx} ${cy - ry * 0.75} ${cx + rx} ${cy} ` +
      `C${cx + rx} ${cy + ry * 0.7} ${cx + rx * 0.55} ${cy + ry} ${cx} ${cy + ry} ` +
      `C${cx - rx * 0.55} ${cy + ry} ${cx - rx} ${cy + ry * 0.7} ${cx - rx} ${cy} Z`,
    tone,
    shade:
      `M${cx + rx * 0.1} ${cy - ry} C${cx + rx * 1.2} ${cy - ry * 0.6} ${cx + rx * 1.1} ${cy + ry * 1.1} ${cx - rx * 0.3} ${cy + ry} ` +
      `C${cx + rx * 0.5} ${cy + ry * 0.2} ${cx + rx * 0.5} ${cy - ry * 0.4} ${cx + rx * 0.1} ${cy - ry} Z`,
    light:
      `M${cx - rx * 0.8} ${cy - ry * 0.2} C${cx - rx * 0.7} ${cy - ry * 0.8} ${cx - rx * 0.2} ${cy - ry * 0.9} ${cx} ${cy - ry * 0.85} ` +
      `L${cx - rx * 0.4} ${cy - ry * 0.2} Z`,
    ...extra,
  };
}
