import { afterEach, beforeEach } from 'vitest';

/**
 * What the board logs, and carries on from, when a picture fails to load, which in jsdom they all do: it has no
 * `createImageBitmap` (floor textures) and its images no `decode` (the icons drawn on tokens and objects).
 */
export const JSDOM_PICTURE_ERRORS = [
  'Could not load a floor texture',
  'Could not draw a state icon',
  'Could not draw the lock icon',
] as const;

/**
 * Keeps the console errors a spec file expects out of the test output, so that a stack trace there means something is
 * wrong: each error whose message is one of {@code messages}; any other is shown as ever. Called at the top of a spec
 * file, around each of its tests. A plain function in place of `console.error` rather than a spy, which a spec's own
 * `vi.restoreAllMocks()` would take away after its first test.
 */
export function hideExpectedErrors(messages: readonly string[]): void {
  let shown: typeof console.error;
  beforeEach(() => {
    shown = console.error;
    console.error = (...args: unknown[]) => {
      if (!messages.includes(args[0] as string)) {
        shown.apply(console, args);
      }
    };
  });
  afterEach(() => {
    console.error = shown;
  });
}
