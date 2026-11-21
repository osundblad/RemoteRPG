/**
 * For tests of the Pixi board: jsdom has no 2D canvas, which Pixi measures text with, so a canvas here gets a stand-in
 * context that measures text roughly (7 pixels a letter, 12 high) and draws nothing. Call once before the first Pixi
 * text is made; the scene can then be built and checked as objects, without a renderer.
 */
export function installPixiCanvas(): void {
  const context = new Proxy(
    {
      measureText: (text: string) => ({
        width: text.length * 7,
        actualBoundingBoxAscent: 9,
        actualBoundingBoxDescent: 3,
        actualBoundingBoxLeft: 0,
        actualBoundingBoxRight: text.length * 7,
        fontBoundingBoxAscent: 9,
        fontBoundingBoxDescent: 3,
      }),
      getImageData: (_x: number, _y: number, w: number, h: number) => ({
        data: new Uint8ClampedArray(Math.max(1, w * h * 4)),
        width: w,
        height: h,
      }),
      createImageData: (w: number, h: number) => ({
        data: new Uint8ClampedArray(Math.max(1, w * h * 4)),
        width: w,
        height: h,
      }),
      createLinearGradient: () => ({ addColorStop: () => undefined }),
      createPattern: () => ({}),
    } as Record<string | symbol, unknown>,
    {
      get: (target, key) => (key in target ? target[key] : () => undefined),
      set: (target, key, value) => {
        target[key] = value;
        return true;
      },
    },
  );
  // Pixi checks what it is given against the browser's class, which jsdom does not have either.
  const globals = globalThis as Record<string, unknown>;
  if (!globals['CanvasRenderingContext2D']) {
    globals['CanvasRenderingContext2D'] = class CanvasRenderingContext2D {};
  }
  HTMLCanvasElement.prototype.getContext = function getContext() {
    return context;
  } as unknown as HTMLCanvasElement['getContext'];
}
