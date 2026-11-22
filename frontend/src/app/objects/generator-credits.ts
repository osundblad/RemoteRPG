import { Credit } from '../core/credits';

/**
 * The projects the object generator's objects are ported from, credited in the generator page's About dialog (their
 * licence notices are kept in the ported files, ez-tree/, gl-rock/ and voronoi.ts).
 */
export const GENERATOR_CREDITS: readonly Credit[] = [
  {
    name: 'EZ-Tree',
    url: 'https://github.com/dgreenheck/ez-tree',
    licence: 'MIT, © 2024 Daniel Greenheck',
    use:
      'How the trees grow, branch by branch, and its tree presets: ported to TypeScript and drawn from above, for ' +
      'the Lifelike trees and the EZ-Tree tab.',
  },
  {
    name: 'gl-rock',
    url: 'https://github.com/Erkaman/gl-rock',
    licence: 'MIT, Eric Arnebäck',
    use:
      'How the boulders are shaped (a sphere scraped flat at random spots, distorted by noise) and coloured (a noise ' +
      'palette with cracks): ported to TypeScript and drawn from above, for the Stones tab.',
  },
  {
    name: 'Material Maker',
    url: 'https://github.com/RodZill4/material-maker',
    licence:
      'MIT, © 2018-present Rodolphe Suescun and contributors; its Voronoi MIT, © 2013 Inigo Quilez',
    use:
      "Its Voronoi noise (after Inigo Quilez's): ported to TypeScript for the furniture's leather, its pebbled grain " +
      'and its creases.',
  },
];
