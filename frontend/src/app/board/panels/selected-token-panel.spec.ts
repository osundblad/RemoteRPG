import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TimeCommands } from '../../core/commands/time-commands';
import { HOUR, NO_TIME } from '../../core/game-time';
import { GameTime, Light, Participant, Token } from '../../core/models';
import { NoticeService } from '../../ui/notices';
import { provideBoardActions, providedBoardActions } from '../../../testing/board-actions';
import { clearImage, colorSwatch, pickColor } from '../../../testing/dom-helpers';
import { SelectedTokenPanel } from './selected-token-panel';

const alice: Participant = {
  id: 'alice',
  displayName: 'Alice',
  role: 'PLAYER',
  presence: 'CONNECTED',
};

const npc: Token = {
  id: 'n1',
  type: 'NPC',
  label: 'Goblin',
  description: 'Guards the gate',
  x: 0,
  y: 0,
  color: '#00ff00',
  ownerParticipantId: null,
  imageId: null,
  visionRadius: 6,
  revealed: true,
  characterId: 'n1',
  rotation: 0,
  acted: false,
  states: [],
  wounds: [],
};

const dormantPc: Token = {
  ...npc,
  id: 'pc1',
  type: 'PC',
  visionRadius: 0,
  revealed: true,
};

function setup(token: Token | null, isGm = true, fogEnabled = true, editing = true) {
  const fixture = TestBed.createComponent(SelectedTokenPanel);
  fixture.componentRef.setInput('token', token);
  fixture.componentRef.setInput('players', [alice]);
  fixture.componentRef.setInput('isGm', isGm);
  fixture.componentRef.setInput('fogEnabled', fogEnabled);
  fixture.componentRef.setInput('editing', editing);
  fixture.detectChanges();
  return { fixture, el: fixture.nativeElement as HTMLElement, actions: providedBoardActions() };
}

const field = (el: HTMLElement, label: string) => {
  const wrap = Array.from(el.querySelectorAll('label')).find((l) =>
    l.textContent?.trim().startsWith(label),
  );
  return wrap?.querySelector('input, textarea') as HTMLInputElement | HTMLTextAreaElement;
};

