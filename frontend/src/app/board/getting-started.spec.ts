import { SettingsService } from '../core/settings.service';
import { TestBed } from '@angular/core/testing';
import { HELP_TAB } from '../core/help-tab';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MapState } from '../core/models';
import { ICONS } from '../ui/icons';
import { BoardTool } from '../core/board-tools';
import {
  dismissGettingStarted,
  GettingStarted,
  gettingStartedDismissed,
  mapIsEmpty,
} from './getting-started';
import { GettingStartedMemory, GettingStartedRecord } from './getting-started-memory';

describe('mapIsEmpty', () => {
  const empty = {
    mapImageId: null,
    walls: [],
    strokes: [],
    objects: [],
    notes: [],
    tokens: [],
  } as unknown as MapState;

  it('holds for a map with nothing drawn on it, PCs and NPCs or not', () => {
    expect(mapIsEmpty(empty)).toBe(true);
    expect(mapIsEmpty({ ...empty, tokens: [{}] } as unknown as MapState)).toBe(true);
  });

  it.each([
    ['a picture', { mapImageId: 'img' }],
    ['walls', { walls: [{}] }],
    ['drawings', { strokes: [{}] }],
    ['objects', { objects: [{}] }],
    ['notes', { notes: [{}] }],
  ])('does not hold for a map with %s', (_, change) => {
    expect(mapIsEmpty({ ...empty, ...change } as unknown as MapState)).toBe(false);
  });
});

describe('gettingStartedDismissed', () => {
  afterEach(() => localStorage.clear());

  it('is remembered in the browser once put away', () => {
    expect(gettingStartedDismissed()).toBe(false);
    dismissGettingStarted();
    expect(gettingStartedDismissed()).toBe(true);
  });
});

