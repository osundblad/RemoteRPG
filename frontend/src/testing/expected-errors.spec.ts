import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { hideExpectedErrors } from './expected-errors';

describe('hideExpectedErrors', () => {
  // Stands in for the console the errors would be shown on, put in place before the hidden ones are taken out of it.
  const original = console.error;
  const shown = vi.fn();
  beforeEach(() => {
    console.error = shown;
  });
  afterEach(() => {
    console.error = original;
  });
  hideExpectedErrors(['Could not load it']);

  it('hides the errors expected and shows any other, as it was logged', () => {
    const failure = new Error('no such thing');

    console.error('Could not load it', failure);
    console.error('Could not load it either', failure);
    console.error(failure);

    expect(shown.mock.calls).toEqual([['Could not load it either', failure], [failure]]);
  });

  it('keeps hiding them once a test’s own spy on the console is taken away, and gives the console back after', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.restoreAllMocks();

    console.error('Could not load it');
    expect(shown).not.toHaveBeenCalledWith('Could not load it');
  });

  afterAll(() => {
    expect(console.error).toBe(original);
  });
});