describe('SelectedTokenPanel', () => {
  beforeEach(() => provideBoardActions());

  it('has Go up and Go down while the token stands on stairs', () => {
    const actions = providedBoardActions();
    expect(setup(dormantPc).el.querySelector('app-stairs-buttons')).toBeNull();
    const up = { objectId: 'foot', way: 'UP' as const, works: true, tag: 'A' };
    actions.stairsWaysOf.mockReturnValue([up]);

    const { el } = setup(dormantPc);
    el.querySelector<HTMLButtonElement>('app-stairs-buttons button')!.click();

    expect(actions.takeStairs).toHaveBeenCalledExactlyOnceWith(dormantPc, up);
  });

  it("holds back the size, height and light while the GM has paused the players' moves, not the name", () => {
    const { fixture, el } = setup({ ...dormantPc, ownerParticipantId: alice.id }, false);
    const placement = () => el.querySelector<HTMLFieldSetElement>('fieldset.placement')!;
    expect(placement().disabled).toBe(false);
    expect(el.querySelector('.placement .hint')).toBeNull();

    fixture.componentRef.setInput('paused', true);
    fixture.detectChanges();
    expect(placement().disabled).toBe(true);
    expect(el.querySelector('.placement .hint')?.textContent).toContain('paused');
    expect(placement().querySelector('app-segmented-control')).not.toBeNull(); // the size is in it
    expect(field(el, 'Name').closest('fieldset.placement')).toBeNull();
  });

  it('shows only the formatted description until the editor is opened', () => {
    const { el } = setup({ ...npc, description: 'Guards the **gate**' }, true, true, false);
    expect(el.querySelector('legend')?.textContent?.trim()).toBe('Goblin (NPC)');
    expect(el.querySelector('app-description-view strong')?.textContent).toBe('gate');
    expect(el.querySelector('input, textarea, select')).toBeNull();
  });

  it('cuts a long name short on one line, giving the whole of it on hover', () => {
    const long = { ...npc, label: 'Goblin chieftain of the Rotting Marshes' };
    const viewed = setup(long, true, true, false).el.querySelector('legend')!;
    expect(viewed.classList).toContain('ellipsis');
    expect(viewed.title).toBe('Goblin chieftain of the Rotting Marshes (NPC)');
    TestBed.resetTestingModule();
    provideBoardActions();
    const edited = setup(long).el.querySelector('legend')!;
    expect(edited.classList).toContain('ellipsis');
    expect(edited.title).toBe('Edit Goblin chieftain of the Rotting Marshes (NPC)');
  });

  it('says so when the token has no description', () => {
    const { el } = setup({ ...npc, description: '' }, false, true, false);
    expect(el.textContent).toContain('No description.');
  });

  it('shows nothing but the editor when the sheet shows the name and description', () => {
    const { fixture, el } = setup(npc, true, true, false);
    fixture.componentRef.setInput('showDescription', false);
    fixture.detectChanges();
    expect(el.querySelector('fieldset')).toBeNull();
    fixture.componentRef.setInput('editing', true);
    fixture.detectChanges();
    expect(el.querySelector('legend')?.textContent?.trim()).toBe('Edit Goblin (NPC)');
  });

  it('closes the editor with Done on the top of the card, the only Done there is', () => {
    const { fixture, el } = setup(npc);
    let done = 0;
    fixture.componentInstance.done.subscribe(() => done++);
    expect(el.querySelector('legend')?.textContent?.trim()).toBe('Edit Goblin (NPC)');
    const dones = [...el.querySelectorAll('button')].filter(
      (b) => b.textContent?.trim() === 'Done',
    );
    expect(dones.length).toBe(1);
    expect(dones[0].classList).toContain('corner');
    expect(dones[0].title).toBe('Close the editor; changes are saved as you go');
    dones[0].click();
    expect(done).toBe(1);
  });

  it('opens the editor from the pencil on the card, or a double-click or F2 on its name', () => {
    const { fixture, el } = setup(npc, true, true, false);
    fixture.componentRef.setInput('canEdit', true);
    fixture.detectChanges();
    let asked = 0;
    fixture.componentInstance.editRequested.subscribe(() => asked++);
    const pencil = el.querySelector<HTMLButtonElement>('button.corner')!;
    expect(pencil.getAttribute('aria-label')).toBe('Edit Goblin');
    expect(pencil.title).toBe('Edit this NPC');
    const legend = el.querySelector('legend')!;
    expect(legend.title).toBe('Goblin (NPC): double-click to edit');

    pencil.click();
    legend.dispatchEvent(new MouseEvent('dblclick'));
    legend.dispatchEvent(new KeyboardEvent('keydown', { key: 'F2' }));

    expect(asked).toBe(3);
  });

  it('offers no pencil or double-click on a token the viewer may not edit', () => {
    const { fixture, el } = setup(npc, false, true, false);
    let asked = 0;
    fixture.componentInstance.editRequested.subscribe(() => asked++);
    expect(el.querySelector('button')).toBeNull();
    const legend = el.querySelector('legend')!;
    expect(legend.title).toBe('Goblin (NPC)');
    legend.dispatchEvent(new MouseEvent('dblclick'));
    expect(asked).toBe(0);
  });

  it('puts the focus on the name when the editor opens', async () => {
    const { fixture, el } = setup(npc, true, true, false);
    document.body.appendChild(el);
    fixture.componentRef.setInput('editing', true);
    fixture.detectChanges();
    await fixture.whenStable();
    expect(document.activeElement).toBe(field(el, 'Name'));
    el.remove();
  });

  it('closes the editor with Escape, saving the name being typed first', () => {
    const { fixture, el, actions } = setup(npc);
    document.body.appendChild(el);
    let done = 0;
    fixture.componentInstance.done.subscribe(() => done++);
    const name = field(el, 'Name') as HTMLInputElement;
    name.focus();
    // Leaving a changed field fires its change, as the browser does.
    name.addEventListener('blur', () => name.dispatchEvent(new Event('change')));
    name.value = 'Grub';

    name.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));

    expect(actions.editToken).toHaveBeenCalledWith('n1', 'Grub');
    expect(done).toBe(1);
    expect(document.activeElement).not.toBe(name);
    el.remove();
  });

  it('leaves Escape to a control in the editor that used it', () => {
    const { fixture, el } = setup(npc);
    let done = 0;
    fixture.componentInstance.done.subscribe(() => done++);
    const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    escape.preventDefault();
    field(el, 'Name').dispatchEvent(escape);
    expect(done).toBe(0);
  });

  it('prefills the name and sends it on change, with no per-map description', () => {
    const { el, actions } = setup(npc);
    const edits: { tokenId: string; label: string }[] = [];
    actions.editToken.mockImplementation((tokenId, label) => edits.push({ tokenId, label }));

    const name = field(el, 'Name') as HTMLInputElement;
    expect(name.value).toBe('Goblin');
    name.value = 'Orc';
    name.dispatchEvent(new Event('change'));
    expect(edits).toEqual([{ tokenId: 'n1', label: 'Orc' }]);
    expect(field(el, 'Description')).toBeUndefined();
  });

  it('does not send when nothing changed, and ignores a blank name', () => {
    const { el, actions } = setup(npc);
    const edits: unknown[] = [];
    actions.editToken.mockImplementation((tokenId, label) => edits.push({ tokenId, label }));
    const name = field(el, 'Name') as HTMLInputElement;
    name.value = 'Goblin';
    name.dispatchEvent(new Event('change'));
    name.value = '   ';
    name.dispatchEvent(new Event('change'));
    expect(edits).toEqual([]);
  });

  it("puts the token's name back when the name is cleared", () => {
    const { fixture, el } = setup(npc);
    const name = field(el, 'Name') as HTMLInputElement;
    name.dispatchEvent(new Event('focus'));
    name.value = '';
    name.dispatchEvent(new Event('change'));
    name.dispatchEvent(new Event('blur'));
    fixture.detectChanges();
    expect(name.value).toBe('Goblin');
  });

  it('offers to clear the picture only when there is one, after confirming', () => {
    const withPic = setup({ ...npc, imageId: 'img1' });
    const cleared: string[] = [];
    withPic.actions.clearTokenPicture.mockImplementation((id) => cleared.push(id));
    expect(withPic.el.querySelector('button.trash')?.getAttribute('aria-label')).toBe(
      'Remove image',
    );
    clearImage(withPic.fixture);
    expect(cleared).toEqual(['n1']);

    const noPic = setup(npc);
    expect(noPic.el.querySelector('button.trash')).toBeNull();
  });

  it('sends the chosen color when the color picker changes', () => {
    const { fixture, el, actions } = setup(npc);
    const colors: { tokenId: string; color: string }[] = [];
    actions.setTokenColor.mockImplementation((tokenId, color) => colors.push({ tokenId, color }));
    const color = colorSwatch(el, 'Color');
    expect(color.dataset['color']).toBe('#00ff00');
    pickColor(fixture, color, '#ff00ff');
    expect(colors).toEqual([{ tokenId: 'n1', color: '#ff00ff' }]);
  });

  it('lets the GM activate standard vision for a dormant PC', () => {
    const { el, actions } = setup(dormantPc);

    expect(el.textContent).toContain('Vision is inactive while the radius is 0.');
    const activate = [...el.querySelectorAll('button')].find(
      (button) => button.textContent?.trim() === 'Activate vision (6 squares)',
    ) as HTMLButtonElement;
    expect(activate).toBeTruthy();

    activate.click();
    expect(actions.activateVision).toHaveBeenCalledExactlyOnceWith(['pc1']);
  });

  it("activates vision with the map's own default range", () => {
    const { fixture, el, actions } = setup(dormantPc);
    fixture.componentRef.setInput('defaultVision', 3);
    fixture.detectChanges();

    const activate = [...el.querySelectorAll('button')].find(
      (button) => button.textContent?.trim() === 'Activate vision (3 squares)',
    ) as HTMLButtonElement;
    activate.click();
    expect(actions.activateVision).toHaveBeenCalledExactlyOnceWith(['pc1']);
  });

  it.each([
    ['PARTY', 'Activating it brings Pip to the party.'],
    ['CORNER', 'Drag Pip to the start first, or the players explore the corner.'],
  ] as const)('says what activating means for a PC in the corner (%s)', (place, words) => {
    const { fixture, el, actions } = setup({ ...dormantPc, label: 'Pip' });
    expect(el.textContent).not.toContain(words);
    actions.visionPlace.mockReturnValue(place);
    fixture.componentRef.setInput('token', { ...dormantPc, label: 'Pip' });
    fixture.detectChanges();
    expect(el.textContent?.replace(/\s+/g, ' ')).toContain(words);
  });

  it('only offers dormant vision activation to the GM for a zero-vision PC', () => {
    const active = setup({ ...dormantPc, visionRadius: 6 });
    expect(active.el.textContent).not.toContain('Vision is inactive');
    expect(active.el.textContent).not.toContain('Activate vision');

    const player = setup(dormantPc, false);
    expect(player.el.textContent).not.toContain('Vision is inactive');
    expect(player.el.textContent).not.toContain('Activate vision');
  });

  it('hides vision on a map without fog of war', () => {
    const { el } = setup(dormantPc, true, false);
    expect(field(el, 'Vision')).toBeUndefined();
    expect(el.textContent).not.toContain('Vision is inactive');
    expect(el.textContent).not.toContain('Activate vision');
  });

  it('keeps the numeric vision field available for custom radii and deactivation', () => {
    const { el, actions } = setup({ ...dormantPc, visionRadius: 6 });
    const changes: { tokenId: string; visionRadius: number }[] = [];
    actions.setVision.mockImplementation((tokenId, visionRadius) =>
      changes.push({ tokenId, visionRadius }),
    );
    const vision = field(el, 'Vision') as HTMLInputElement;

    vision.value = '12';
    vision.dispatchEvent(new Event('change'));
    vision.value = '0';
    vision.dispatchEvent(new Event('change'));

    expect(changes).toEqual([
      { tokenId: 'pc1', visionRadius: 12 },
      { tokenId: 'pc1', visionRadius: 0 },
    ]);
  });

  it('keeps the vision when its field is cleared, and caps it at the most there is', () => {
    const { el, actions } = setup({ ...dormantPc, visionRadius: 6 });
    const changes: number[] = [];
    actions.setVision.mockImplementation((_tokenId, visionRadius) => changes.push(visionRadius));
    const vision = field(el, 'Vision') as HTMLInputElement;

    vision.value = '';
    vision.dispatchEvent(new Event('change'));
    expect(changes).toEqual([]);
    expect(vision.value).toBe('6');

    vision.value = '99';
    vision.dispatchEvent(new Event('change'));
    expect(changes).toEqual([30]);
    expect(vision.max).toBe('30');
  });

  it('lets a player edit the name, color and picture but hides GM-only controls', () => {
    const { el, actions } = setup(
      { ...npc, type: 'PC', ownerParticipantId: 'alice', imageId: 'img1' },
      false,
    );
    const edits: { label: string }[] = [];
    actions.editToken.mockImplementation((_tokenId, label) => edits.push({ label }));
    const name = field(el, 'Name') as HTMLInputElement;
    name.value = '  Sneaky  ';
    name.dispatchEvent(new Event('change'));
    expect(edits).toMatchObject([{ label: 'Sneaky' }]);
    expect(colorSwatch(el, 'Color')).toBeTruthy();
    expect(el.querySelector('app-image-selector input[type=file]')).toBeTruthy();
    // No "Controlled by" and no vision for a player.
    expect(field(el, 'Controlled by')).toBeFalsy();
    expect(field(el, 'Vision')).toBeFalsy();
    // They can still clear their own picture.
    expect(el.querySelector('button.trash')).toBeTruthy();
  });

  describe('size', () => {
    /** The segments of the Size row, by their text, and the one picked. */
    const segments = (el: HTMLElement) =>
      Array.from(
        el.querySelectorAll<HTMLElement>('app-segmented-control[aria-label="Token size"] .segment'),
      );
    const picked = (el: HTMLElement) =>
      segments(el)
        .find((s) => s.classList.contains('picked'))
        ?.textContent?.trim();

    it('shows the size picked, 1 for a token from before sizes, and how wide it is on the map', () => {
      const { el, fixture } = setup(npc);
      expect(segments(el).map((s) => s.textContent?.trim())).toEqual(['½', '1', '2', '3', '4']);
      expect(picked(el)).toBe('1');

      fixture.componentRef.setInput('token', { ...npc, size: 3 });
      fixture.detectChanges();
      expect(picked(el)).toBe('3');
      const row = segments(el)[0].closest('.field')!;
      expect(row.textContent).toContain('Size (squares)');
      expect(row.textContent).toContain('· 4.5 m');
      expect(segments(el)[2].title).toBe('2 × 2 squares · 3 m across');
    });

    it('counts size, vision and dark sight in hexes on a hex map', () => {
      const { el, fixture, actions } = setup(npc);
      actions.gridShape.set('HEX_FLAT');
      fixture.detectChanges();
      expect(segments(el)[0].closest('.field')!.textContent).toContain('Size (hexes)');
      expect(segments(el)[2].title).toBe('3 hexes · 3 m across');
      expect(el.textContent).not.toContain('(squares)');

      TestBed.resetTestingModule();
      provideBoardActions();
      const pc = setup({ ...dormantPc, visionRadius: 6 });
      pc.actions.gridShape.set('HEX_FLAT');
      pc.fixture.detectChanges();
      expect(pc.el.textContent).toContain('Vision (hexes)');
    });

    it('sends the size picked, for the GM and for a player on a PC they control', () => {
      const asGm = setup(npc);
      segments(asGm.el)[3].querySelector('input')!.dispatchEvent(new Event('change'));
      expect(asGm.actions.setTokenSize).toHaveBeenCalledWith('n1', 3);

      TestBed.resetTestingModule();
      provideBoardActions();
      const asPlayer = setup({ ...npc, type: 'PC', ownerParticipantId: 'alice' }, false);
      segments(asPlayer.el)[0].querySelector('input')!.dispatchEvent(new Event('change'));
      expect(asPlayer.actions.setTokenSize).toHaveBeenCalledWith('n1', 0.5);
    });
  });

  describe('above the ground', () => {
    const elevation = (el: HTMLElement) => field(el, 'Above the ground') as HTMLInputElement;
    const land = (el: HTMLElement) =>
      el.querySelector<HTMLButtonElement>('button[aria-label="Back to the ground"]');

    it('sends a height typed in whole squares, below the ground too, keeping it when cleared', () => {
      const { el, actions } = setup(npc);
      const input = elevation(el);
      expect(input.value).toBe('0');
      expect(input.min).toBe('-999');
      expect(input.max).toBe('999');
      expect(land(el)).toBeNull();

      for (const typed of ['6', '-2.4', '', '5000']) {
        input.value = typed;
        input.dispatchEvent(new Event('change'));
      }
      expect(actions.setTokenElevation.mock.calls).toEqual([
        ['n1', 6],
        ['n1', -2],
        ['n1', 999],
      ]);
    });

    it('says how far that is on the map, and puts it back on the ground with one press', () => {
      const { el, fixture, actions } = setup({ ...npc, elevation: 6 });
      const row = elevation(el).closest('label')!;
      expect(row.textContent).toContain('· 9 m');
      expect(row.title).toContain(
        "Page Up/Page Down (Fn+↑/↓ on a Mac) change it within the map's limits, Shift by 5",
      );
      expect(row.title).toContain(
        'This map keeps everybody on the ground until Map › Scale gives it room; you may type any height here.',
      );

      land(el)!.click();
      expect(actions.setTokenElevation).toHaveBeenCalledWith('n1', 0);

      fixture.componentRef.setInput('token', { ...npc, elevation: -2 });
      fixture.detectChanges();
      expect(row.textContent).toContain('· 3 m below');
    });

    it('counts the height in hexes on a hex map', () => {
      const { el, fixture, actions } = setup(npc);
      actions.gridShape.set('HEX_POINTY');
      actions.elevationRange.set({ deepest: 0, highest: 4 });
      fixture.detectChanges();
      const row = elevation(el).closest('label')!;
      expect(row.textContent).toContain('Above the ground (hexes)');
      expect(row.title).toContain('This map: up to 4 hexes above the ground');
    });

    it("names the map's limits to the GM, who may still type any height", () => {
      const { el, fixture, actions } = setup(npc);
      actions.elevationRange.set({ deepest: 0, highest: 4 });
      fixture.detectChanges();

      const input = elevation(el);
      expect(input.closest('label')!.title).toContain(
        'This map: up to 4 squares above the ground, as Map › Scale sets it; you may type any height here.',
      );
      expect([input.min, input.max]).toEqual(['-999', '999']);
      input.value = '-7';
      input.dispatchEvent(new Event('change'));
      expect(actions.setTokenElevation).toHaveBeenCalledWith('n1', -7);
    });

    it('shows a player the field only where the map gives room, and keeps it within it', () => {
      const hero = { ...npc, type: 'PC' as const, ownerParticipantId: 'alice' };
      const { el, fixture, actions } = setup(hero, false);
      expect(elevation(el)).toBeFalsy();

      actions.elevationRange.set({ deepest: 2, highest: 4 });
      fixture.detectChanges();
      const input = elevation(el);
      expect(input.closest('label')!.title).toContain(
        'This map: from 2 squares below to 4 above the ground, as the GM set it.',
      );
      expect([input.min, input.max]).toEqual(['-2', '4']);
      for (const typed of ['9', '-1']) {
        input.value = typed;
        input.dispatchEvent(new Event('change'));
      }
      expect(actions.setTokenElevation.mock.calls).toEqual([
        ['n1', 4],
        ['n1', -1],
      ]);

      // Where the GM put it, beyond the limits, the field reaches it.
      fixture.componentRef.setInput('token', { ...hero, elevation: -6 });
      fixture.detectChanges();
      expect([elevation(el).min, elevation(el).max]).toEqual(['-6', '4']);
    });

    it('tells on the card how high it is, nothing on the ground', () => {
      const { el, fixture } = setup({ ...npc, elevation: 6 }, true, true, false);
      expect(el.querySelector('.height')?.textContent?.trim()).toBe(
        '9 m above the ground (6 squares)',
      );

      fixture.componentRef.setInput('token', npc);
      fixture.detectChanges();
      expect(el.querySelector('.height')).toBeNull();
    });
  });

  it('prompts to select when nothing is selected', () => {
    const { el } = setup(null);
    expect(el.textContent).toContain('Click a token to select it');
  });
});

