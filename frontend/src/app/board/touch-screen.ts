/** Whether this is a touch screen (a tablet or phone), where the hints speak of fingers rather than the mouse and keys. */
export function isTouchScreen(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
}
