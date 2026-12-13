import { HttpErrorResponse } from '@angular/common/http';
import { computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, withHashLocation } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { provideBoardStore } from '../../testing/board-store';
import { unzip } from '../../testing/zip';
import { MapState } from '../core/models';
import { setTabParticipant } from '../core/tab-login';
import { ObjectRenderer } from '../objects/object-renderer';
import { ObjectGeneratorPage } from './object-generator-page';
import { NoticeService } from '../ui/notices';

const S = 70;
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);

/** A map of 30 by 20 squares with its objects area over the bottom right, as maps start. */
const mapOf = (id: string, name: string, objects: object[] = []): MapState =>
  ({
    id,
    name,
    originX: 0,
    originY: 0,
    worldWidth: 30 * S,
    worldHeight: 20 * S,
    pcArea: null,
    npcArea: null,
    objectArea: { x: 15 * S, y: 10 * S, width: 15 * S, height: 4 * S },
    objects,
  }) as unknown as MapState;

/** The page as a GM, a player or a visitor in no campaign ({@code null}) sees it, with two maps or a loading board. */
function render(role: 'GM' | 'PLAYER' | null, loaded = true) {
  const maps = signal<MapState[] | null>(
    loaded ? [mapOf('m1', 'Forest'), mapOf('m2', 'Cave')] : null,
  );
  const shown = signal('m1');
  const board = computed(() => (maps() ? { maps: maps()! } : null));
  const store = {
    me: signal(role && { role }),
    isGm: signal(role === 'GM'),
    board,
    activeMap: computed(() => maps()?.find((m) => m.id === shown()) ?? null),
    restore: vi.fn(async () => true),
    importObjects: vi.fn(
      async (_file: File, _x: number, _y: number, _corner: boolean, _mapId: string) => 1,
    ),
  };
  const renderer = {
    preview: vi.fn(() => true),
    png: vi.fn(async () => PNG),
    ready: vi.fn(async () => undefined),
  };
  TestBed.configureTestingModule({
    providers: [
      provideRouter([], withHashLocation()),
      ...provideBoardStore(store),
      { provide: ObjectRenderer, useValue: renderer },
    ],
  });
  const fixture = TestBed.createComponent(ObjectGeneratorPage);
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  const button = (text: string) =>
    [...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === text);
  const click = (text: string) => {
    button(text)!.click();
    fixture.detectChanges();
  };
  /** Presses Add to Map and waits until it is done with it. */
  const addToMap = async () => {
    click('Add to Map');
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(button('Adding...')).toBeUndefined();
    });
  };
  /** The newest notice of the kind, told by the page. */
  const told = (kind: 'success' | 'error') =>
    TestBed.inject(NoticeService)
      .notices()
      .filter((n) => n.kind === kind)
      .at(-1)?.text;
  const said = () => told('success');
  const problem = () => told('error');
  const set = () => el.querySelectorAll('.set li').length;
  return { fixture, el, store, renderer, maps, shown, button, click, addToMap, said, problem, set };
}

