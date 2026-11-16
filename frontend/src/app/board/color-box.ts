/**
 * The color without its transparency: #rrggbb for #rrggbbaa, anything else as it is. Color boxes (the global
 * {@code .color-box} class) show it in their top right half.
 */
export function solidColor(color: string): string {
  return /^#[0-9a-fA-F]{8}$/.test(color) ? color.slice(0, 7) : color;
}
