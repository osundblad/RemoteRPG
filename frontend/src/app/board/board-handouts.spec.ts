import { boardErrors } from '../../testing/board-store';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { Subject } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { PICTURE_CHANGED_SINCE, PictureUploads } from '../uploads/picture-uploads.service';
import { BoardStore } from '../core/board.store';
import { CampaignImages } from '../core/commands/campaign-images';
import { HandoutCommands, HandoutTexts } from '../core/commands/handout-commands';
import { HandoutReads } from '../core/handout-reads';
import { DiscordChannel } from '../core/discord-channel.service';
import { DiscordSettings, Handout, Participant } from '../core/models';
import { PictureSizes } from '../core/picture-sizes';
import { BoardHandouts, readerPlace } from './board-handouts';
import { HandoutWindow } from './handout-window';
import { NoticeService } from '../ui/notices';

function handout(id: string, title: string, changed: Partial<Handout> = {}): Handout {
  return {
    id,
    title,
    playerText: 'for players',
    gmText: 'for the GM',
    imageId: null,
    revealed: false,
    toAll: true,
    players: [],
    shownAt: null,
    ...changed,
  };
}

const participants: Participant[] = [
  { id: 'p-gm', displayName: 'Gwen', role: 'GM', presence: 'CONNECTED' },
  { id: 'p-ann', displayName: 'Ann', role: 'PLAYER', presence: 'CONNECTED' },
  { id: 'p-bo', displayName: 'Bo', role: 'PLAYER', presence: 'CONNECTED' },
  { id: 'p-cy', displayName: 'Cy', role: 'PLAYER', presence: 'DISCONNECTED' },
];

describe('readerPlace', () => {
  const viewport = { width: 1400, height: 1000 };
  const covered = { left: 300, right: 100 };

  it('puts a window without a picture in the middle of the board between the panels, near the top', () => {
    expect(readerPlace(covered, viewport, null, 0)).toEqual({ x: 610, y: 100, width: 380 });
  });

  it('fits a window to its picture: as wide as the picture, a tall one by the height, a wide one by the board', () => {
    expect(readerPlace(covered, viewport, { width: 400, height: 300 }, 0).width).toBe(420);
    // 60% of the height, 600 pixels, at 1:2 is 300 wide; no window is narrower than 320.
    expect(readerPlace(covered, viewport, { width: 1000, height: 2000 }, 0).width).toBe(320);
    // 70% of the 1000 pixels of board in sight.
    expect(readerPlace(covered, viewport, { width: 4000, height: 1000 }, 0).width).toBe(700);
  });

  it('staggers the windows opened while others are', () => {
    const first = readerPlace(covered, viewport, null, 0);
    const third = readerPlace(covered, viewport, null, 2);

    expect([third.x - first.x, third.y - first.y]).toEqual([56, 56]);
  });
});

