import { afterEach, describe, expect, it, vi } from 'vitest';
import { isArray, isRecord, readJson, readString, remove, write, writeJson } from './storage';

describe('storage', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
    sessionStorage.clear();
  });

  it('keeps text as it is, in the browser by default and in the tab when asked', () => {
    write('k', 'local text');
    write('k', 'tab text', 'session');
    expect(localStorage.getItem('k')).toBe('local text');
    expect(sessionStorage.getItem('k')).toBe('tab text');
    expect(readString('k')).toBe('local text');
    expect(readString('k', 'session')).toBe('tab text');
    expect(readString('missing')).toBeNull();
  });

  it('reads what was stored without the helpers, so what users kept before still loads', () => {
    localStorage.setItem('plain', 'true');
    localStorage.setItem('json', '{"a":[1,2]}');
    expect(readString('plain')).toBe('true');
    expect(readJson('json', isRecord, {})).toEqual({ a: [1, 2] });
  });

  it('keeps values as JSON', () => {
    writeJson('k', { a: 1 });
    writeJson('k', ['x'], 'session');
    expect(localStorage.getItem('k')).toBe('{"a":1}');
    expect(sessionStorage.getItem('k')).toBe('["x"]');
    expect(readJson('k', isArray, [], 'session')).toEqual(['x']);
  });

  describe('gives the fallback for JSON it cannot use', () => {
    const fallback = { fallback: true };
    it.each([
      ['nothing kept', null],
      ['not JSON', 'not json'],
      ['empty', ''],
      ['null', 'null'],
      ['an array', '[1]'],
      ['a number', '5'],
    ])('%s', (_, stored) => {
      if (stored !== null) {
        localStorage.setItem('k', stored);
      }
      expect(readJson('k', isRecord, fallback)).toBe(fallback);
    });
  });

  it('forgets a key', () => {
    write('k', 'v');
    write('k', 'v', 'session');
    remove('k');
    expect(readString('k')).toBeNull();
    expect(readString('k', 'session')).toBe('v');
    remove('k', 'session');
    expect(readString('k', 'session')).toBeNull();
  });

  it('works on without storage, e.g. in a private window or with the storage full', () => {
    const blocked = () => {
      throw new DOMException('blocked', 'SecurityError');
    };
    localStorage.setItem('k', '{"a":1}');
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(blocked);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(blocked);
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(blocked);

    expect(readString('k')).toBeNull();
    expect(readJson('k', isRecord, { none: true })).toEqual({ none: true });
    expect(() => write('k', 'v')).not.toThrow();
    expect(() => writeJson('k', { b: 2 }, 'session')).not.toThrow();
    expect(() => remove('k')).not.toThrow();
  });

  it('keeps nothing for a value that is not JSON', () => {
    const looped: Record<string, unknown> = {};
    looped['self'] = looped;
    expect(() => writeJson('k', looped)).not.toThrow();
    expect(readString('k')).toBeNull();
  });

  it('tells records from arrays and other values', () => {
    expect(isRecord({})).toBe(true);
    expect(isRecord([])).toBe(false);
    expect(isRecord(null)).toBe(false);
    expect(isRecord('x')).toBe(false);
    expect(isArray([])).toBe(true);
    expect(isArray({})).toBe(false);
  });
});