describe('SelectedTokenPanel for a PC', () => {
  beforeEach(() => provideBoardActions());

  it('asks who controls the PC right after its name, before the picture', () => {
    const el = setup(dormantPc).fixture.nativeElement as HTMLElement;
    const order = [
      ...el.querySelectorAll('fieldset > label.field, fieldset > app-image-color-selector'),
    ].map((e) =>
      e.tagName === 'LABEL' ? e.textContent?.trim().split(/\s/)[0] : e.tagName.toLowerCase(),
    );
    expect(order.slice(0, 3)).toEqual(['Name', 'Controlled', 'app-image-color-selector']);
  });

  describe('on a dark map', () => {
    const onDark = (token: Token, isGm = true) => {
      const made = setup(token, isGm);
      made.fixture.componentRef.setInput('dark', true);
      made.fixture.detectChanges();
      return made;
    };

    it("shows how far the vision, the dark sight and the light reach in the map's unit", () => {
      const { fixture, el, actions } = onDark({
        ...dormantPc,
        visionRadius: 6,
        darkSight: 2,
        light: { range: 4, color: '#ffcc88', intensity: 1, shadows: true, lit: true },
      });
      const label = (text: string) =>
        [...el.querySelectorAll('label')]
          .map((l) => l.textContent!.replace(/\s+/g, ' ').trim())
          .find((t) => t.startsWith(text));
      expect(label('Vision')).toBe('Vision (squares) · 9 m');
      expect(label('Dark sight')).toBe('Dark sight (squares) · 3 m');
      expect(label('Reaches')).toBe('Reaches (squares) · 6 m');

      actions.square.set({ size: 5, unit: 'ft' });
      fixture.detectChanges();
      expect(label('Vision')).toBe('Vision (squares) · 30 ft');
      expect(label('Reaches')).toBe('Reaches (squares) · 20 ft');
    });

    it('a PC has dark sight, which the GM sets', () => {
      const { el, actions } = onDark({ ...dormantPc, darkSight: 2 });
      const input = field(el, 'Dark sight') as HTMLInputElement;
      expect(input.value).toBe('2');
      input.value = '99';
      input.dispatchEvent(new Event('change'));
      expect(actions.setDarkSight).toHaveBeenCalledWith(expect.objectContaining({ id: 'pc1' }), 30);
      expect(field(onDark(dormantPc, false).el, 'Dark sight')).toBeUndefined();
      expect(field(setup(dormantPc).el, 'Dark sight')).toBeUndefined();
    });

    it('a token may carry a light, lit by the GM and by its player', () => {
      for (const isGm of [true, false]) {
        const { el, actions } = onDark(dormantPc, isGm);
        (field(el, 'Carries a light') as HTMLInputElement).click();
        expect(actions.setTokenLight).toHaveBeenLastCalledWith(
          'pc1',
          expect.objectContaining({ lit: true }),
        );
      }
      expect(field(setup(dormantPc).el, 'Carries a light')).toBeUndefined();
    });
  });
});

