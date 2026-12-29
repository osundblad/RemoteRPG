import { signal } from '@angular/core';
import { afterEach, describe, expect, it } from 'vitest';
import { SectionDock } from './section-dock';

type Section = 'Play' | 'Draw' | 'Walls' | 'Notes';

const keys = { section: 'test.section', order: 'test.order', pinned: 'test.pinned' };

/** A dock with Play pinnable and the fallback, and Walls only while {@code gm} is true. */
function makeDock(gm = signal(true)) {
  const made = new SectionDock<Section>({
    names: ['Play', 'Draw', 'Walls', 'Notes'],
    available: () => ['Play', 'Draw', ...(gm() ? (['Walls'] as const) : []), 'Notes'],
    fallback: 'Play',
    pinnable: 'Play',
    keys,
  });
  return { dock: made, gm };
}

/** A dock in a browser that unpinned Play. */
function unpinned() {
  localStorage.setItem(keys.pinned, 'false');
  return makeDock();
}

/** A dock in a browser that pinned Play. */
function pinned() {
  localStorage.setItem(keys.pinned, 'true');
  return makeDock();
}

describe('SectionDock', () => {
  afterEach(() => localStorage.clear());

  it('shows the first section there is while neither the one picked nor the fallback is there', () => {
    localStorage.setItem(keys.pinned, 'false');
    const travel = signal(false);
    const dock = new SectionDock<Section>({
      names: ['Play', 'Draw', 'Walls', 'Notes'],
      available: () => (travel() ? ['Walls', 'Notes'] : ['Play', 'Draw']),
      fallback: 'Play',
      pinnable: 'Play',
      keys,
    });
    dock.pick('Draw');
    travel.set(true);
    expect(dock.shown()).toBe('Walls');
    travel.set(false);
    expect(dock.shown()).toBe('Draw');
  });

  describe('where another section stands in for the pinnable one', () => {
    function onTravelMap(there: Section[] = ['Notes', 'Walls']) {
      const travel = signal(true);
      const dock = new SectionDock<Section>({
        names: ['Play', 'Draw', 'Walls', 'Notes'],
        available: () => (travel() ? there : ['Play', 'Draw', 'Notes']),
        fallback: 'Play',
        pinnable: 'Play',
        instead: 'Walls',
        keys: { ...keys, sectionInstead: 'test.instead' },
      });
      return { dock, travel };
    }

    it('shows it by itself, though the pinnable one was alone in the panel', () => {
      localStorage.setItem(keys.pinned, 'true');
      localStorage.setItem(keys.section, '');
      const { dock, travel } = onTravelMap();
      expect(dock.shown()).toBe('Walls');
      expect(dock.pinned()).toBe(false);
      travel.set(false);
      expect(dock.shown()).toBeNull();
      expect(dock.pinned()).toBe(true);
      expect(dock.open()).toBe(true);
    });

    it('has one place with it among the icons, first until either is dragged', () => {
      const { dock, travel } = onTravelMap(['Walls', 'Draw', 'Notes']);
      expect(dock.sections()).toEqual(['Walls', 'Draw', 'Notes']);
      dock.move('Walls', 'Notes', true);
      expect(dock.sections()).toEqual(['Draw', 'Notes', 'Walls']);
      travel.set(false);
      expect(dock.sections()).toEqual(['Draw', 'Notes', 'Play']);
      dock.move('Play', 'Draw', false);
      travel.set(true);
      expect(dock.sections()).toEqual(['Walls', 'Draw', 'Notes']);
    });

    it.each([
      ['on an ordinary map', ['Play', 'Notes', 'Draw'], ['Walls', 'Notes', 'Draw']],
      ['on a travel map', ['Notes', 'Walls'], ['Notes', 'Walls', 'Draw']],
      ['with both apart', ['Play', 'Notes', 'Draw', 'Walls'], ['Walls', 'Notes', 'Draw']],
    ])('reads an order saved %s before they had one place', (_, saved, shown) => {
      localStorage.setItem(keys.order, JSON.stringify(saved));
      const { dock } = onTravelMap(['Walls', 'Draw', 'Notes']);
      expect(dock.sections()).toEqual(shown);
    });

    it('can be hidden there, and remembers what is picked there on its own', () => {
      const { dock, travel } = onTravelMap();
      dock.pick('Walls');
      expect(dock.open()).toBe(false);
      dock.pick('Notes');
      travel.set(false);
      expect(dock.shown()).toBeNull(); // Play, pinned as it is from the start
      dock.pick('Draw');
      travel.set(true);
      expect(dock.shown()).toBe('Notes');
      expect(onTravelMap().dock.shown()).toBe('Notes');
    });

    it('brings back no section that the map shown now does not have', () => {
      const { dock, travel } = onTravelMap();
      dock.hide();
      travel.set(false);
      dock.unhide();
      expect(dock.shown()).not.toBe('Walls');
    });
  });

  describe('picking', () => {
    it('shows the fallback at first, the section of an icon picked, and nothing when the shown one is picked', () => {
      const { dock } = unpinned();
      expect(dock.shown()).toBe('Play');
      expect(dock.open()).toBe(true);

      dock.pick('Walls');
      expect(dock.shown()).toBe('Walls');
      dock.pick('Walls');
      expect(dock.shown()).toBeNull();
      expect(dock.open()).toBe(false);
    });

    it('remembers the section picked, and the panel hidden, across page loads', () => {
      unpinned().dock.pick('Notes');
      expect(makeDock().dock.shown()).toBe('Notes');
      expect(localStorage.getItem(keys.section)).toBe('Notes');

      makeDock().dock.pick('Notes');
      expect(makeDock().dock.shown()).toBeNull();
      expect(localStorage.getItem(keys.section)).toBe('');
    });

    it('shows the fallback in place of a section the viewer no longer has, and that one again once they have it', () => {
      const { dock, gm } = unpinned();
      dock.pick('Walls');
      gm.set(false);
      expect(dock.sections()).toEqual(['Play', 'Draw', 'Notes']);
      expect(dock.shown()).toBe('Play');
      gm.set(true);
      expect(dock.shown()).toBe('Walls');
    });
  });

  describe('pinning', () => {
    it('pins in a browser that never chose, and stays unpinned where it was unpinned', () => {
      expect(makeDock().dock.pinned()).toBe(true);
      localStorage.setItem(keys.pinned, 'false');
      expect(makeDock().dock.pinned()).toBe(false);
    });

    it('shows nothing else while the pinned section is picked, so it is not in view twice', () => {
      const { dock } = pinned();
      expect(dock.shown()).toBeNull();
      expect(dock.open()).toBe(true);
      dock.pick('Draw');
      expect(dock.shown()).toBe('Draw');
    });

    it('keeps the panel open when the pinned icon is picked, the pinned section alone in it', () => {
      const { dock } = pinned();
      dock.pick('Play');
      expect(dock.shown()).toBeNull();
      expect(dock.open()).toBe(true);
      dock.pick('Notes');
      dock.pick('Play');
      expect(dock.shown()).toBeNull();
      expect(dock.open()).toBe(true);
      expect(localStorage.getItem(keys.section)).toBe('');
    });

    it('pinned from its own section, it stays alone; unpinned with nothing else shown, it is the section again', () => {
      const { dock } = unpinned();
      expect(dock.shown()).toBe('Play');
      dock.setPinned(true);
      expect(localStorage.getItem(keys.pinned)).toBe('true');
      expect(dock.shown()).toBeNull();
      expect(dock.open()).toBe(true);

      dock.setPinned(false);
      expect(localStorage.getItem(keys.pinned)).toBe('false');
      expect(dock.shown()).toBe('Play');
    });

    it('unpinned under another section, it just goes', () => {
      const { dock } = pinned();
      dock.pick('Draw');
      dock.setPinned(false);
      expect(dock.shown()).toBe('Draw');
      expect(dock.pinned()).toBe(false);
    });
  });

  describe('putting the panel away', () => {
    it('puts the pinned section away too, until an icon is picked', () => {
      const { dock } = pinned();
      dock.pick('Draw');
      dock.hide();
      expect(dock.shown()).toBeNull();
      expect(dock.open()).toBe(false);

      dock.pick('Play');
      expect(dock.open()).toBe(true);
      expect(dock.shown()).toBeNull();
    });

    it('brings back the section it put away when unhidden, unless another one was picked since', () => {
      const { dock } = unpinned();
      dock.pick('Notes');
      dock.hide();
      dock.hide(); // hiding twice keeps the section to bring back
      dock.unhide();
      expect(dock.shown()).toBe('Notes');
      expect(dock.open()).toBe(true);

      dock.hide();
      dock.show('Draw');
      dock.unhide();
      expect(dock.shown()).toBe('Draw');
    });

    it('leaves a panel that was not put away alone when unhidden', () => {
      const { dock } = unpinned();
      dock.pick('Play'); // hidden by its icon, not put away
      dock.unhide();
      expect(dock.open()).toBe(false);
    });

    it('opens again when a section is asked for', () => {
      const { dock } = unpinned();
      dock.hide();
      dock.show('Notes');
      expect(dock.open()).toBe(true);
      expect(dock.shown()).toBe('Notes');
    });
  });

  describe('order', () => {
    it('moves a section dragged or moved with Alt and an arrow key, remembering the order', () => {
      const { dock } = unpinned();
      dock.move('Notes', 'Play', false);
      expect(dock.sections()).toEqual(['Notes', 'Play', 'Draw', 'Walls']);
      dock.move('Walls', 'Draw', false); // Alt+Up on Walls
      expect(dock.sections()).toEqual(['Notes', 'Play', 'Walls', 'Draw']);

      expect(unpinned().dock.sections()).toEqual(['Notes', 'Play', 'Walls', 'Draw']);
    });

    it('keeps the place of a section the viewer does not have while the others are moved', () => {
      const gm = signal(false);
      localStorage.setItem(keys.pinned, 'false');
      const player = makeDock(gm).dock;
      player.move('Notes', 'Play', false);
      expect(player.sections()).toEqual(['Notes', 'Play', 'Draw']);
      gm.set(true);
      expect(player.sections()).toEqual(['Notes', 'Play', 'Draw', 'Walls']);
    });
  });
});
