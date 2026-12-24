/**
 * A worker that keeps the time for a page (see {@link steadyInterval}): told how many milliseconds, it answers each
 * time they have passed. Typed through a small interface of its own, so it needs no worker library of TypeScript's.
 */
const scope = globalThis as unknown as {
  onmessage: ((event: MessageEvent<number>) => void) | null;
  postMessage(message: unknown): void;
};
scope.onmessage = (event) => {
  setInterval(() => scope.postMessage(null), event.data);
};
