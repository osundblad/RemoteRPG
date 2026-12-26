import { describe, expect, it } from 'vitest';
import { ICONS } from './icons';

describe('ICONS', () => {
  it('draws each eye meaning differently: hidden from players, vision off, the Blind state', () => {
    const drawn = (['eye-off', 'vision-off', 'state-blind'] as const).map((name) =>
      JSON.stringify(ICONS[name]),
    );
    expect(new Set(drawn).size).toBe(3);
  });

  it("draws the wall tool as the Walls section's brick wall, smaller about the middle, its strokes as wide", () => {
    const section = ICONS.walls.paths ?? [];
    const tool = ICONS.wall.paths ?? [];
    expect(tool.map((p) => (typeof p === 'string' ? p : p.d))).toEqual(section);
    const scale = 15 / 18;
    for (const path of tool) {
      expect(path).toMatchObject({
        transform: `translate(2 2) scale(${scale})`,
        width: 2 / scale,
      });
    }
  });

  it("swings the open padlock's shackle out beside its body, past where the closed one's ends", () => {
    const [closedBody, closedShackle] = ICONS.lock.paths;
    const [openBody, openShackle] = ICONS['lock-open'].paths;
    expect(openBody).not.toBe(closedBody);
    // The closed shackle stands on the body with both legs; the open one's right leg hangs free, right of the body.
    expect(closedShackle).toBe('M7 11V7a5 5 0 0 1 10 0v4');
    expect(openShackle).toBe('M12 11V7a5 5 0 0 1 10 0v3');
  });

  it('draws the random tables apart from the dice', () => {
    expect(JSON.stringify(ICONS['random-tables'])).not.toBe(JSON.stringify(ICONS.dice));
  });

  it('has a close X, drawn apart from the trash can that deletes', () => {
    expect(ICONS.close.lines).toHaveLength(2);
    expect(JSON.stringify(ICONS.close)).not.toBe(JSON.stringify(ICONS.trash));
  });

  it('draws each kind of sheet component and each edit action apart', () => {
    const names = [
      'row-box',
      'column-box',
      'section',
      'stat',
      'text',
      'spacer',
      'divider',
      'heart',
      'sigma',
      'tag',
      'skills',
      'preset',
      'group',
      'ungroup',
      'duplicate',
      'sidebar-left',
      'sidebar-right',
    ] as const;
    expect(new Set(names.map((name) => JSON.stringify(ICONS[name]))).size).toBe(names.length);
  });

  it('draws the three ways of showing pictures apart', () => {
    const drawn = (['view-large', 'view-small', 'view-list'] as const).map((name) =>
      JSON.stringify(ICONS[name]),
    );
    expect(new Set(drawn).size).toBe(3);
  });
});
