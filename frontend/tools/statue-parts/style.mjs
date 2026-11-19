/**
 * The look shared by all statue parts: hand-inked outlines, heavier on the shadow side; a faint stone grain; soft
 * blue-grey shadows to the bottom right and pale highlights to the top left; carved grooves; and a blue-grey wash on
 * the ground under the part. Parts are drawn in grey: the statue generator tints them to their material.
 */

const INK = '#22272d';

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
    grooves: list(s.grooves).map((g, k) => wobble(g, seed + i * 31 + k, 0.5)),
    lines: list(s.lines).map((g, k) => wobble(g, seed + i * 37 + k, 0.35)),
    hatch: list(s.hatch),
  }));
  const span = Math.max(width, height);
  const defs = [
    `<filter id="${id}-wash" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="${(span * 0.018).toFixed(2)}"/></filter>`,
    `<filter id="${id}-groove" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="0.7"/></filter>`,
    `<filter id="${id}-ground" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="${(span * 0.03).toFixed(2)}"/></filter>`,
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
    // Heavy ink on the shadow side: the outline shifted to the bottom right, under the fill.
    body.push(
      `<path d="${s.d}"${rule} fill="${INK}" stroke="${INK}" stroke-width="2.4" stroke-linejoin="round" transform="translate(0.9 1.1)"/>`,
    );
    body.push(`<path d="${s.d}"${rule} fill="${grey(s.tone ?? 0.8)}"/>`);
    body.push(`<g clip-path="url(#${clip})">`);
    body.push(
      `<rect width="${width}" height="${height}" filter="url(#${id}-grain)" opacity="0.35"/>`,
    );
    for (const d of list(s.shade)) {
      body.push(`<path d="${d}" fill="#566a82" opacity="0.6" filter="url(#${id}-wash)"/>`);
    }
    for (const d of list(s.light)) {
      body.push(`<path d="${d}" fill="#ffffff" opacity="0.55" filter="url(#${id}-wash)"/>`);
    }
    // A dark rim inside the bottom-right edge: the form turning away from the light.
    body.push(
      `<path d="${s.d}" fill="none" stroke="#566a82" stroke-width="5" opacity="0.35" transform="translate(-1.5 -2)" filter="url(#${id}-wash)"/>`,
    );
    for (const d of s.grooves) {
      body.push(
        `<path d="${d}" fill="none" stroke="#3d4c5e" stroke-width="2.6" opacity="0.25" stroke-linecap="round" transform="translate(0.9 1.1)" filter="url(#${id}-groove)"/>`,
      );
      body.push(
        `<path d="${d}" fill="none" stroke="${INK}" stroke-width="1.15" stroke-linecap="round" opacity="0.9"/>`,
      );
    }
    if (s.hatch.length) {
      body.push(
        `<path d="${s.hatch.join(' ')}" fill="none" stroke="${INK}" stroke-width="0.7" stroke-linecap="round" opacity="0.32"/>`,
      );
    }
    for (const d of s.lines) {
      body.push(
        `<path d="${d}" fill="none" stroke="${INK}" stroke-width="1" stroke-linecap="round" opacity="0.85"/>`,
      );
    }
    for (const [cx, cy, r] of s.dots ?? []) {
      body.push(
        `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${grey(0.9)}" stroke="${INK}" stroke-width="0.9"/>`,
      );
    }
    body.push(`</g>`);
    body.push(
      `<path d="${s.d}" fill="none" stroke="${INK}" stroke-width="1.7" stroke-linejoin="round"/>`,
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