describe('GettingStarted', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
    document.body.querySelectorAll('app-getting-started').forEach((e) => e.remove());
  });

  interface Inputs {
    mapReady?: boolean;
    invited?: boolean;
    hasPcs?: boolean;
    hasNpcs?: boolean;
    /** The names of the players waiting for a PC; their ids are "p-" and the name. */
    waiting?: string[];
    wallsOnMap?: boolean;
    fogOn?: boolean;
    hasNotesOrHandouts?: boolean;
    tools?: BoardTool[];
    /** What the card remembers already. */
    record?: Partial<GettingStartedRecord>;
    /** In the document, for the focus. */
    attached?: boolean;
  }

  function setup(inputs: Inputs = {}) {
    if (inputs.record) {
      TestBed.inject(GettingStartedMemory).update(inputs.record);
    }
    const fixture = TestBed.createComponent(GettingStarted);
    const set = (values: Inputs) => {
      const ref = fixture.componentRef;
      for (const name of [
        'mapReady',
        'invited',
        'hasPcs',
        'hasNpcs',
        'wallsOnMap',
        'fogOn',
      ] as const) {
        if (values[name] !== undefined) {
          ref.setInput(name, values[name]);
        }
      }
      if (values.hasNotesOrHandouts !== undefined) {
        ref.setInput('hasNotesOrHandouts', values.hasNotesOrHandouts);
      }
      if (values.tools) {
        ref.setInput('tools', values.tools);
      }
      if (values.waiting) {
        ref.setInput(
          'waitingPlayers',
          values.waiting.map((name) => ({ id: `p-${name}`, name })),
        );
      }
      fixture.detectChanges();
    };
    const root = fixture.nativeElement as HTMLElement;
    if (inputs.attached) {
      document.body.appendChild(root);
    }
    set(inputs);
    const button = (label: string) =>
      [...root.querySelectorAll('button')].find(
        (b) => b.textContent?.trim() === label,
      ) as HTMLButtonElement;
    const step = (id: string) => root.querySelector<HTMLElement>(`[data-step="${id}"]`);
    const text = (id: string) => step(id)?.textContent?.replace(/\s+/g, ' ').trim();
    const toggle = (id: string) =>
      root.querySelector<HTMLButtonElement>(`[data-step="${id}"] > div > .step-toggle`);
    const steps = () =>
      [...root.querySelectorAll(':scope ol > li')].map((li) => ({
        title: li.querySelector('.title')?.textContent?.trim(),
        done: li.classList.contains('done'),
      }));
    const click = (label: string) => {
      button(label).click();
      fixture.detectChanges();
    };
    const memory = TestBed.inject(GettingStartedMemory);
    return { fixture, root, button, step, text, toggle, steps, set, click, memory };
  }

  it('says how to zoom, pan and undo, under the steps', () => {
    const text = setup().root.querySelector('.more')?.textContent?.replace(/\s+/g, ' ');
    expect(text).toContain('Scroll to zoom, drag the background to pan, and Ctrl+Z');
    expect(text).toContain(
      'More tools (walls, notes, handouts, sheets ...) turn on with the + below the icons on either side.',
    );
    expect(text).toContain(
      'Double-click a PC/NPC or object in its list, or select it and press C, to center the map on it.',
    );
  });

  it('links to the step-by-step guides in the help tab, so the game stays open', () => {
    const link = setup().root.querySelector<HTMLAnchorElement>('.more a')!;
    expect(link.textContent?.trim()).toBe('step-by-step guides');
    expect(link.getAttribute('href')).toBe('#/guide');
    expect(link.target).toBe(HELP_TAB);
    expect(link.getAttribute('rel')).toBe('noopener');
  });

  it('names the center key set on the settings page, and only the double-click when it is unset', () => {
    const { fixture, root } = setup();
    const text = () => root.querySelector('.more')?.textContent?.replace(/\s+/g, ' ');
    const settings = TestBed.inject(SettingsService);
    settings.setShortcut('center', 'x');
    fixture.detectChanges();
    expect(text()).toContain('or select it and press X, to center the map on it.');
    settings.setShortcut('center', '');
    fixture.detectChanges();
    expect(text()).toContain(
      'Double-click a PC/NPC or object in its list to center the map on it.',
    );
    settings.setShortcut('center', 'c'); // kept in the browser's storage: back to the default for the tests after
  });

  it('lists a map, PCs and NPCs, then Try it on my own, then Ready for players in place of the invite steps', () => {
    const { steps, button, step } = setup();
    expect(steps()).toEqual([
      { title: 'Put a map on the board', done: false },
      { title: 'Add the PCs', done: false },
      { title: 'Add the NPCs', done: false },
      { title: 'Try it on my own', done: false },
      { title: undefined, done: false }, // Ready for players
    ]);
    expect(button('Ready for players')).toBeDefined();
    expect(step('give')).toBeNull();
  });

  it('ticks the steps done, the invite steps there by themselves once players have joined', () => {
    const done = (inputs: Inputs) => {
      TestBed.resetTestingModule();
      return setup(inputs)
        .steps()
        .map((s) => s.done);
    };
    expect(done({ mapReady: true })).toEqual([true, false, false, false, false]);
    expect(done({ hasPcs: true })).toEqual([false, true, false, false, false]);
    expect(done({ hasNpcs: true })).toEqual([false, false, true, false, false]);
    expect(done({ invited: true, waiting: ['Anna'] })).toEqual([
      false,
      false,
      false,
      false,
      true,
      false,
    ]);
    expect(done({ invited: true, hasPcs: true })).toEqual([false, true, false, false, true, true]);
  });

  it('keeps only the title of a done step, its text and buttons gone', () => {
    const { root } = setup({ mapReady: true, hasPcs: true, hasNpcs: true, invited: true });
    const done = [...root.querySelectorAll(':scope ol > li.done')];
    for (const li of done) {
      expect(li.querySelector('p'), li.textContent ?? '').toBeNull();
      expect(li.querySelector('button:not(.step-toggle)')).toBeNull();
      expect(li.querySelector('.step app-icon')).not.toBeNull(); // the tick
    }
    expect(done.map((li) => li.getAttribute('data-step'))).toEqual([
      'map',
      'pcs',
      'npcs',
      'invite',
      'give',
    ]);
  });

  it('sends the GM to Map › Background for the map, saying what is there, until the map is under way', () => {
    const { fixture, step, text, button } = setup();
    expect(text('map')).toContain(
      'Map pictures go under Background in the Map section: Upload... (a picture, or a DD2VTT or RemoteRPG map file), Library... (Samples has one to start with) or Generate....',
    );
    // No upload of its own, it shows where; and Skip.
    expect([...step('map')!.querySelectorAll('button')].map((b) => b.textContent?.trim())).toEqual([
      'Open the Map section',
      'Skip',
    ]);
    expect(button('Open the Map section').classList).toContain('primary');
    const asked: string[] = [];
    fixture.componentInstance.mapSection.subscribe(() => asked.push('map'));
    button('Open the Map section').click();
    expect(asked).toEqual(['map']);

    TestBed.resetTestingModule();
    expect(setup({ mapReady: true }).button('Open the Map section')).toBeUndefined();
  });

  it('asks for PCs before anyone has joined, with no Skip: every game has them', () => {
    const { text, step } = setup();
    expect(text('pcs')).toContain(
      'One for each player; make them before or after the players join.',
    );
    expect(step('pcs')!.querySelector('.skip')).toBeNull();
  });

  it('asks for the NPCs, if any, saying they start hidden and showing the eye that reveals them', () => {
    const { fixture, step, text, button } = setup();
    expect(text('npcs')).toContain(
      "The monsters and other characters the players meet, if the game starts with any. New NPCs are hidden from the players (dimmed for you): click the crossed-out eye on the NPC's row to show it, and again to hide it.",
    );
    const drawn = [...step('npcs')!.querySelectorAll('p app-icon path')].map((d) =>
      d.getAttribute('d'),
    );
    expect(drawn).toEqual(ICONS['eye-off'].paths); // the eye drawn in the sentence
    const asked: string[] = [];
    fixture.componentInstance.addNpc.subscribe(() => asked.push('npc'));
    button('+ NPC').click();
    expect(asked).toEqual(['npc']);

    TestBed.resetTestingModule();
    expect(setup({ hasNpcs: true }).button('+ NPC')).toBeUndefined();
  });

  describe('Ready for players', () => {
    it('says nothing is sent, and is the button to press once a map, PCs and NPCs are done or skipped', () => {
      const { root, button, set, step, click } = setup();
      expect(step('invite')!.textContent).toContain(
        'Shows how to invite your players; nothing is sent yet.',
      );
      expect(button('Ready for players').classList).not.toContain('primary');
      set({ mapReady: true, hasPcs: true });
      expect(button('Ready for players').classList).not.toContain('primary');
      step('npcs')!.querySelector<HTMLButtonElement>('.skip')!.click();
      set({});
      expect(button('Ready for players').classList).toContain('primary');
      expect(root.querySelector('[data-step="give"]')).toBeNull();
      click('Ready for players');
      expect(button('Ready for players')).toBeUndefined();
    });

    it('shows the steps for inviting the players in its place, Open People in focus, and Not yet takes it back', async () => {
      const { fixture, button, text, memory, click } = setup({ attached: true });
      click('Ready for players');
      await fixture.whenStable();
      expect(memory.record().ready).toBe(true);
      expect(text('invite')).toContain(
        'The invite link and the invitation code are under People in the top bar.',
      );
      expect(text('give')).toContain('When players have joined, give each one a PC.');
      expect(document.activeElement).toBe(button('Open People'));
      expect(button('Not yet').title).toBe('Not yet: hide these steps again');

      click('Not yet');
      await fixture.whenStable();
      expect(memory.record().ready).toBe(false);
      expect(document.activeElement).toBe(button('Ready for players'));
    });

    it('gives way to the invite steps by itself when a player joins however they were invited, for good', () => {
      const { set, button, memory, step } = setup();
      set({ invited: true, waiting: ['Anna'] });
      expect(button('Ready for players')).toBeUndefined();
      expect(memory.record().ready).toBe(true);
      expect(button('Not yet')).toBeUndefined(); // somebody has joined
      expect(step('give')!.querySelector('.waiting')?.textContent).toBe(
        'Still without a PC: Anna.',
      );

      set({ invited: false, waiting: [] }); // everybody removed
      expect(button('Not yet')).toBeDefined();
    });

    it('sends the GM to People in the top bar for the invite, the button opening and closing the box', () => {
      const { fixture, step, button } = setup({ record: { ready: true } });
      expect(
        [...step('invite')!.querySelectorAll('.actions button')].map((b) => b.textContent?.trim()),
      ).toEqual(['Open People', 'Not yet']); // no copy of its own: it shows where
      const asked: string[] = [];
      fixture.componentInstance.people.subscribe(() => asked.push('people'));
      expect(button('Open People').getAttribute('aria-expanded')).toBe('false');
      button('Open People').click();
      expect(asked).toEqual(['people']);

      fixture.componentRef.setInput('peopleOpen', true);
      fixture.detectChanges();
      expect(button('Open People').getAttribute('aria-expanded')).toBe('true');
    });

    it('asks the GM to give each PC its player once players have joined, naming those still without one', () => {
      const { fixture, text, step, button } = setup({ invited: true, waiting: ['Anna', 'Bo'] });
      expect(text('give')).toContain('Select a PC, then pick its player under Controlled by.');
      expect(step('give')!.querySelector('.waiting')?.textContent).toBe(
        'Still without a PC: Anna, Bo.',
      );
      const asked: string[] = [];
      fixture.componentInstance.pcsSection.subscribe(() => asked.push('pcs'));
      button('Open PCs/NPCs').click();
      expect(asked).toEqual(['pcs']);
    });
  });

  describe('Skip', () => {
    it('is offered on the map and the NPCs, and on the last step only while players wait for a PC', () => {
      const skips = (inputs: Inputs) => {
        TestBed.resetTestingModule();
        return [...setup(inputs).root.querySelectorAll('.skip')].map((b) =>
          b.closest('[data-step]')!.getAttribute('data-step'),
        );
      };
      expect(skips({})).toEqual(['map', 'npcs']);
      expect(skips({ record: { ready: true } })).toEqual(['map', 'npcs']);
      expect(skips({ invited: true, waiting: ['Anna'] })).toEqual(['map', 'npcs', 'give']);
      expect(
        skips({ record: { exploreOpen: true, ready: true }, invited: true, waiting: [] }),
      ).toEqual(['map', 'npcs']); // none in Try it on my own, the PCs or the invite
    });

    it('marks a step not needed with a dash, folded, and Undo skip makes it to do again, its Skip in focus', async () => {
      const { fixture, step, toggle, text, button, memory } = setup({ attached: true });
      const why = step('map')!.querySelector<HTMLButtonElement>('.skip')!;
      expect(why.title).toBe('No map in this game: mark the step as not needed');
      why.focus();
      why.click();
      fixture.detectChanges();
      await fixture.whenStable();

      expect(step('map')!.classList).toContain('skipped');
      expect(step('map')!.classList).not.toContain('done');
      const dash = [...step('map')!.querySelectorAll('.step.skipped path')].map((d) =>
        d.getAttribute('d'),
      );
      expect(dash).toEqual(ICONS.minus.paths);
      expect(toggle('map')!.getAttribute('aria-label')).toBe('Put a map on the board, skipped');
      expect(document.activeElement).toBe(toggle('map')); // Skip went with the text
      expect(memory.record().skipped).toEqual(['map']);

      toggle('map')!.click();
      fixture.detectChanges();
      expect(text('map')).toContain('Skipped. It ticks itself once the map has something on it.');
      button('Undo skip').click();
      fixture.detectChanges();
      await fixture.whenStable();
      expect(step('map')!.classList).not.toContain('skipped');
      expect(document.activeElement).toBe(step('map')!.querySelector('.skip'));
      expect(memory.record().skipped).toEqual([]);
    });

    it('lets a skipped step tick itself once done, and shows it skipped again when it is undone', () => {
      const { step, set } = setup({ record: { skipped: ['npcs'] } });
      expect(step('npcs')!.classList).toContain('skipped');
      set({ hasNpcs: true });
      expect(step('npcs')!.classList).toContain('done');
      set({ hasNpcs: false }); // the last NPC deleted
      expect(step('npcs')!.classList).toContain('skipped');
      expect(step('npcs')!.querySelector('.step-toggle')!.getAttribute('aria-expanded')).toBe(
        'false',
      );
    });

    it('skips the last step for the players waiting now only: one who joins later brings it back', () => {
      const { step, set, toggle, text, button, memory } = setup({
        invited: true,
        hasPcs: true,
        waiting: ['Anna', 'Bo'],
      });
      const why = step('give')!.querySelector<HTMLButtonElement>('.skip')!;
      expect(why.title).toBe('These players play no PC: mark the step as not needed');
      why.click();
      set({});
      expect(step('give')!.classList).toContain('skipped');
      expect(memory.record().skippedPlayers).toEqual(['p-Anna', 'p-Bo']);
      toggle('give')!.click();
      set({});
      expect(text('give')).toContain(
        'Skipped for Anna, Bo. It comes back for anyone who joins later.',
      );

      set({ waiting: ['Anna', 'Bo', 'Cy'] });
      expect(step('give')!.classList).not.toContain('skipped');
      expect(step('give')!.querySelector('.waiting')?.textContent).toBe('Still without a PC: Cy.');

      set({ waiting: ['Anna', 'Bo'] });
      toggle('give')!.click();
      set({});
      button('Undo skip').click();
      set({});
      expect(step('give')!.querySelector('.waiting')?.textContent).toBe(
        'Still without a PC: Anna, Bo.',
      );
    });
  });

  describe('Try it on my own', () => {
    it('is folded at first, saying what is in it and how many are done, and unfolds for good on its title', () => {
      const { root, step, text, memory, fixture } = setup();
      const title = step('explore')!.querySelector<HTMLButtonElement>('.step-toggle')!;
      expect(title.getAttribute('aria-expanded')).toBe('false');
      expect(title.getAttribute('aria-controls')).toBe('getting-started-explore');
      expect(title.textContent?.replace(/\s+/g, ' ').trim()).toBe('Try it on my own · 0 of 3 done');
      expect(text('explore')).toContain(
        "Walls, fog of war, notes, handouts and the players' view. No players needed.",
      );
      expect(step('walls')).toBeNull();

      title.click();
      fixture.detectChanges();
      expect(title.getAttribute('aria-expanded')).toBe('true');
      expect(memory.record().exploreOpen).toBe(true);
      expect(root.querySelector('#getting-started-explore p')?.textContent).toBe(
        'Nothing here needs players.',
      );
      expect(
        [...root.querySelectorAll('ul.sub > li .title')].map((t) => t.textContent?.trim()),
      ).toEqual(['Walls and fog of war', 'Notes and handouts', 'See it as your players']);
    });

    it('counts the three done, and ticks itself once all are, not counting towards All set', () => {
      const { step, set, memory } = setup({ wallsOnMap: true, fogOn: true });
      const title = () =>
        step('explore')!.querySelector('.step-toggle')!.textContent?.replace(/\s+/g, ' ').trim();
      expect(title()).toBe('Try it on my own · 1 of 3 done');
      set({ hasNotesOrHandouts: true });
      memory.update({ triedPlayerView: true });
      set({});
      expect(title()).toBe('Try it on my own · 3 of 3 done');
      expect(step('explore')!.classList).toContain('done');
      expect(step('explore')!.textContent).not.toContain('No players needed.');
      expect(memory.record().allSet).toBe(false);
    });

    it('teaches walls and fog of war, saying which half is still to do, turning Walls on or opening it', () => {
      const { fixture, step, text, set, button } = setup({ record: { exploreOpen: true } });
      expect(text('walls')).toContain(
        'Walls, doors and windows block what the PCs see. Draw them in Walls, then switch on Fog of war in the Map section, below Background.',
      );
      expect(step('walls')!.querySelector('.waiting')).toBeNull(); // neither half yet: nothing to single out
      set({ wallsOnMap: true });
      expect(step('walls')!.querySelector('.waiting')?.textContent).toBe(
        'Still to do: switch on fog of war.',
      );
      set({ wallsOnMap: false, fogOn: true });
      expect(step('walls')!.querySelector('.waiting')?.textContent).toBe(
        'Still to do: draw walls.',
      );

      const asked: unknown[] = [];
      fixture.componentInstance.openTool.subscribe((tool) => asked.push(tool));
      fixture.componentInstance.fogSection.subscribe(() => asked.push('fog'));
      expect(button('Turn on Walls').title).toBe(
        'Turn Walls on for this campaign (not for your new campaigns) and show it',
      );
      expect(button('Turn on Walls').classList).toContain('primary');
      button('Turn on Walls').click();
      step('walls')!
        .querySelectorAll<HTMLButtonElement>('button')
        .forEach((b) => b.textContent?.trim() === 'Open the Map section' && b.click());
      set({ tools: ['WALLS'] });
      button('Open Walls').click();
      expect(asked).toEqual(['WALLS', 'fog', 'WALLS']);
      expect(button('Open Walls').classList).not.toContain('primary');

      set({ wallsOnMap: true, fogOn: true });
      expect(step('walls')!.classList).toContain('done');
    });

    it('warns that players who have joined see the fog as soon as it is switched on', () => {
      const { text, set } = setup({ record: { exploreOpen: true }, invited: true });
      expect(text('walls')).toContain(
        'Players who have joined see the fog as soon as you switch it on.',
      );
      set({ fogOn: true });
      expect(text('walls')).not.toContain('Players who have joined see the fog');
    });

    it('teaches notes and handouts, turning each on or opening it, done once there is one', () => {
      const { fixture, text, button, set, step } = setup({
        record: { exploreOpen: true },
        tools: ['HANDOUTS'],
      });
      expect(text('notes')).toContain(
        'A note sits on a spot of the map, with text for you or for the players; a handout is a letter, picture or scrap of map you give the players.',
      );
      const asked: unknown[] = [];
      fixture.componentInstance.openTool.subscribe((tool) => asked.push(tool));
      button('Turn on Notes').click();
      button('Open Handouts').click();
      expect(asked).toEqual(['NOTES', 'HANDOUTS']);
      set({ hasNotesOrHandouts: true });
      expect(step('notes')!.classList).toContain('done');
    });

    it('sends the GM to the player view, saying the card waits until Back to GM view, with the key set', () => {
      const { fixture, text, button, memory, set, step } = setup({ record: { exploreOpen: true } });
      expect(text('view')).toContain(
        'Player view (P) in the top bar shows the board as the players get it: the fog dark, hidden NPCs gone. Drag the amber Preview PC to see what a PC would see from there. This card waits until you press Back to GM view.',
      );
      const asked: string[] = [];
      fixture.componentInstance.playerView.subscribe(() => asked.push('view'));
      button('Open Player view').click();
      expect(asked).toEqual(['view']);

      const settings = TestBed.inject(SettingsService);
      settings.setShortcut('playerView', '');
      set({});
      expect(text('view')).toContain('Player view in the top bar');
      settings.setShortcut('playerView', 'p'); // back to the default for the tests after

      memory.update({ triedPlayerView: true });
      set({});
      expect(step('view')!.classList).toContain('done');
    });

    it('links to the help on fog of war, the player view and handouts, in the help tab', () => {
      const { root } = setup({ record: { exploreOpen: true } });
      const links = [...root.querySelectorAll<HTMLAnchorElement>('#getting-started-explore a')];
      expect(
        links.map((a) => [
          a.textContent?.trim(),
          a.getAttribute('href'),
          a.target,
          a.getAttribute('rel'),
        ]),
      ).toEqual([
        ['Fog of war', '#/help#fog-of-war', HELP_TAB, 'noopener'],
        ['Player view', '#/help#player-view-gm', HELP_TAB, 'noopener'],
        ['Handouts', '#/help#handouts', HELP_TAB, 'noopener'],
      ]);
    });

    it('sends the GM to the Fog of war switch from its corner, as for the map', () => {
      const { fixture, root, button } = setup({ record: { exploreOpen: true } });
      const card = fixture.componentInstance as unknown as { moved: { set(v: boolean): void } };
      card.moved.set(true);
      fixture.detectChanges();
      [...root.querySelectorAll<HTMLButtonElement>('[data-step="walls"] button')]
        .find((b) => b.textContent?.trim() === 'Open the Map section')!
        .click();
      fixture.detectChanges();
      expect(root.classList).not.toContain('moved');
      expect(button('Turn on Walls')).toBeDefined();
    });
  });

  describe('All set', () => {
    it('is said and remembered once every step of the game is done or skipped', () => {
      const { root, set, memory, step } = setup({
        mapReady: true,
        hasPcs: true,
        record: { skipped: ['npcs'] },
      });
      expect(root.querySelector('.all-set')).toBeNull();
      set({ invited: true, waiting: ['Anna'] });
      expect(memory.record().allSet).toBe(false);
      step('give')!.querySelector<HTMLButtonElement>('.skip')!.click();
      set({});
      expect(memory.record().allSet).toBe(true);
      expect(root.querySelector('.all-set')?.textContent?.trim()).toBe(
        'All set. This card no longer opens by itself in this campaign.',
      );
      expect(root.querySelector('.all-set')?.getAttribute('role')).toBe('status');
    });
  });

  it('remembers skips, Ready for players and Try it on my own per campaign in this browser', () => {
    TestBed.inject(GettingStartedMemory).open('s1');
    const { step, set, click } = setup();
    step('map')!.querySelector<HTMLButtonElement>('.skip')!.click();
    set({});
    click('Ready for players');
    step('explore')!.querySelector<HTMLButtonElement>('.step-toggle')!.click();
    set({});
    expect(JSON.parse(localStorage.getItem('rrpg.gettingStarted.s1')!)).toMatchObject({
      skipped: ['map'],
      ready: true,
      exploreOpen: true,
    });

    TestBed.resetTestingModule();
    TestBed.inject(GettingStartedMemory).open('s1');
    const again = setup();
    expect(again.step('map')!.classList).toContain('skipped');
    expect(again.step('give')).not.toBeNull();
    expect(again.step('walls')).not.toBeNull();
    TestBed.resetTestingModule();
    TestBed.inject(GettingStartedMemory).open('s2'); // another campaign
    expect(setup().step('map')!.classList).not.toContain('skipped');
  });

  describe('a done step', () => {
    it('folds out its text and button again from its title, still ticked, and folds them away again', () => {
      const { fixture, root, button, toggle } = setup({ hasNpcs: true });
      expect(toggle('pcs')).toBeNull(); // a step still to do has a plain title, its text always shown
      const title = toggle('npcs')!;
      expect(title.getAttribute('aria-expanded')).toBe('false');
      expect(title.getAttribute('aria-controls')).toBe('getting-started-step-npcs');
      expect(title.getAttribute('aria-label')).toBe('Add the NPCs, done');
      expect(button('+ NPC')).toBeUndefined();

      title.click();
      fixture.detectChanges();
      expect(title.getAttribute('aria-expanded')).toBe('true');
      expect(root.querySelector('#getting-started-step-npcs')?.textContent).toContain(
        'New NPCs are hidden from the players',
      );
      expect(root.querySelector('[data-step="npcs"]')!.classList).toContain('done');
      const asked: string[] = [];
      fixture.componentInstance.addNpc.subscribe(() => asked.push('npc'));
      button('+ NPC').click();
      expect(asked).toEqual(['npc']);

      title.click();
      fixture.detectChanges();
      expect(title.getAttribute('aria-expanded')).toBe('false');
      expect(button('+ NPC')).toBeUndefined();
    });

    it('unfolds each step on its own, the map button no longer the one to press first', () => {
      const { fixture, button, toggle } = setup({ mapReady: true, hasPcs: true });
      toggle('map')!.click();
      toggle('pcs')!.click();
      fixture.detectChanges();
      expect(button('Open the Map section').classList).not.toContain('primary');
      expect(button('+ PC')).toBeDefined();
      expect(button('Skip')).toBeDefined(); // the NPCs' only: a done map has none
      expect(toggle('map')!.getAttribute('aria-expanded')).toBe('true');
    });

    it('says, unfolded, that every player has a PC and where to change who controls one', () => {
      const { fixture, root, button, toggle, text } = setup({ invited: true, hasPcs: true });
      expect(text('give')).toBe('Give each PC to its player'); // its title only
      expect(toggle('give')!.getAttribute('aria-label')).toBe('Give each PC to its player, done');
      toggle('give')!.click();
      fixture.detectChanges();
      expect(text('give')).toContain(
        'Every player who has joined has a PC. To change who controls one, select the PC and pick its player under Controlled by.',
      );
      expect(root.querySelector('[data-step="give"] .waiting')).toBeNull();
      expect(button('Open PCs/NPCs')).toBeDefined();
    });

    it('stays unfolded while it stays done, and is folded again once done again after it was not', () => {
      const { set, toggle, text } = setup({ hasNpcs: true });
      toggle('npcs')!.click();
      set({ hasPcs: true }); // something else changing
      expect(toggle('npcs')!.getAttribute('aria-expanded')).toBe('true');

      set({ hasNpcs: false }); // the last NPC deleted
      expect(toggle('npcs')).toBeNull();
      expect(text('npcs')).toContain('New NPCs are hidden from the players');
      set({ hasNpcs: true });
      expect(toggle('npcs')!.getAttribute('aria-expanded')).toBe('false');
      expect(text('npcs')).toBe('Add the NPCs');
    });

    it('takes the focus to its title when it is done while its own button has it', async () => {
      const { fixture, button, set, toggle } = setup({ record: { ready: true }, attached: true });
      button('Open People').focus();
      expect(document.activeElement).toBe(button('Open People'));

      set({ invited: true }); // a player joins: the step and its button go
      await fixture.whenStable();

      expect(document.activeElement).toBe(toggle('invite'));
    });

    it('takes the focus from Ready for players to the invite step when a player joins meanwhile', async () => {
      const { fixture, button, set, toggle } = setup({ attached: true });
      button('Ready for players').focus();

      set({ invited: true });
      await fixture.whenStable();

      expect(document.activeElement).toBe(toggle('invite'));
    });
  });

  it('asks for the new PC form and to be put away', () => {
    const { fixture, button } = setup();
    const asked: string[] = [];
    fixture.componentInstance.addPc.subscribe(() => asked.push('pc'));
    fixture.componentInstance.dismissed.subscribe(() => asked.push('dismissed'));

    button('+ PC').click();
    button("Got it, don't show this again").click();

    expect(asked).toEqual(['pc', 'dismissed']);
  });

  it('starts lower in its corner when asked to clear the notices at the top of the board, not once dragged', () => {
    const { fixture } = setup();
    const host = fixture.nativeElement as HTMLElement;
    expect(host.style.top).toBe('');
    fixture.componentRef.setInput('clearTop', 114);
    fixture.detectChanges();
    expect(host.style.top).toBe('114px');

    (fixture.componentInstance as unknown as { moved: { set(v: boolean): void } }).moved.set(true);
    fixture.detectChanges();
    expect(host.style.top).not.toBe('114px'); // dragged: where it was dragged, over the whole window
  });

  it('closes with its X, which is not the same as putting it away for good', () => {
    const { fixture, root } = setup();
    const asked: string[] = [];
    fixture.componentInstance.closed.subscribe(() => asked.push('closed'));
    fixture.componentInstance.dismissed.subscribe(() => asked.push('dismissed'));

    (root.querySelector('button[aria-label="Close getting started"]') as HTMLButtonElement).click();

    expect(asked).toEqual(['closed']);
  });

  describe('dragged by its title bar', () => {
    /**
     * The card, 200 by 300, laid out as the CSS does: at first in the corner of the board at 350, 60, then within 8
     * pixels of the edges of a window 1000 by 700.
     */
    function draggable() {
      const made = setup();
      const card = made.root.querySelector('.card') as HTMLElement;
      const above = made.root.querySelector('.above') as HTMLElement;
      const moved = () => made.root.classList.contains('moved');
      const wanted = () => ({
        x: parseFloat(card.style.getPropertyValue('--x')),
        y: parseFloat(above.style.flexBasis),
      });
      vi.spyOn(card, 'getBoundingClientRect').mockImplementation(() => {
        const { x, y } = wanted();
        const left = moved() ? 8 + Math.max(0, Math.min(x, 1000 - 16 - 200)) : 350;
        const top = moved() ? 8 + Math.max(0, Math.min(y, 700 - 16 - 300)) : 60;
        return new DOMRect(left, top, 200, 300);
      });
      const at = () => {
        const { left, top } = card.getBoundingClientRect();
        return { left, top };
      };
      const pointer = (type: string, clientX: number, clientY: number, more = {}) => {
        made.root
          .querySelector('.titlebar')!
          .dispatchEvent(
            new PointerEvent(type, { bubbles: true, button: 0, clientX, clientY, ...more }),
          );
        made.fixture.detectChanges();
      };
      return { ...made, at, moved, wanted, pointer };
    }

    it('follows the pointer out of its corner of the board until it is let go of', () => {
      const { root, at, moved, pointer } = draggable();
      pointer('pointermove', 300, 300); // not pressed
      expect(moved()).toBe(false);
      expect(root.style.inset).toBe('');

      pointer('pointerdown', 400, 70);
      pointer('pointermove', 430, 110);
      expect(at()).toEqual({ left: 380, top: 100 });
      expect(moved()).toBe(true);
      expect(root.style.inset).toBe('8px');
      pointer('pointermove', 10, 10, { pointerId: 7 }); // another finger
      expect(at()).toEqual({ left: 380, top: 100 });

      pointer('pointerup', 430, 110);
      pointer('pointermove', 600, 600);
      expect(at()).toEqual({ left: 380, top: 100 });
    });

    it("goes back to its corner when it sends the GM to the Map section, out of the panel's way", () => {
      const { root, at, moved, pointer, fixture } = draggable();
      pointer('pointerdown', 400, 70);
      pointer('pointermove', 60, 70);
      pointer('pointerup', 60, 70);
      expect(moved()).toBe(true);

      [...root.querySelectorAll('button')]
        .find((b) => b.textContent?.trim() === 'Open the Map section')!
        .click();
      fixture.detectChanges();

      expect(moved()).toBe(false);
      expect(root.style.inset).toBe('');
      expect(at()).toEqual({ left: 350, top: 60 });
    });

    it('goes over the side panels, to the edges of the window', () => {
      const { at, wanted, pointer } = draggable();
      pointer('pointerdown', 400, 70);
      pointer('pointermove', 60, 70); // over the panel to the left of the board
      expect(at()).toEqual({ left: 10, top: 60 });
      pointer('pointermove', 2000, 2000);
      pointer('pointerup', 2000, 2000);
      expect(at()).toEqual({ left: 792, top: 392 });
      expect(wanted()).toEqual({ x: 784, y: 384 }); // so the next drag starts from there

      pointer('pointerdown', 800, 400);
      pointer('pointermove', 790, 390);
      expect(at()).toEqual({ left: 782, top: 382 });
      pointer('pointercancel', 790, 390);

      pointer('pointerdown', 790, 390);
      pointer('pointermove', -500, -500);
      pointer('pointerup', -500, -500);
      expect(at()).toEqual({ left: 8, top: 8 });
    });

    it('stays in its corner of the board when pressed only, with another button, or on the X', () => {
      const { root, fixture, moved, pointer } = draggable();
      pointer('pointerdown', 400, 70);
      pointer('pointerup', 400, 70);
      expect(moved()).toBe(false);

      pointer('pointerdown', 400, 70, { button: 2 });
      pointer('pointermove', 430, 110);
      expect(moved()).toBe(false);

      root
        .querySelector('.close')!
        .dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }));
      pointer('pointermove', 430, 110);
      fixture.detectChanges();
      expect(moved()).toBe(false);
    });
  });
});