describe('BoardHandouts', () => {
  function setup(handouts: Handout[], isGm = true) {
    const store = {
      me: signal({ sessionId: 's1' }),
      requireSessionId: () => 's1',
      viewAsPlayers: signal(false),
      board: signal({ handouts }),
      isGm: signal(isGm),
      imageUrl: (id: string) => `/img/${id}`,
      openedHandouts: new Subject<Handout>(),
      maySaveTexts: () => true,
      boardIsCurrent: () => true,
      boardOfGm: signal(isGm),
      ...boardErrors(),
    };
    const commands = {
      add: vi.fn(),
      update: vi.fn(),
      flush: vi.fn(),
      leave: vi.fn(),
      unsavedOf: vi.fn((): HandoutTexts | null => null),
      heldOf: () => null,
      settleUnsaved: vi.fn(),
      unsavedWhy: () => 'away',
      allSaved: vi.fn(() => true),
      open: vi.fn(() => true),
      remove: vi.fn(),
    };
    const images = {
      listHandoutImages: vi.fn(() => Promise.resolve([])),
      uploadImage: vi.fn(() => Promise.resolve('img9')),
    };
    const reads = { read: vi.fn() };
    const sizes = { sizeOf: vi.fn(() => Promise.resolve({ width: 400, height: 300 })) };
    const discord = { settings: signal<DiscordSettings | null>(null) };
    TestBed.configureTestingModule({
      providers: [
        { provide: DiscordChannel, useValue: discord },
        { provide: BoardStore, useValue: store },
        { provide: HandoutCommands, useValue: commands },
        { provide: CampaignImages, useValue: images },
        { provide: HandoutReads, useValue: reads },
        { provide: PictureSizes, useValue: sizes },
      ],
    });
    const fixture = TestBed.createComponent(BoardHandouts);
    fixture.componentRef.setInput('handouts', handouts);
    fixture.componentRef.setInput('isGm', isGm);
    fixture.componentRef.setInput('participants', participants);
    fixture.detectChanges();
    const manager = fixture.componentInstance;
    const windows = () => {
      fixture.detectChanges();
      return fixture.debugElement
        .queryAll(By.directive(HandoutWindow))
        .map((d) => d.componentInstance as HandoutWindow);
    };
    const deleted: { undoId: string; label: string; again: (undoId: string) => void }[] = [];
    manager.deleted.subscribe((d) => deleted.push(d));
    const settle = async () => {
      await new Promise((resolve) => setTimeout(resolve));
      fixture.detectChanges();
    };
    return {
      fixture,
      manager,
      windows,
      store,
      commands,
      images,
      reads,
      sizes,
      deleted,
      settle,
      discord,
    };
  }

  describe('for the GM', () => {
    it('opens an editor per handout, once, the last used on top', () => {
      const { manager, windows } = setup([handout('a', 'Altar'), handout('b', 'Bridge')]);

      manager.open('a');
      manager.open('b');
      manager.open('a');

      const open = windows();
      expect(open.map((w) => w.handout().id)).toEqual(['a', 'b']);
      expect(open.every((w) => w.isGm())).toBe(true);
      expect(open[0].zIndex()).toBeGreaterThan(open[1].zIndex());
      expect(open[1].startX()).toBeGreaterThan(open[0].startX());
    });

    it('makes a recap of a past session, posted in Discord when the channel takes messages and posts handouts', () => {
      const { manager, commands, discord } = setup([]);

      manager.addRecap({ recapOf: '2026-12-20T18:00:00Z', title: 'Recap of Sun 20 Dec' });
      discord.settings.set({
        available: true,
        connected: true,
        stoppedAt: null,
        options: { handouts: true },
      } as unknown as DiscordSettings);
      manager.addRecap({ recapOf: '2026-12-13T18:00:00Z', title: 'Recap of Sun 13 Dec' });
      discord.settings.update((d) => ({ ...d!, options: { ...d!.options, handouts: false } }));
      manager.addRecap({ recapOf: '2026-12-06T18:00:00Z', title: 'Recap of Sun 6 Dec' });

      expect(
        commands.add.mock.calls.map(([c]) => [c.title, c.recapOf, c.discordPost, !!c.id]),
      ).toEqual([
        ['Recap of Sun 20 Dec', '2026-12-20T18:00:00Z', false, true],
        ['Recap of Sun 13 Dec', '2026-12-13T18:00:00Z', true, true],
        ['Recap of Sun 6 Dec', '2026-12-06T18:00:00Z', false, true],
      ]);
    });

    it('makes a new handout with a name of its own and opens it, with the title selected, once the page has it', () => {
      const { manager, commands, fixture, windows } = setup([
        handout('a', 'Handout'),
        handout('b', 'handout 2'),
      ]);

      manager.add();

      const [{ id, title }] = commands.add.mock.calls[0];
      expect(title).toBe('Handout 3');
      // The page gives the new handout on its next round of change detection, after add() is done.
      fixture.componentRef.setInput('handouts', [
        handout('a', 'Handout'),
        handout('b', 'handout 2'),
        handout(id, title),
      ]);
      const [editor] = windows();
      expect(editor.handout().id).toBe(id);
      expect(editor.focusTitle()).toBe(true);
    });

    it('shows an editor anew as the board of the GM is loaded, with what it says there', () => {
      const { fixture, manager, windows, store } = setup([handout('h1', 'Letter', { gmText: '' })]);
      store.boardOfGm.set(false);
      manager.open('h1');
      expect(windows()).toEqual([]);
      fixture.componentRef.setInput('handouts', [handout('h1', 'Letter', { gmText: 'Forged' })]);
      store.boardOfGm.set(true);
      windows();
      const texts = (fixture.nativeElement as HTMLElement).querySelectorAll('textarea');
      expect([...texts].map((t) => t.value)).toContain('Forged');
    });

    it('reveals no handout from the list with a text that is not saved, but hides it', () => {
      const { manager, commands } = setup([handout('h1', 'Letter')]);
      commands.allSaved.mockReturnValue(false);
      manager.setRevealed('h1', true);
      expect(commands.update).not.toHaveBeenCalled();
      manager.setRevealed('h1', false);
      expect(commands.update).toHaveBeenCalledWith({ handoutId: 'h1', revealed: false });
    });

    it('has the GM save or discard what could not be saved', () => {
      const { fixture, manager, windows, commands } = setup([handout('h1', 'Letter')]);
      commands.unsavedOf.mockReturnValue({ playerText: 'Dear Sir' });
      manager.open('h1');
      windows();
      const host = fixture.nativeElement as HTMLElement;
      expect(host.querySelector('textarea')!.value).toBe('Dear Sir');
      host.querySelectorAll<HTMLButtonElement>('app-unsaved-text button').forEach((b) => b.click());
      expect(commands.settleUnsaved.mock.calls).toEqual([
        ['h1', 'save'],
        ['h1', 'discard'],
      ]);
    });

    it('saves what was typed as a field is left, and has what waits go at once as the window is closed', () => {
      const { fixture, manager, windows, commands } = setup([handout('h1', 'Letter')]);
      manager.open('h1');
      const [window] = windows();

      (fixture.nativeElement as HTMLElement)
        .querySelector('app-handout-window textarea')!
        .dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
      expect(commands.leave.mock.calls).toEqual([['h1']]);
      expect(commands.flush).not.toHaveBeenCalled();

      window.closed.emit();
      expect(commands.flush.mock.calls).toEqual([['h1']]);
    });

    it('tells of no players a handout was opened for when it was not', () => {
      const { manager, windows, commands } = setup([handout('h1', 'Letter')]);
      const told = vi.spyOn(TestBed.inject(NoticeService), 'info');
      commands.open.mockReturnValue(false);
      manager.open('h1');
      windows()[0].openForPlayers.emit();
      expect(told).not.toHaveBeenCalled();
    });

    it('reveals and hides a handout as it is', () => {
      const { manager, commands } = setup([handout('a', 'Altar', { players: ['p-ann'] })]);

      manager.setRevealed('a', true);

      expect(commands.update).toHaveBeenCalledExactlyOnceWith({ handoutId: 'a', revealed: true });
    });

    it('opens a handout for the players and tells how many of those it is for are here', () => {
      const { manager, commands } = setup([
        handout('a', 'Letter'),
        handout('b', 'Map', { toAll: false, players: ['p-bo', 'p-cy'] }),
        handout('c', 'Ring', { toAll: false, players: ['p-cy'] }),
      ]);

      const told = () =>
        TestBed.inject(NoticeService)
          .notices()
          .map((n) => n.text)
          .at(-1);
      manager.openForPlayers('a');
      expect(commands.open).toHaveBeenCalledWith('a');
      expect(told()).toBe('Letter opened for 2 players');

      manager.openForPlayers('b');
      expect(told()).toBe('Map opened for 1 player');

      manager.openForPlayers('c');
      expect(told()).toBe(
        'Ring revealed: none of its players is here now, they find it in their Handouts',
      );
    });

    it('deletes a handout at once, closing its window, for the page to offer Undo and then Redo', () => {
      const { manager, commands, windows, deleted } = setup([handout('a', 'Altar')]);
      manager.open('a');

      manager.delete('a');

      const [[id, undoId]] = commands.remove.mock.calls;
      expect(id).toBe('a');
      expect(deleted).toEqual([{ undoId, label: 'Altar', again: expect.any(Function) }]);
      expect(commands.flush).toHaveBeenCalledWith('a');
      expect(windows()).toEqual([]);
      // Redone, the same handout is deleted again under the new undo id.
      deleted[0].again('u2');
      expect(commands.remove).toHaveBeenLastCalledWith('a', 'u2');
    });

    it('uploads a picture as a handout picture and gives it to the handout', async () => {
      const { manager, windows, images, commands, settle } = setup([handout('a', 'Altar')]);
      manager.open('a');
      const file = new File(['x'], 'letter.png');

      windows()[0].fileChosen.emit(file);
      await settle();

      expect(images.uploadImage).toHaveBeenCalledWith(file, 'HANDOUT');
      expect(commands.update).toHaveBeenCalledWith({ handoutId: 'a', imageId: 'img9' });
    });

    it.each([
      ['still has the smaller one', 'img9', true],
      ['has another picture since', 'other', false],
    ])('gives back the original when asked, if the handout %s', async (_when, now, given) => {
      const { fixture, store, manager, windows, images, commands, settle } = setup([
        { ...handout('a', 'Altar'), imageId: 'img9' },
      ]);
      const small = new File(['x'], 'letter.jpg');
      vi.spyOn(TestBed.inject(PictureUploads), 'lighter').mockResolvedValue(small);
      manager.open('a');
      windows()[0].fileChosen.emit(new File(['xxx'], 'letter.png'));
      await settle();
      expect(images.uploadImage).toHaveBeenCalledWith(small, 'HANDOUT');

      // The board counts, not what this page was given last: the GM may have left it since.
      fixture.destroy();
      store.board.set({ handouts: [{ ...handout('a', 'Altar'), imageId: now }] });
      images.uploadImage.mockResolvedValueOnce('original');
      const notices = TestBed.inject(NoticeService);
      notices.act(notices.notices()[0].id);
      await new Promise((resolve) => setTimeout(resolve));
      const update = expect(commands.update);
      (given ? update : update.not).toHaveBeenCalledWith({ handoutId: 'a', imageId: 'original' });
      const told = notices.notices().some((n) => n.text === PICTURE_CHANGED_SINCE);
      expect(told).toBe(!given);
    });

    it('takes a file chosen while the original of the one before is uploaded', async () => {
      const { store, manager, windows, images, commands, settle } = setup([
        { ...handout('a', 'Altar'), imageId: 'img9' },
      ]);
      const lighter = vi.spyOn(TestBed.inject(PictureUploads), 'lighter');
      lighter.mockResolvedValueOnce(new File(['x'], 'a.jpg')).mockResolvedValue(null);
      manager.open('a');
      windows()[0].fileChosen.emit(new File(['xxx'], 'a.png'));
      await settle();
      expect(store.board().handouts[0].imageId).toBe('img9');

      const uploaded: ((id: string) => void)[] = [];
      images.uploadImage.mockImplementation(() => new Promise((resolve) => uploaded.push(resolve)));
      const notices = TestBed.inject(NoticeService);
      notices.act(notices.notices()[0].id);
      windows()[0].fileChosen.emit(new File(['x'], 'b.png'));
      await settle();
      uploaded[0]('original of a');
      await settle();
      uploaded[1]('b');
      await settle();
      expect(commands.update.mock.calls.map(([c]) => c.imageId)).toEqual([
        'img9',
        'original of a',
        'b',
      ]);
      expect(notices.notices().map((n) => n.text)).toEqual([]);
    });

    it('leaves a picture taken away while another was uploaded', async () => {
      const { manager, windows, images, commands, settle } = setup([handout('a', 'Altar')]);
      let uploaded!: (id: string) => void;
      images.uploadImage.mockReturnValueOnce(new Promise((resolve) => (uploaded = resolve)));
      manager.open('a');
      windows()[0].fileChosen.emit(new File(['x'], 'letter.png'));
      await settle();
      windows()[0].changed.emit({ imageId: null });
      uploaded('late');
      await settle();
      expect(commands.update.mock.calls).toEqual([[{ handoutId: 'a', imageId: null }]]);
    });

    it('tells when the picture could not be uploaded', async () => {
      const { manager, windows, images, store, settle } = setup([handout('a', 'Altar')]);
      images.uploadImage.mockRejectedValue(new Error('too large'));
      manager.open('a');

      windows()[0].fileChosen.emit(new File(['x'], 'letter.png'));
      await settle();

      expect(store.latestError()?.text).toContain('handout picture');
    });

    it('closes the window of a handout deleted elsewhere, and every window on a switch to the Player view', () => {
      const { manager, windows, fixture } = setup([handout('a', 'Altar'), handout('b', 'Bridge')]);
      manager.open('a');
      manager.open('b');

      fixture.componentRef.setInput('handouts', [handout('b', 'Bridge')]);
      expect(windows().map((w) => w.handout().id)).toEqual(['b']);

      fixture.componentRef.setInput('isGm', false);
      expect(windows()).toEqual([]);
    });

    it('does not pop up what the GM opened for the players', async () => {
      const { store, windows, settle } = setup([handout('a', 'Altar', { revealed: true })]);

      store.openedHandouts.next(handout('a', 'Altar', { revealed: true }));
      await settle();

      expect(windows()).toEqual([]);
    });
  });

  describe('for a player', () => {
    const letter = handout('a', 'Letter', { revealed: true, imageId: 'img1', gmText: null });

    it('pops up what the GM opened, fitted to its picture, and counts it read', async () => {
      const { store, windows, sizes, reads, settle } = setup([letter], false);

      store.openedHandouts.next(letter);
      await settle();

      const [reader] = windows();
      expect(sizes.sizeOf).toHaveBeenCalledWith('/img/img1');
      expect(reader.isGm()).toBe(false);
      expect(reader.width()).toBe(420);
      expect(reads.read).toHaveBeenCalledWith(letter);
    });

    it('brings a handout already open to the front and flashes it, rather than opening it twice', async () => {
      const other = handout('b', 'Map', { revealed: true });
      const { store, manager, windows, settle } = setup([letter, other], false);
      manager.open('a');
      await settle();
      manager.open('b');
      await settle();

      store.openedHandouts.next(letter);
      store.openedHandouts.next(letter);
      await settle();

      const open = windows();
      expect(open.map((w) => w.handout().id)).toEqual(['a', 'b']);
      expect(open[0].flash()).toBe(2);
      expect(open[0].zIndex()).toBeGreaterThan(open[1].zIndex());
    });

    it('waits until the pointer is let go of, not to pop up in the middle of a drag', async () => {
      const { store, windows, settle } = setup([letter], false);
      window.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1 }));

      store.openedHandouts.next(letter);
      await settle();
      expect(windows()).toEqual([]);

      window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1 }));
      await settle();
      expect(windows().map((w) => w.handout().id)).toEqual(['a']);
    });

    it('pops up what waited when the browser window loses the focus in the middle of a press', async () => {
      const { store, windows, settle } = setup([letter], false);
      window.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1 }));
      store.openedHandouts.next(letter);

      window.dispatchEvent(new Event('blur'));
      await settle();

      expect(windows().map((w) => w.handout().id)).toEqual(['a']);
    });

    it('opens one from the list as a reader, without measuring a picture it has not got', async () => {
      const text = handout('b', 'Note', { revealed: true });
      const { manager, windows, sizes, settle } = setup([text], false);

      manager.open('b');
      await settle();

      expect(sizes.sizeOf).not.toHaveBeenCalled();
      expect(windows()[0].width()).toBe(380);
    });
  });
});
