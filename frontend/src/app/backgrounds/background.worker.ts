import { JobRenderer, RenderJob } from './render-job';

/**
 * A worker that renders bands of background designs (see {@link JobRenderer}), off the page's thread. Typed through a
 * small interface of its own, so it needs no worker library of TypeScript's.
 */
const scope = globalThis as unknown as {
  onmessage: ((event: MessageEvent<RenderJob>) => void) | null;
  postMessage(message: unknown, transfer: Transferable[]): void;
};
const renderer = new JobRenderer();
scope.onmessage = (event) => {
  const band = renderer.render(event.data);
  scope.postMessage(band, [band.pixels.buffer]);
};
