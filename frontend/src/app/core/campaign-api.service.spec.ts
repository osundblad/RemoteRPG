import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { setupHttp } from '../../testing/http';
import { CampaignApiService } from './campaign-api.service';
import { setTabParticipant } from './tab-login';

describe('CampaignApiService', () => {
  afterEach(() => {
    TestBed.inject(HttpTestingController).verify();
    setTabParticipant(null);
  });
  const setup = () => setupHttp(CampaignApiService);

  it('name the tab login in image URLs, which an <img> cannot send as a header', () => {
    const { api } = setup();
    expect(api.imageUrl('s1', 'i1')).toBe('/api/sessions/s1/images/i1');

    setTabParticipant('p1');
    expect(api.imageUrl('s1', 'i1')).toBe('/api/sessions/s1/images/i1?participant=p1');
    expect(api.imageUrl('s1', 'i1', 128)).toBe(
      '/api/sessions/s1/images/i1?size=128&participant=p1',
    );
  });

  it("sets and removes a map's picture, with an undo id only when one is given", () => {
    const { api, http } = setup();
    const url = '/api/sessions/s1/maps/m1/image';

    api.setMapImage('s1', 'm1', 'i1', 700, 350).subscribe();
    api.setMapImage('s1', 'm1', 'i2', 70, 70, 'u1').subscribe();
    api.clearMapImage('s1', 'm1').subscribe();
    api.clearMapImage('s1', 'm1', 'u2').subscribe();

    const [plain, undoable] = http.match((r) => r.method === 'PUT' && r.url === url);
    expect(plain.request.body).toEqual({ imageId: 'i1', width: 700, height: 350 });
    expect(undoable.request.body).toEqual({ imageId: 'i2', width: 70, height: 70, undoId: 'u1' });
    const [cleared, clearedUndoable] = http.match((r) => r.method === 'DELETE' && r.url === url);
    expect(cleared.request.params.has('undoId')).toBe(false);
    expect(clearedUndoable.request.params.get('undoId')).toBe('u2');
    for (const request of [plain, undoable, cleared, clearedUndoable]) {
      request.flush(null);
    }
  });

  it("saves the campaign's initiative, or that it uses none, and gives what was stored", () => {
    const { api, http } = setup();
    const saved: unknown[] = [];
    const rules = { formula: '1T10 + $SMI' } as never;

    api.saveInitiative('s1', rules).subscribe((r) => saved.push(r));
    api.saveInitiative('s1', null).subscribe((r) => saved.push(r));

    const [on, off] = http.match('/api/sessions/s1/initiative');
    expect(on.request.method).toBe('PUT');
    expect(on.request.body).toEqual({ initiative: rules });
    expect(off.request.body).toEqual({ initiative: null });
    on.flush({ initiative: { formula: '1T10 + $SMI', when: 'ONCE' } });
    off.flush({ initiative: null });
    expect(saved).toEqual([{ formula: '1T10 + $SMI', when: 'ONCE' }, null]);
  });

  it("saves how long the campaign's squares are and how diagonals count, and gives what was stored", () => {
    const { api, http } = setup();
    const saved: unknown[] = [];
    const distances = {
      square: { size: 5, unit: ' ft' },
      diagonals: 'ALTERNATE' as const,
      cones: 'DEGREES_90' as const,
    };

    api.saveDistances('s1', distances).subscribe((d) => saved.push(d));

    const request = http.expectOne('/api/sessions/s1/distances');
    expect(request.request.method).toBe('PUT');
    expect(request.request.body).toEqual({ distances });
    request.flush({ distances: { square: { size: 5, unit: 'ft' }, diagonals: 'ALTERNATE' } });
    expect(saved).toEqual([{ square: { size: 5, unit: 'ft' }, diagonals: 'ALTERNATE' }]);
  });

  it('asks for the board as the players get it, with a map hidden from them when told to', () => {
    const { api, http } = setup();
    const asked = () =>
      http.expectOne((r) => r.url === '/api/sessions/s1/board').request.params.toString();

    api.board('s1', false, 'm2').subscribe();
    expect(asked()).toBe('');
    api.board('s1', true).subscribe();
    expect(asked()).toBe('view=players');
    api.board('s1', true, 'm2').subscribe();
    expect(asked()).toBe('view=players&map=m2');
  });

  it('asks for the dice log again, as the players get it when the GM looks as them', () => {
    const { api, http } = setup();

    api.rolls('s 1', false).subscribe();
    expect(
      http.expectOne((r) => r.url === '/api/sessions/s%201/rolls').request.params.keys(),
    ).toEqual([]);
    api.rolls('s1', true).subscribe();
    expect(
      http.expectOne((r) => r.url === '/api/sessions/s1/rolls').request.params.get('view'),
    ).toBe('players');
  });

  it('uploads a campaign picture of the kind given, a token’s unless told otherwise', () => {
    const { api, http } = setup();
    const file = new File(['png'], 'orc.png');

    api.uploadImage('s1', file).subscribe();
    api.uploadImage('s1', file, 'BACKGROUND').subscribe();

    expect(
      (http.expectOne('/api/sessions/s1/images?type=TOKEN').request.body as FormData).get('file'),
    ).toBe(file);
    http.expectOne('/api/sessions/s1/images?type=BACKGROUND');
  });

  it('imports objects at a whole board point, from the corner when asked', () => {
    const { api, http } = setup();
    const file = new File(['zip'], 'objects.zip');

    api.importObjects('s1', 'm1', file, 70.4, 139.6).subscribe();
    api.importObjects('s1', 'm1', file, 0, 0, true).subscribe();

    const [centred, corner] = http.match(
      (r) => r.url === '/api/sessions/s1/maps/m1/objects/import',
    );
    expect([centred.request.params.get('x'), centred.request.params.get('y')]).toEqual([
      '70',
      '140',
    ]);
    expect(centred.request.params.has('fromCorner')).toBe(false);
    expect(corner.request.params.get('fromCorner')).toBe('true');
    expect((corner.request.body as FormData).get('file')).toBe(file);
  });

  it('uploads a floor texture that comes with the app, naming it', () => {
    const { api, http } = setup();
    const file = new File(['x'], 'Wooden planks.webp');
    api.uploadFloorTexture('s1', file, 'planks@1').subscribe();
    const { request } = http.expectOne((r) => r.url === '/api/sessions/s1/images/floor-texture');
    expect(request.method).toBe('POST');
    expect(request.params.get('builtin')).toBe('planks@1');
    expect((request.body as FormData).get('file')).toBe(file);
  });

  it('imports a Universal VTT file onto a map, as the GM chose', () => {
    const { api, http } = setup();
    const file = new File(['{}'], 'cave.dd2vtt');

    api
      .importVtt('s1', 'm1', file, {
        obstacles: false,
        keepWalls: true,
        color: '#112233',
        lights: true,
        keepLights: false,
        keepFloors: false,
        undoId: 'u1',
      })
      .subscribe();

    const { request } = http.expectOne((r) => r.url === '/api/sessions/s1/maps/m1/vtt/import');
    expect(request.method).toBe('POST');
    expect(
      ['obstacles', 'keepWalls', 'color', 'lights', 'keepLights', 'keepFloors', 'undoId'].map(
        (key) => request.params.get(key),
      ),
    ).toEqual([false, true, '#112233', true, false, false, 'u1'].map(String));
    expect((request.body as FormData).get('file')).toBe(file);
  });

  it('exports a map as either kind of file, and imports one of ours', () => {
    const { api, http } = setup();
    const file = new File(['x'], 'Cellar.rrpgmap.zip');

    api.exportMap('s1', 'm1', true, false).subscribe();
    api.exportVtt('s1', 'm1', true).subscribe();
    api.importMap('s1', file).subscribe();

    const { request } = http.expectOne((r) => r.url === '/api/sessions/s1/maps/m1/export');
    expect(request.responseType).toBe('blob');
    expect([request.params.get('npcs'), request.params.get('pcs')]).toEqual(['true', 'false']);
    const vtt = http.expectOne((r) => r.url === '/api/sessions/s1/maps/m1/vtt/export').request;
    expect(vtt.params.get('hidden')).toBe('true');
    const { request: upload } = http.expectOne('/api/sessions/s1/maps/import');
    expect((upload.body as FormData).get('file')).toBe(file);
  });
});
