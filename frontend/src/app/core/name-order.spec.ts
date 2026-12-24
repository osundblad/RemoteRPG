import { NAME_ORDER, NUMBERED_ORDER } from './name-order';

describe('name orders', () => {
  const labels = [
    'Orc 10',
    'Orc 2',
    'orc 3',
    'Älva',
    'Alva',
    'Zed',
    'alva',
    'Orc',
    '10 goblins',
    '9 goblins',
    'Örn 1',
    '',
    ' Orc 1',
    'Orc 02',
    'Åsa',
  ];

  it('orders numbered labels as localeCompare with numbers by value does', () => {
    const asked = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true });

    expect([...labels].sort(NUMBERED_ORDER.compare)).toEqual([...labels].sort(asked));
    for (const a of labels) {
      for (const b of labels) {
        expect(Math.sign(NUMBERED_ORDER.compare(a, b))).toBe(Math.sign(asked(a, b)));
      }
    }
  });

  it('puts Orc 2 before Orc 10 in both orders, and ignores case only by name', () => {
    expect(NUMBERED_ORDER.compare('Orc 2', 'Orc 10')).toBeLessThan(0);
    expect(NAME_ORDER.compare('Orc 2', 'Orc 10')).toBeLessThan(0);
    expect(NAME_ORDER.compare('orc', 'Orc')).toBe(0);
    expect(NUMBERED_ORDER.compare('orc', 'Orc')).not.toBe(0);
  });

  it('compares without making a collator for each pair', () => {
    const made = vi.spyOn(Intl, 'Collator');
    try {
      [...labels].sort(NUMBERED_ORDER.compare);

      expect(made).not.toHaveBeenCalled();
    } finally {
      made.mockRestore();
    }
  });
});
