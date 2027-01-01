import { HttpErrorResponse } from '@angular/common/http';
import { computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FloorTextures } from '../../backgrounds/floor-textures.service';
import { Floor, ImageInfo, LibraryImage, MapState } from '../../core/models';
import { floor } from '../../../testing/pixi-board';
import { boardErrors, provideBoardStore } from '../../../testing/board-store';
import { BoardFloors } from './board-floors';
import { PicturePrompt } from '../../uploads/picture-prompt.service';
import { PictureUploads } from '../../uploads/picture-uploads.service';
import { tellTokensAdded } from '../../core/token-maker-tab';
import { NoticeService } from '../../ui/notices';
import { BoardSelection } from './board-selection';
import { BoardUndo } from './board-undo';

const image = (id: string, extra: Partial<ImageInfo> = {}): ImageInfo => ({
  id,
  name: id,
  folder: '',
  type: 'FLOOR',
  contentType: 'image/webp',
  createdAt: '',
  ...extra,
});

describe('BoardFloors', () => {
  const made = new File(['x'], 'Wooden planks.webp', { type: 'image/webp' });
  const points = [0, 0, 70, 0, 70, 70];

  const maker = {
    make: vi.fn((_material: string) => Promise.resolve(made)),
    widthOf: vi.fn((_url: string) => Promise.resolve(1024)),
  };

  beforeEach(() => {
    maker.make.mockReset().mockResolvedValue(made);
    maker.widthOf.mockReset().mockResolvedValue(1024);
  });

  function setup(textures: ImageInfo[] = [], floors: Floor[] = []) {
    const map = signal({ id: 'm1', floors } as unknown as MapState);
    const store = {
      me: signal({ sessionId: 's1' }),
      isGm: signal(true),
      requireSessionId: () => 's1',
      viewAsPlayers: signal(false),
      boardIsCurrent: signal(true),
      activeMap: map,
      board: computed(() => ({ maps: [map()] })),
      activeMapId: computed(() => map()?.id),
      seesAsGm: signal(true),
      ...boardErrors(),
      imageUrl: (id: string) => `/images/${id}`,
      listFloorImages: vi.fn(async () => textures),
      uploadFloorTexture: vi.fn(async (_file: File, _builtin: string) => 'made-1'),
      uploadImage: vi.fn(async (_file: File, _type: string) => 'up-1'),
      useLibraryImage: vi.fn(async () => image('lib-1', { name: 'Marble' })),
      deleteFloorTexture: vi.fn(async (_id: string) => undefined),
      addFloor: vi.fn(),
      // As the real one does: shown at once.
      updateFloor: vi.fn((f: Floor) =>
        map.update((m) => ({ ...m, floors: m.floors!.map((g) => (g.id === f.id ? f : g)) })),
      ),
      reorderFloors: vi.fn(),
      removeFloor: vi.fn(),
    };
    const selection = {
      selectedId: signal<string | null>(null),
      selectedObjectId: signal<string | null>(null),
      selectToken: vi.fn(),
    };
    const undo = { rememberAdded: vi.fn(), floorEdited: vi.fn(), deleted: vi.fn() };
    TestBed.configureTestingModule({
      providers: [
        BoardFloors,
        ...provideBoardStore(store),
        { provide: BoardSelection, useValue: selection },
        { provide: BoardUndo, useValue: undo },
        { provide: FloorTextures, useValue: maker },
      ],
    });
    return { floors: TestBed.inject(BoardFloors), store, selection, undo, map };
  }

  describe('a new floor', () => {
    it('has its texture made and uploaded the first time, and only then', async () => {
      const { floors, store, undo } = setup();
      let finish!: (file: File) => void;
      maker.make.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
      const first = floors.lay(points);
      await vi.waitFor(() => expect(floors.busy()).toBe('Wooden planks'));
      finish(made);
      await first;
      expect(floors.busy()).toBeNull();
      await floors.lay(points);

      expect(maker.make).toHaveBeenCalledExactlyOnceWith('planks');
      expect(store.uploadFloorTexture).toHaveBeenCalledExactlyOnceWith(made, 'planks@1');
      expect(store.addFloor).toHaveBeenCalledTimes(2);
      const [added, mapId] = store.addFloor.mock.calls[0] as [Floor, string];
      expect(added).toMatchObject({
        name: 'Wooden planks',
        points,
        imageId: 'made-1',
        tileSquares: 16,
        rotation: 0,
        softEdge: 0,
        opacity: 1,
      });
      expect(mapId).toBe('m1');
      expect(undo.rememberAdded).toHaveBeenCalledWith('remove-floors', [added.id], 'm1');
    });

    it('has the campaign’s picture of its texture, when it has one', async () => {
      const { floors, store } = setup([image('old', { builtin: 'planks@1' })]);
      await floors.lay(points);
      expect(maker.make).not.toHaveBeenCalled();
      expect(store.addFloor).toHaveBeenCalledWith(
        expect.objectContaining({ imageId: 'old' }),
        'm1',
      );
    });

    it('laid twice while its texture is made has it made once', async () => {
      const { floors, store } = setup();
      await Promise.all([floors.lay(points), floors.lay(points)]);
      expect(maker.make).toHaveBeenCalledOnce();
      expect(store.addFloor).toHaveBeenCalledTimes(2);
    });

    it('is as it was drawn, on the map it was drawn on, whatever is picked or shown meanwhile', async () => {
      const { floors, store, map } = setup();
      floors.setLook({ rotation: 45 });
      const laid = floors.lay(points);
      floors.setLook({ rotation: 0 });
      void floors.pick({ material: 'grass' });
      map.set({ id: 'm2', floors: [] } as unknown as MapState);
      await laid;
      expect(store.addFloor).toHaveBeenCalledWith(
        expect.objectContaining({ name: 'Wooden planks', rotation: 45 }),
        'm1',
      );
    });

    it('is not laid when its texture cannot be had, which is told, and can be tried again', async () => {
      const { floors, store } = setup();
      maker.make.mockRejectedValueOnce(new Error('no canvas'));
      await floors.lay(points);
      expect(store.addFloor).not.toHaveBeenCalled();
      expect(store.latestError()?.text).toContain('Wooden planks');
      expect(floors.busy()).toBeNull();
      await floors.lay(points);
      expect(store.addFloor).toHaveBeenCalledOnce();
    });

    it('puts away why the last one was refused, and another map too', async () => {
      const { floors, map } = setup();
      floors.refusal.set('not closed');
      await floors.lay(points);
      expect(floors.refusal()).toBeNull();
      floors.refusal.set('not closed');
      map.set({ id: 'm2', floors: [] } as unknown as MapState);
      expect(floors.refusal()).toBeNull();
    });
  });

  describe('a texture', () => {
    it('picked for the next floor covers as many squares as suits it', async () => {
      const { floors, store } = setup();
      await floors.pick({ imageId: 'x', name: 'Marble' });
      expect(floors.look().tileSquares).toBe(7); // 1024 pixels at 140 a square
      await floors.lay(points);
      expect(store.addFloor).toHaveBeenCalledWith(
        expect.objectContaining({ imageId: 'x', name: 'Marble', tileSquares: 7 }),
        'm1',
      );
      await floors.pick({ material: 'grass' });
      expect(floors.look().tileSquares).toBe(16);

      maker.widthOf.mockRejectedValueOnce(new Error('gone'));
      await floors.pick({ imageId: 'y', name: 'Broken' });
      expect(floors.look().tileSquares).toBe(4);
    });

    it('measured late does not change how the one picked since is laid', async () => {
      const { floors } = setup();
      let measured!: (width: number) => void;
      maker.widthOf.mockReturnValueOnce(new Promise((resolve) => (measured = resolve)));
      const slow = floors.pick({ imageId: 'x', name: 'Marble' });
      await floors.pick({ material: 'grass' });
      measured(1024);
      await slow;
      expect(floors.look().tileSquares).toBe(16);
    });

    it('is uploaded or copied from the library, and then picked', async () => {
      const { floors, store } = setup([image('old')]);
      await floors.ensureTextures();
      const file = new File(['x'], 'Red tiles.jpg', { type: 'image/jpeg' });
      await floors.upload(file);
      expect(store.uploadImage).toHaveBeenCalledWith(file, 'FLOOR');
      expect(floors.texture()).toEqual({ imageId: 'up-1', name: 'Red tiles' });
      await floors.useLibrary({ id: 'l', name: 'Marble' } as LibraryImage);
      expect(store.useLibraryImage).toHaveBeenCalledWith({ id: 'l', name: 'Marble' }, 'FLOOR');
      expect(floors.textures()?.map((t) => t.id)).toEqual(['lib-1', 'up-1', 'old']);
      expect(floors.texture()).toEqual({ imageId: 'lib-1', name: 'Marble' });

      store.uploadImage.mockRejectedValueOnce(new Error('too large'));
      await floors.upload(file);
      expect(store.latestError()?.text).toBeTruthy();
      expect(floors.texture()).toEqual({ imageId: 'lib-1', name: 'Marble' });
    });

    it('is uploaded as the picture tool made it, and not at all when that is canceled', async () => {
      const { floors, store } = setup();
      const prompt = TestBed.inject(PicturePrompt);
      vi.spyOn(prompt, 'shows').mockReturnValue(true);
      const cropped = new File(['c'], 'Red tiles.webp');
      const choose = vi.spyOn(prompt, 'choose').mockResolvedValueOnce(null);
      const file = new File(['x'], 'Red tiles.jpg');
      await floors.upload(file);
      expect(store.uploadImage).not.toHaveBeenCalled();
      choose.mockResolvedValueOnce(cropped);
      await floors.upload(file);
      expect(choose).toHaveBeenLastCalledWith(file, 'FLOOR');
      expect(store.uploadImage).toHaveBeenCalledExactlyOnceWith(cropped, 'FLOOR');
    });

    it('added in another tab is among the textures, once they have been read', async () => {
      const { floors, store } = setup([image('old')]);
      await floors.ensureTextures();
      tellTokensAdded('s1', [image('new')]);
      await vi.waitFor(() => {
        TestBed.tick();
        expect(store.listFloorImages).toHaveBeenCalledTimes(2);
      });
    });

    it('made smaller at the upload is the original again when asked, on the floors that have it', async () => {
      const { floors, store, undo, map } = setup([image('old')]);
      await floors.ensureTextures();
      const small = new File(['x'], 'Red tiles.jpg');
      vi.spyOn(TestBed.inject(PictureUploads), 'smaller').mockResolvedValue(small);
      store.uploadImage.mockResolvedValueOnce('small').mockResolvedValueOnce('original');
      await floors.upload(new File(['xxx'], 'Red tiles.png'));
      expect(store.uploadImage).toHaveBeenCalledWith(small, 'FLOOR');
      map.update((m) => ({
        ...m,
        floors: [
          { id: 'f1', imageId: 'small' },
          { id: 'f2', imageId: 'old' },
        ] as unknown as Floor[],
      }));

      const notices = TestBed.inject(NoticeService);
      notices.act(notices.notices()[0].id);
      await vi.waitFor(() =>
        expect(floors.texture()).toEqual({ imageId: 'original', name: 'Red tiles' }),
      );
      expect(map().floors!.map((f) => f.imageId)).toEqual(['original', 'old']);
      expect(store.updateFloor).toHaveBeenCalledExactlyOnceWith(
        { id: 'f1', imageId: 'original' },
        'm1',
      );
      expect(undo.floorEdited).toHaveBeenCalledExactlyOnceWith(
        { id: 'f1', imageId: 'small' },
        'm1',
      );
      expect(floors.textures()![0]).toMatchObject({ id: 'original', name: 'Red tiles' });
    });

    it('is not picked for a floor as a board that is not loaded has it', async () => {
      const old = { id: 'f1', imageId: 'old', name: 'Old' } as unknown as Floor;
      const { floors, store } = setup([image('old'), image('new')], [old]);
      floors.select('f1');
      store.boardIsCurrent.set(false);
      await floors.pick({ imageId: 'new', name: 'New' });
      expect(store.updateFloor).not.toHaveBeenCalled();
      expect(store.latestError()?.text).toContain('Choose the texture again');
    });

    it('of the campaign’s own is deleted, and the next floor gets the default if it was to have it', async () => {
      const { floors, store } = setup([image('old'), image('mine', { name: 'Marble' })]);
      await floors.ensureTextures();
      await floors.pick({ imageId: 'mine', name: 'Marble' });

      await floors.deleteTexture(image('mine', { name: 'Marble' }));
      expect(store.deleteFloorTexture).toHaveBeenCalledWith('mine');
      expect(floors.textures()?.map((t) => t.id)).toEqual(['old']);
      expect(floors.texture()).toEqual({ material: 'planks' });
      expect(floors.refusal()).toBeNull();
    });

    it('in use is kept, and the panel says why, in the server’s words', async () => {
      const { floors, store } = setup([image('mine', { name: 'Marble' })]);
      await floors.ensureTextures();
      store.deleteFloorTexture.mockRejectedValueOnce(
        new HttpErrorResponse({
          status: 409,
          error: { message: 'Used by 2 floors: change or delete them first' },
        }),
      );
      await floors.deleteTexture(image('mine', { name: 'Marble' }));
      expect(floors.textures()?.map((t) => t.id)).toEqual(['mine']);
      expect(floors.refusal()).toBe('Used by 2 floors: change or delete them first');
      expect(store.latestError()).toBeNull();
    });

    it('list is loaded afresh when asked, with what another GM added or deleted meanwhile', async () => {
      const { floors, store } = setup([image('old')]);
      await floors.ensureTextures();
      store.listFloorImages.mockResolvedValueOnce([image('new'), image('old')]);
      await floors.refreshTextures();
      expect(floors.textures()?.map((t) => t.id)).toEqual(['new', 'old']);
      store.listFloorImages.mockResolvedValueOnce([image('new')]);
      await floors.refreshTextures();
      expect(floors.textures()?.map((t) => t.id)).toEqual(['new']);

      store.listFloorImages.mockRejectedValueOnce(new Error('offline'));
      await floors.refreshTextures();
      expect(floors.textures()?.map((t) => t.id)).toEqual(['new']); // what was shown stays
    });

    it('of the campaign’s own is picked from the palette only while it is still there', async () => {
      const { floors, store } = setup([image('mine', { name: 'Marble' }), image('old')]);
      await floors.ensureTextures();
      await floors.pickOwn(image('mine', { name: 'Marble' }));
      expect(floors.texture()).toEqual({ imageId: 'mine', name: 'Marble' });

      // Another GM deleted it meanwhile: it leaves the palette, and the one picked before stays.
      store.listFloorImages.mockResolvedValueOnce([image('mine', { name: 'Marble' })]);
      await floors.pickOwn(image('old', { name: 'Slate' }));
      expect(floors.textures()?.map((t) => t.id)).toEqual(['mine']);
      expect(floors.texture()).toEqual({ imageId: 'mine', name: 'Marble' });
      expect(floors.refusal()).toBe(
        "Slate is no longer one of the campaign's textures: it was deleted.",
      );
    });

    it('list that failed to load is asked for again', async () => {
      const { floors, store } = setup([image('old')]);
      store.listFloorImages.mockRejectedValueOnce(new Error('offline'));
      await floors.ensureTextures();
      expect(floors.textures()).toBeNull();
      await floors.ensureTextures();
      await floors.ensureTextures();
      expect(floors.textures()).toHaveLength(1);
      expect(store.listFloorImages).toHaveBeenCalledTimes(2);
    });
  });

  describe('the selected floor', () => {
    const planks = floor({ id: 'f1', name: 'Wooden planks', imageId: 'p', stackOrder: 1 });
    const deck = floor({ id: 'f2', name: 'Deck', imageId: 'p', stackOrder: 2 });
    const textures = [
      image('p', { name: 'Wooden planks', builtin: 'planks@1' }),
      image('m', { name: 'Marble' }),
    ];

    async function selecting(id: string) {
      const t = setup(textures, [planks, deck]);
      t.floors.select(id);
      await t.floors.ensureTextures();
      return t;
    }

    it('takes the selection from tokens and objects, and gives way to them', async () => {
      const { floors, selection } = await selecting('f1');
      expect(selection.selectToken).toHaveBeenCalledWith(null);
      expect(floors.selected()?.id).toBe('f1');
      selection.selectedObjectId.set('chest');
      TestBed.tick();
      expect(floors.selected()).toBeNull();
      floors.select('f2');
      selection.selectedObjectId.set(null);
      selection.selectedId.set('orc');
      TestBed.tick();
      expect(floors.selected()).toBeNull();
    });

    it('is none once another map is shown, or the view changes', async () => {
      const { floors, store, map } = await selecting('f1');
      store.seesAsGm.set(false);
      expect(floors.selectedId()).toBeNull();
      floors.select('f1');
      map.set({ id: 'm2', floors: [] } as unknown as MapState);
      expect(floors.selectedId()).toBeNull();
    });

    it('shows its own texture and settings, and gets those changed, each undoable', async () => {
      const { floors, store, undo } = await selecting('f1');
      expect(floors.texture()).toEqual({ material: 'planks' });
      floors.setLook({ rotation: 90 });
      expect(store.updateFloor).toHaveBeenLastCalledWith({ ...planks, rotation: 90 });
      expect(undo.floorEdited).toHaveBeenLastCalledWith(planks);
      expect(floors.look().rotation).toBe(90);
      expect(floors.nextLook().rotation).toBe(0);

      floors.setLook({ rotation: 90 }); // nothing new
      expect(store.updateFloor).toHaveBeenCalledOnce();
    });

    it('gets another texture, and its name too unless it has one of its own', async () => {
      const plain = await selecting('f1');
      await plain.floors.pick({ imageId: 'm', name: 'Marble' });
      expect(plain.store.updateFloor).toHaveBeenLastCalledWith({
        ...planks,
        imageId: 'm',
        name: 'Marble',
        tileSquares: 7,
      });
      expect(plain.floors.texture()).toEqual({ imageId: 'm', name: 'Marble' });
      expect(plain.floors.nextTexture()).toEqual({ material: 'planks' });
      TestBed.resetTestingModule();

      const named = await selecting('f2');
      await named.floors.pick({ material: 'grass' });
      expect(named.store.updateFloor).toHaveBeenLastCalledWith({
        ...deck,
        imageId: 'made-1',
        tileSquares: 16,
      });
    });

    it('is reshaped, renamed, restacked and deleted', async () => {
      const { floors, store, undo } = await selecting('f1');
      floors.reshape('f2', points);
      expect(store.updateFloor).toHaveBeenLastCalledWith({ ...deck, points });
      floors.reshape('gone', points);
      floors.rename('f1', '  Attic ');
      expect(store.updateFloor).toHaveBeenLastCalledWith({ ...planks, name: 'Attic' });
      floors.rename('f1', '  ');
      expect(store.updateFloor).toHaveBeenCalledTimes(2);
      floors.reorder(['f1', 'f2']);
      expect(store.reorderFloors).toHaveBeenCalledWith(['f1', 'f2']);

      floors.remove(planks);
      const [id, undoId] = store.removeFloor.mock.calls[0];
      expect(id).toBe('f1');
      expect(undo.deleted).toHaveBeenCalledWith(
        undoId,
        'Wooden planks deleted',
        expect.any(Function),
      );
      undo.deleted.mock.calls[0][2]('again'); // redone
      expect(store.removeFloor).toHaveBeenLastCalledWith('f1', 'again');
      expect(floors.selectedId()).toBeNull();
    });

    it('lists the top floor first', async () => {
      const { floors } = await selecting('f1');
      expect(floors.topFirst().map((f) => f.id)).toEqual(['f2', 'f1']);
    });
  });

  it('lays nothing without a map', async () => {
    const { floors, store, map } = setup();
    map.set(null as unknown as MapState);
    await floors.lay(points);
    expect(store.addFloor).not.toHaveBeenCalled();
  });
});
