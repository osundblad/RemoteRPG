/**
 * Writes the statue parts drawn in parts.mjs as SVG files to public/statue-parts, where the object generator loads
 * them. Run from the frontend folder: node tools/statue-parts/build.mjs
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { PARTS } from './parts.mjs';
import { part } from './style.mjs';

const out = new URL('../../public/statue-parts/', import.meta.url);
mkdirSync(out, { recursive: true });
PARTS.forEach((p, i) => {
  writeFileSync(new URL(`${p.id}.svg`, out), part({ ...p, seed: 3 + i * 11 }));
});
console.log(`Wrote ${PARTS.length} parts to ${out.pathname}`);
