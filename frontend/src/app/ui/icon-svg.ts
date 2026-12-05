import { IconDef, ICONS, IconName } from './icons';

const SVG = 'http://www.w3.org/2000/svg';

/** Whether {@code name} is one of the shared {@link ICONS}. */
export function isIconName(name: string): name is IconName {
  return Object.hasOwn(ICONS, name);
}

/**
 * One of the shared {@link ICONS} as an SVG element, drawn as the {@link Icon} component draws it, for HTML made outside
 * a component's template (a step-by-step guide's tools). It takes the color of the text around it and is
 * {@code aria-hidden}: whatever holds it says what it is.
 */
export function iconSvg(name: IconName, size = 18): SVGSVGElement {
  const def: IconDef = ICONS[name];
  const svg = element('svg', {
    viewBox: def.viewBox ?? '0 0 24 24',
    width: size,
    height: size,
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': 2,
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    'aria-hidden': 'true',
  });
  for (const p of def.paths ?? []) {
    const path = typeof p === 'string' ? { d: p } : p;
    svg.append(
      element('path', {
        d: path.d,
        stroke: path.stroke,
        fill: path.fill,
        'stroke-dasharray': path.dash,
        'stroke-width': path.width,
        'stroke-opacity': path.opacity,
        transform: path.transform,
      }),
    );
  }
  for (const c of def.circles ?? []) {
    svg.append(element('circle', { cx: c.cx, cy: c.cy, r: c.r, fill: c.fill }));
  }
  for (const l of def.lines ?? []) {
    svg.append(element('line', { x1: l.x1, y1: l.y1, x2: l.x2, y2: l.y2 }));
  }
  return svg;
}

/** An SVG element with the attributes that have a value, as the component's bindings leave out a null one. */
function element<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attributes: Record<string, string | number | undefined>,
): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(attributes)) {
    if (value !== undefined) {
      el.setAttribute(name, String(value));
    }
  }
  return el;
}