describe('adding the set to the map', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => {
    setTabParticipant(null);
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  it.each([null, 'PLAYER'] as const)('is not offered to %s', (role) => {
    const { button, click, el } = render(role);
    click('Add to the set');
    expect(button('Add to Map')).toBeUndefined();
    expect(button('Download zip')!.className).toContain('primary');
    expect(el.querySelector('.set')!.textContent).not.toContain('Add to Map');
  });

  it('is offered to a GM, for the map shown, once there is something in the set', () => {
    const { button, click, shown, fixture } = render('GM');
    expect(button('Add to Map')!.disabled).toBe(true);
    expect(button('Add to Map')!.title).toBe('Add objects to the set first');

    click('Add to the set');
    expect(button('Add to Map')!.disabled).toBe(false);
    expect(button('Add to Map')!.title).toBe('Add it to Forest, the map shown on the board');
    expect(button('Download zip')!.className).not.toContain('primary');

    click('Add to the set');
    shown.set('m2');
    fixture.detectChanges();
    expect(button('Add to Map')!.title).toBe('Add all 2 to Cave, the map shown on the board');
  });

  it('waits for the board', () => {
    const { button, click } = render('GM', false);
    click('Add to the set');
    expect(button('Add to Map')!.disabled).toBe(true);
    expect(button('Add to Map')!.title).toBe('The board is still loading');
  });

  it('sends the set as the zip it downloads as, to the objects area, keeps it and says so', async () => {
    const { store, click, addToMap, said, set, renderer } = render('GM');
    click('Add to the set');
    click('Effects');
    click('Add to the set');

    await addToMap();

    expect(store.importObjects).toHaveBeenCalledTimes(1);
    const [file, x, y, corner, mapId] = store.importObjects.mock.calls[0];
    expect([x, y, corner, mapId]).toEqual([15 * S, 10 * S, true, 'm1']);
    expect(file.name).toBe('Objects.objects.zip');
    // The tree's trunk beneath the tokens and its crown over them; the darkness has no picture.
    expect(renderer.png).toHaveBeenCalledTimes(2);
    const files = unzip(new Uint8Array(await file.arrayBuffer()));
    expect([...files.keys()]).toEqual([
      'objects.json',
      'images/Tree.png',
      'images/Tree overhead.png',
    ]);
    const json = JSON.parse(new TextDecoder().decode(files.get('objects.json')));
    expect(json.objects.map((o: { name: string }) => o.name)).toEqual(['Tree', 'Darkness']);
    expect(set()).toBe(2);
    expect(said()).toBe('Added 2 objects to Forest, hidden from the players.');
  });

  it('names a single object', async () => {
    const { click, addToMap, said } = render('GM');
    click('Add to the set');
    await addToMap();
    expect(said()).toBe('Added Tree to Forest, hidden from the players.');
  });

  it('lands where the objects already there leave room', async () => {
    const { store, maps, click, addToMap } = render('GM');
    click('Add to the set');
    const there = { x: 19 * S, y: 12 * S, width: 8, height: 4, rotation: 0 };
    maps.set([mapOf('m1', 'Forest', [there])]);

    await addToMap();

    const [, x, y] = store.importObjects.mock.calls[0];
    expect([x, y]).toEqual([23 * S, 10 * S]);
  });

  it('goes to the map shown when pressed, also when another is shown while it is drawn', async () => {
    const { store, shown, renderer, click, addToMap, said } = render('GM');
    click('Add to the set');
    renderer.png.mockImplementation(async () => {
      shown.set('m2');
      return PNG;
    });

    await addToMap();

    expect(store.importObjects.mock.calls[0][4]).toBe('m1');
    expect(said()).toContain('to Forest');
  });

  it('does one thing at a time', async () => {
    const { fixture, store, button, renderer, click } = render('GM');
    const drawing: ((png: typeof PNG) => void)[] = [];
    renderer.png.mockImplementation(() => new Promise((resolve) => drawing.push(resolve)));
    click('Add to the set');
    click('Add to Map');
    expect(button('Adding...')!.disabled).toBe(true);
    expect(button('Download zip')!.disabled).toBe(true);

    // Each picture drawn as it is asked for.
    await vi.waitFor(() => {
      drawing.splice(0).forEach((done) => done(PNG));
      expect(store.importObjects).toHaveBeenCalledTimes(1);
    });
    await fixture.whenStable();
    fixture.detectChanges();
    expect(button('Add to Map')!.disabled).toBe(false);
  });

  it.each([
    [
      new HttpErrorResponse({ status: 400, error: { message: 'Too many objects' } }),
      'Could not upload the objects: Too many objects',
    ],
    [
      new HttpErrorResponse({ status: 0 }),
      'Could not upload the objects: the server cannot be reached',
    ],
  ])('tells why the server did not take it, and keeps the set', async (refusal, text) => {
    const { store, click, addToMap, said, problem, set } = render('GM');
    click('Add to the set');
    store.importObjects.mockRejectedValueOnce(refusal);

    await addToMap();
    expect(problem()).toBe(text);
    expect(said()).toBeUndefined();
    expect(set()).toBe(1);

    await addToMap();
    expect(said()).toContain('Added Tree');
  });

  it('sends nothing when a picture cannot be drawn', async () => {
    const { store, renderer, click, addToMap, problem } = render('GM');
    click('Add to the set');
    renderer.png.mockRejectedValueOnce(new Error('This browser cannot draw the pictures'));

    await addToMap();

    expect(problem()).toBe('This browser cannot draw the pictures');
    expect(store.importObjects).not.toHaveBeenCalled();
  });

  it('restores the login after a reload of a tab in a campaign, and only there', () => {
    expect(render(null).store.restore).not.toHaveBeenCalled();
    TestBed.resetTestingModule();

    setTabParticipant('p1');
    expect(render(null).store.restore).toHaveBeenCalledTimes(1);
  });
});
