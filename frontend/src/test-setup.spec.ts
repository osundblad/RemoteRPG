import { describe, expect, it } from 'vitest';

// The tests in a file run in order, so the second sees what the first left unless test-setup.ts empties storage.
describe('test setup', () => {
  it('leaves something in storage', () => {
    localStorage.setItem('rrpg.settings', JSON.stringify({ shortcuts: { center: 'x' } }));
    sessionStorage.setItem('rrpg.leftover', '1');
    expect(localStorage.length).toBeGreaterThan(0);
  });

  it('starts the next test with empty storage', () => {
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
  });

  it('leaves the screen to the tests that are about it', () => {
    expect(typeof matchMedia).toBe('undefined');
  });

  it('lets a made-up pointer be captured', () => {
    expect(() => document.createElement('div').setPointerCapture(7)).not.toThrow();
  });
});