describe('SelectedTokenPanel with a light that burns down', () => {
  /** Day 1 at 08:00. */
  const now = 8 * HOUR;
  const running: GameTime = { ...NO_TIME, kept: true, now };
  const torch: Light = {
    range: 4,
    color: '#ffcc88',
    intensity: 1,
    shadows: true,
    lit: true,
    burnsFor: HOUR,
    outAt: now + 2400,
  };
  const burntOut: Light = { ...torch, lit: false, outAt: null, left: 0 };

  let relight: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    provideBoardActions();
    relight = vi.fn(async () => undefined);
    TestBed.configureTestingModule({
      providers: [{ provide: TimeCommands, useValue: { relight } }],
    });
  });

  /** The card of a PC carrying the light, not being edited. */
  function card(
    light: Light | null,
    { time = running as GameTime | null, dark = true, canEdit = true, isGm = true } = {},
  ) {
    const made = setup({ ...dormantPc, light }, isGm, true, false);
    made.fixture.componentRef.setInput('time', time);
    made.fixture.componentRef.setInput('dark', dark);
    made.fixture.componentRef.setInput('canEdit', canEdit);
    made.fixture.detectChanges();
    const line = () => made.el.querySelector('.light-left');
    const text = () => line()?.textContent?.replace(/\s+/g, ' ').trim() ?? null;
    const button = () => line()?.querySelector('button') ?? null;
    return { ...made, line, text, button };
  }

  it('tells how long a lit light has left', () => {
    const { text, button } = card(torch);
    expect(text()).toBe('Light: 40 min left');
    expect(button()).toBeNull();
  });

  it('tells what a light put out has left', () => {
    expect(card({ ...torch, lit: false, outAt: null, left: 1800 }).text()).toBe(
      'Light: put out, 30 min left',
    );
  });

  it('offers a new one for a burnt out light, to whoever may edit the token', async () => {
    const { text, button } = card(burntOut, { isGm: false });
    expect(text()).toBe('Light: burnt out Light a new one');
    button()!.click();
    await vi.waitFor(() => expect(relight).toHaveBeenCalledWith('pc1'));
    expect(card(burntOut, { canEdit: false }).button()).toBeNull();
  });

  it('tells when a new one could not be lit', async () => {
    relight.mockRejectedValue(
      new HttpErrorResponse({ status: 403, error: { message: 'You may not move that token' } }),
    );
    card(burntOut).button()!.click();
    await vi.waitFor(() =>
      expect(
        TestBed.inject(NoticeService)
          .notices()
          .map((n) => n.text),
      ).toEqual(['You may not move that token']),
    );
  });

  it('says nothing of a light that burns for ever, while the time is not kept, or on a lit map', () => {
    expect(card({ ...torch, burnsFor: null }).line()).toBeNull();
    expect(card(torch, { time: null }).line()).toBeNull();
    expect(card(torch, { time: { ...running, kept: false } }).line()).toBeNull();
    expect(card(torch, { dark: false }).line()).toBeNull();
    expect(card(null).line()).toBeNull();
  });

  it('asks how long a light burns only of the GM, while the time is kept', () => {
    const burnsAsked = (isGm: boolean, time: GameTime | null) => {
      const made = setup({ ...dormantPc, light: torch }, isGm);
      made.fixture.componentRef.setInput('dark', true);
      made.fixture.componentRef.setInput('time', time);
      made.fixture.detectChanges();
      return made.el.querySelector('select[name=burnsFor]') !== null;
    };
    expect(burnsAsked(true, running)).toBe(true);
    expect(burnsAsked(false, running)).toBe(false);
    expect(burnsAsked(true, null)).toBe(false);
    expect(burnsAsked(true, { ...running, now: null })).toBe(false);
  });
});
