import { describe, expect, it } from 'vitest';
import { leaveOutUnknown, leftOut } from './left-out';

describe('leftOut', () => {
  it('names what is left out in order, beginning with the names given', () => {
    const list = leftOut(['size 9', 'hp']);
    expect(list.push('Whip on', 'Axe type')).toBe(4);
    expect(list).toEqual(['size 9', 'hp', 'Whip on', 'Axe type']);
  });

  it('cuts long names as they come', () => {
    const list = leftOut(['a'.repeat(300)]);
    list.push('b'.repeat(300));
    expect(list).toEqual([`${'a'.repeat(197)}...`, `${'b'.repeat(197)}...`]);
  });

  it('names the first thousand, and says when there are more', () => {
    const list = leftOut(Array(999).fill('a'));
    list.push('b');
    expect(list).toHaveLength(1000);
    expect(list.at(-1)).toBe('b');
    list.push('c');
    list.push('d', 'e');
    expect(list).toHaveLength(1001);
    expect(list.slice(-2)).toEqual(['b', '...']);
    expect(leftOut(Array(200_000).fill('a'))).toHaveLength(1001);
  });

  it('makes ordinary lists of its names', () => {
    const list = leftOut(['a']);
    const mapped = list.map((name) => name.repeat(300));
    mapped.push('b'.repeat(300));
    expect(mapped.map((name) => name.length)).toEqual([300, 300]);
  });
});

describe('leaveOutUnknown', () => {
  it('names the unknown keys in order, after what they belong to', () => {
    const ignored = leftOut(['hp']);
    leaveOutUnknown(ignored, { on: 1, value: 2, off: 3 }, ['value'], 'Sneak');
    expect(ignored).toEqual(['hp', 'Sneak on', 'Sneak off']);
  });

  it('adds them one at a time, each after a name no longer than a message shows', () => {
    const added: string[][] = [];
    const ignored: string[] = [];
    ignored.push = (...names) => added.push(names);
    leaveOutUnknown(ignored, { a: 1, b: 2 }, [], 'n'.repeat(5000));
    expect(added.map((names) => names.length)).toEqual([1, 1]);
    expect(added.map(([name]) => name.length)).toEqual([102, 102]);
  });
});
