import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { ImportableToken, NewToken, Participant } from '../../core/models';
import { SettingsService } from '../../core/settings.service';
import { AddTokenPanel } from './add-token-panel';
import { provideBoardActions, providedBoardActions } from '../../../testing/board-actions';

const alice: Participant = {
  id: 'alice',
  displayName: 'Alice',
  role: 'PLAYER',
  presence: 'CONNECTED',
};

function setup(isGm: boolean) {
  const fixture = TestBed.createComponent(AddTokenPanel);
  fixture.componentRef.setInput('isGm', isGm);
  fixture.componentRef.setInput('players', [alice]);
  fixture.detectChanges();
  const emitted: NewToken[] = [];
  providedBoardActions().addToken.mockImplementation(async (t) => void emitted.push(t));
  const root = fixture.nativeElement as HTMLElement;
  const name = root.querySelector('input[maxlength]') as HTMLInputElement;
  name.value = 'Pip';
  name.dispatchEvent(new Event('input'));
  fixture.detectChanges();
  (
    [...root.querySelectorAll('button')].find(
      (b) => b.textContent?.trim() === 'Add to board',
    ) as HTMLButtonElement
  ).click();
  return { emitted, root };
}

describe('AddTokenPanel', () => {
  beforeEach(() => provideBoardActions());

  it('adds the token when Enter is pressed in the name, once there is a name', () => {
    const fixture = TestBed.createComponent(AddTokenPanel);
    fixture.componentRef.setInput('isGm', true);
    fixture.componentRef.setInput('players', [alice]);
    fixture.detectChanges();
    const emitted: NewToken[] = [];
    providedBoardActions().addToken.mockImplementation(async (t) => void emitted.push(t));
    const name = (fixture.nativeElement as HTMLElement).querySelector(
      'input[aria-label=Name]',
    ) as HTMLInputElement;
    const enter = () => name.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));

    enter();
    expect(emitted).toEqual([]);

    name.value = 'Orc [1-2]';
    name.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    enter();
    fixture.detectChanges();
    expect(emitted).toMatchObject([{ label: 'Orc [1-2]' }]);
    expect(name.value).toBe('');
  });

  it('lets the game master pick the owner, defaulting to the first player', () => {
    const { emitted, root } = setup(true);
    expect(root.textContent).toContain('Controlled by');
    expect(emitted).toMatchObject([{ type: 'PC', label: 'Pip', ownerParticipantId: 'alice' }]);
  });

  it('sends the trimmed description, or none, and empties it for the next token', () => {
    const fixture = TestBed.createComponent(AddTokenPanel);
    fixture.componentRef.setInput('isGm', false);
    fixture.componentRef.setInput('players', [alice]);
    fixture.detectChanges();
    const emitted: NewToken[] = [];
    providedBoardActions().addToken.mockImplementation(async (t) => void emitted.push(t));
    const root = fixture.nativeElement as HTMLElement;
    const type = (el: HTMLInputElement | HTMLTextAreaElement, value: string) => {
      el.value = value;
      el.dispatchEvent(new Event('input'));
      fixture.detectChanges();
    };
    const add = () =>
      [...root.querySelectorAll('button')]
        .find((b) => b.textContent?.trim() === 'Add to board')!
        .click();
    const description = root.querySelector('textarea') as HTMLTextAreaElement;
    expect(description.closest('label')?.textContent).toContain('Description');

    type(root.querySelector('input[maxlength]') as HTMLInputElement, 'Pip');
    type(description, '  A **brave** halfling  ');
    add();
    fixture.detectChanges();
    expect(description.value).toBe('');
    type(root.querySelector('input[maxlength]') as HTMLInputElement, 'Pop');
    add();
    expect(emitted.map((t) => t.description)).toEqual(['A **brave** halfling', null]);
  });

  it('gives players a name, description and color, and never sends an owner or a type choice', () => {
    const { emitted, root } = setup(false);
    expect(root.textContent).not.toContain('Controlled by');
    expect(root.textContent).not.toContain('Type');
    expect(emitted).toMatchObject([
      { type: 'PC', label: 'Pip', ownerParticipantId: null, image: null },
    ]);
  });

  it('adds tokens of one square unless another size is picked, right under the name, for GM and player alike', () => {
    for (const isGm of [true, false]) {
      TestBed.resetTestingModule();
      provideBoardActions();
      const fixture = TestBed.createComponent(AddTokenPanel);
      fixture.componentRef.setInput('isGm', isGm);
      fixture.componentRef.setInput('players', [alice]);
      fixture.componentRef.setInput('start', { mode: isGm ? 'NPC' : 'PC' });
      fixture.detectChanges();
      const emitted: NewToken[] = [];
      providedBoardActions().addToken.mockImplementation(async (t) => void emitted.push(t));
      const root = fixture.nativeElement as HTMLElement;
      const segments = [
        ...root.querySelectorAll<HTMLElement>(
          'app-segmented-control[aria-label="Token size"] .segment',
        ),
      ];
      const name = root.querySelector('input[aria-label=Name]') as HTMLInputElement;
      // Right under the name: the next field there is.
      expect(name.closest('label')!.nextElementSibling!.contains(segments[0])).toBe(true);
      const add = (label: string) => {
        name.value = label;
        name.dispatchEvent(new Event('input'));
        fixture.detectChanges();
        name.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
        fixture.detectChanges();
      };

      add('Pip');
      segments[3].querySelector('input')!.dispatchEvent(new Event('change'));
      fixture.detectChanges();
      add('Ogre');
      add('Troll'); // the size picked stays for the next one added

      expect(emitted.map((t) => [t.label, t.size])).toEqual([
        ['Pip', 1],
        ['Ogre', 3],
        ['Troll', 3],
      ]);
      // A new press of New PC or New NPC starts at one square again.
      fixture.componentRef.setInput('start', { mode: isGm ? 'NPC' : 'PC' });
      fixture.detectChanges();
      expect(root.querySelector('.segment.picked')!.textContent!.trim()).toBe('1');
    }
  });

  it('starts a new token with the first color of the token palette', () => {
    localStorage.clear();
    TestBed.inject(SettingsService).setPaletteColor('token', 0, '#abcdef');
    expect(setup(false).emitted).toMatchObject([{ color: '#abcdef' }]);
    localStorage.clear();
  });

  it('started with Copy from map, shows only the copy box, where the GM copies chosen tokens', () => {
    const importable: ImportableToken[] = [
      { id: 'a', label: 'Rat', type: 'NPC', mapName: 'Cave' },
      { id: 'b', label: 'Bat', type: 'NPC', mapName: 'Cave' },
    ];
    const fixture = TestBed.createComponent(AddTokenPanel);
    fixture.componentRef.setInput('isGm', true);
    fixture.componentRef.setInput('players', [alice]);
    fixture.componentRef.setInput('importable', importable);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const imported: string[][] = [];
    providedBoardActions().importTokens.mockImplementation((ids) => imported.push(ids));
    expect(root.querySelector('fieldset.import')).toBeNull();

    fixture.componentRef.setInput('start', { mode: 'COPY' });
    fixture.detectChanges();
    expect(root.querySelector('fieldset.import legend')?.textContent?.trim()).toBe(
      'Copy from other maps',
    );
    expect(root.querySelector('input[aria-label="Name"]')).toBeNull();
    const boxes = root.querySelectorAll<HTMLInputElement>('input[type=checkbox]');
    expect(boxes.length).toBe(2);
    const copy = [...root.querySelectorAll('button')].find(
      (b) => b.textContent?.trim() === 'Copy to this map',
    ) as HTMLButtonElement;
    expect(copy.disabled).toBe(true);

    boxes[1].click();
    fixture.detectChanges();
    expect(copy.disabled).toBe(false);
    copy.click();
    expect(imported).toEqual([['b']]);

    // Back to adding with New NPC.
    fixture.componentRef.setInput('start', { mode: 'NPC' });
    fixture.detectChanges();
    expect(root.querySelector('fieldset.import')).toBeNull();
    expect(root.querySelector('legend')?.textContent?.trim()).toBe('New NPC');
  });

  it('heads the form with the type, whatever name is typed', () => {
    const fixture = TestBed.createComponent(AddTokenPanel);
    fixture.componentRef.setInput('isGm', true);
    fixture.componentRef.setInput('players', [alice]);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const heading = () => root.querySelector('legend')?.textContent?.trim();
    expect(heading()).toBe('New PC');

    fixture.componentRef.setInput('start', { mode: 'NPC' });
    fixture.detectChanges();
    expect(heading()).toBe('New NPC');

    const name = root.querySelector('input[maxlength]') as HTMLInputElement;
    name.value = 'Orc';
    name.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(heading()).toBe('New NPC');
  });

  it('asks who controls a new PC right after its name, and offers no sheet file (From file does)', () => {
    const fixture = TestBed.createComponent(AddTokenPanel);
    fixture.componentRef.setInput('isGm', true);
    fixture.componentRef.setInput('players', [alice]);
    fixture.componentRef.setInput('start', { mode: 'PC' });
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const labels = [...root.querySelectorAll('fieldset > label.field')].map(
      (l) => l.textContent?.trim().split(/\s/)[0],
    );
    expect(labels.slice(0, 3)).toEqual(['Name', 'Controlled', 'Description']);
    const order = [...root.querySelectorAll('app-image-color-selector, .actions')].map(
      // The buttons' own class, not the one that keeps them in sight.
      (e) => [...e.classList].find((c) => c !== 'sticky-actions') ?? e.tagName.toLowerCase(),
    );
    expect(order).toEqual(['app-image-color-selector', 'actions']);
    expect(root.querySelector('input[type=file][accept*=yaml]')).toBeNull(); // the picture's file input stays
    expect(root.textContent).not.toContain('Upload sheet');
  });

  it('closes without adding anything on Cancel', () => {
    const fixture = TestBed.createComponent(AddTokenPanel);
    fixture.componentRef.setInput('isGm', true);
    fixture.componentRef.setInput('players', [alice]);
    fixture.componentRef.setInput('start', { mode: 'NPC' });
    fixture.detectChanges();
    let cancelled = 0;
    const added: NewToken[] = [];
    fixture.componentInstance.cancelled.subscribe(() => cancelled++);
    providedBoardActions().addToken.mockImplementation(async (t) => void added.push(t));
    const root = fixture.nativeElement as HTMLElement;
    [...root.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Cancel')!.click();
    expect(cancelled).toBe(1);
    expect(added).toEqual([]);
  });

  it('picks the player a new PC is for under Controlled by, and adds it for them', () => {
    const bob: Participant = { ...alice, id: 'bob', displayName: 'Bob' };
    const fixture = TestBed.createComponent(AddTokenPanel);
    fixture.componentRef.setInput('isGm', true);
    fixture.componentRef.setInput('players', [alice, bob]);
    fixture.componentRef.setInput('start', { mode: 'PC', owner: 'bob' });
    fixture.detectChanges();
    const added: NewToken[] = [];
    providedBoardActions().addToken.mockImplementation(async (t) => void added.push(t));
    const root = fixture.nativeElement as HTMLElement;
    const select = [...root.querySelectorAll('label.field')]
      .find((l) => l.textContent?.trim().startsWith('Controlled by'))!
      .querySelector('select') as HTMLSelectElement;
    expect(select.selectedOptions[0].textContent?.trim()).toBe('Bob');

    const name = root.querySelector('input[aria-label=Name]') as HTMLInputElement;
    name.value = 'Lina';
    name.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    [...root.querySelectorAll('button')]
      .find((b) => b.textContent?.trim() === 'Add to board')!
      .click();
    expect(added).toMatchObject([{ type: 'PC', label: 'Lina', ownerParticipantId: 'bob' }]);
  });

  it('starts with the type picked with the New PC or New NPC button, with the cursor in the name', () => {
    const fixture = TestBed.createComponent(AddTokenPanel);
    fixture.componentRef.setInput('isGm', true);
    fixture.componentRef.setInput('players', [alice]);
    fixture.autoDetectChanges();
    document.body.appendChild(fixture.nativeElement);
    const root = fixture.nativeElement as HTMLElement;

    fixture.componentRef.setInput('start', { mode: 'NPC' });
    fixture.detectChanges();
    expect(root.querySelector('legend')?.textContent?.trim()).toBe('New NPC');
    expect(root.textContent).not.toContain('Type');
    // An NPC has no owner to choose, so the form has no dropdown at all.
    expect(root.querySelector('select')).toBeNull();
    expect(document.activeElement).toBe(root.querySelector('input[aria-label="Name"]'));
    root.remove();
  });

  it('shows no import box for players', () => {
    const fixture = TestBed.createComponent(AddTokenPanel);
    fixture.componentRef.setInput('isGm', false);
    fixture.componentRef.setInput('players', [alice]);
    fixture.componentRef.setInput('importable', [
      { id: 'a', label: 'Rat', type: 'NPC', mapName: 'Cave' },
    ]);
    fixture.componentRef.setInput('start', { mode: 'COPY' });
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).querySelector('fieldset.import')).toBeNull();
  });

  describe('importing a sheet file', () => {
    async function importing(isGm: boolean, text: string) {
      const fixture = TestBed.createComponent(AddTokenPanel);
      fixture.componentRef.setInput('isGm', isGm);
      fixture.componentRef.setInput('players', [alice]);
      fixture.componentRef.setInput('start', {
        mode: 'IMPORT',
        file: new File([text], 'orc.yaml'),
      });
      fixture.detectChanges();
      await new Promise((resolve) => setTimeout(resolve));
      fixture.detectChanges();
      const emitted: NewToken[] = [];
      providedBoardActions().addToken.mockImplementation(async (t) => void emitted.push(t));
      const root = fixture.nativeElement as HTMLElement;
      const add = [...root.querySelectorAll('button')].find(
        (b) => b.textContent?.trim() === 'Add to board',
      ) as HTMLButtonElement;
      return { fixture, root, emitted, add };
    }

    it('fills in the type and name from the file and adds every token with its sheet', async () => {
      const { fixture, root, emitted, add } = await importing(
        true,
        'type: NPC\nname: Orc [1-3]\nstats:\n  STR: 14\nhp:\n  total: 11\n',
      );
      expect(root.textContent).toContain('Sheet: orc.yaml');
      expect((root.querySelector('input[aria-label=Name]') as HTMLInputElement).value).toBe(
        'Orc [1-3]',
      );
      expect((root.querySelector('select') as HTMLSelectElement).value).toBe('NPC');
      add.click();
      fixture.detectChanges();
      expect(emitted).toMatchObject([
        {
          type: 'NPC',
          label: 'Orc [1-3]',
          sheet: { stats: { STR: 14 }, skills: {}, hp: { total: 11, locations: {} } },
        },
      ]);
    });

    it('adds the NPC file of a player as a PC, and says what it left out', async () => {
      const player = await importing(
        false,
        'type: NPC\nname: Orc\nstats:\n  STR: lots\n  POW: 9\n',
      );
      expect(player.root.querySelector('[role=status]')?.textContent).toContain(
        'Left out: type NPC (players add PCs), STR lots.',
      );
      player.add.click();
      expect(player.emitted).toMatchObject([
        { type: 'PC', label: 'Orc', sheet: { stats: { POW: 9 } } },
      ]);
    });

    it('refuses a file that is not a sheet file', async () => {
      const broken = await importing(true, '- a list');
      expect(broken.root.querySelector('[role=alert]')?.textContent).toContain(
        'The file must list',
      );
      expect(broken.add.disabled).toBe(true);
    });
  });
});
