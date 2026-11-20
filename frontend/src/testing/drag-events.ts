/** jsdom has no DataTransfer; this one keeps what is set, like a browser's does during one drag. */
export function dataTransfer(): DataTransfer {
  const store = new Map<string, string>();
  return {
    get types() {
      return [...store.keys()];
    },
    setData: (type: string, value: string) => store.set(type, value),
    getData: (type: string) => store.get(type) ?? '',
    effectAllowed: 'all',
    dropEffect: 'none',
  } as unknown as DataTransfer;
}

/**
 * A drag event of {@code type} (dragstart, dragover, drop, ...) that carries {@code data}, with the pointer at
 * {@code clientX} and {@code clientY}; a dragleave says where the pointer went in {@code relatedTarget}.
 */
export function dragEvent(
  type: string,
  data: DataTransfer,
  {
    clientX = 0,
    clientY = 0,
    relatedTarget = null,
  }: { clientX?: number; clientY?: number; relatedTarget?: EventTarget | null } = {},
): DragEvent {
  const event = new Event(type, { bubbles: true, cancelable: true }) as DragEvent;
  Object.defineProperty(event, 'dataTransfer', { value: data });
  Object.defineProperty(event, 'clientX', { value: clientX });
  Object.defineProperty(event, 'clientY', { value: clientY });
  Object.defineProperty(event, 'relatedTarget', { value: relatedTarget });
  return event;
}
