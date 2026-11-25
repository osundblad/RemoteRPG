import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { ApiService } from './api.service';
import { setTabParticipant } from './tab-login';

describe('ApiService image and download URLs', () => {
  afterEach(() => setTabParticipant(null));

  function api(): ApiService {
    TestBed.configureTestingModule({ providers: [provideHttpClient()] });
    return TestBed.inject(ApiService);
  }

  it('name the tab login, which an <img>, fetch or plain link cannot send as a header', () => {
    const service = api();
    expect(service.imageUrl('s1', 'i1')).toBe('/api/sessions/s1/images/i1');
    expect(service.exportSessionUrl('s1')).toBe('/api/admin/sessions/s1/export');

    setTabParticipant('p1');
    expect(service.imageUrl('s1', 'i1')).toBe('/api/sessions/s1/images/i1?participant=p1');
    expect(service.imageUrl('s1', 'i1', 128)).toBe(
      '/api/sessions/s1/images/i1?size=128&participant=p1',
    );
    expect(service.adminImageUrl('s1', 'i1', 64)).toBe(
      '/api/admin/sessions/s1/images/i1/data?size=64&participant=p1',
    );
    expect(service.exportSessionUrl('s1')).toBe('/api/admin/sessions/s1/export?participant=p1');
  });
});

describe('ApiService requests', () => {
  afterEach(() => TestBed.inject(HttpTestingController).verify());

  function setup() {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    return { api: TestBed.inject(ApiService), http: TestBed.inject(HttpTestingController) };
  }

  it('enters one of the account’s logins, as a player when asked', () => {
    const { api, http } = setup();

    api.enterLogin('p 1/2', true).subscribe();

    const request = http.expectOne((r) => r.url === '/api/me/logins/p%201%2F2');
    expect(request.request.method).toBe('POST');
    expect(request.request.params.get('asPlayer')).toBe('true');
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

  it('searches the image library by trimmed name and every label, a page at a time', () => {
    const { api, http } = setup();

    api.libraryImages('  oak ', ['l1', 'l2'], 2).subscribe();
    api.libraryImages('   ', []).subscribe();

    const [named, all] = http.match((r) => r.url === '/api/library/images');
    expect(named.request.params.get('name')).toBe('oak');
    expect(named.request.params.getAll('label')).toEqual(['l1', 'l2']);
    expect(named.request.params.get('page')).toBe('2');
    expect(all.request.params.keys()).toEqual(['page']);
  });

  it('uploads a picture to the library with its labels', () => {
    const { api, http } = setup();
    const file = new File(['png'], 'oak.png');

    api.uploadLibraryImage(file, ['l1', 'l2']).subscribe();

    const body = http.expectOne('/api/library/images').request.body as FormData;
    expect(body.get('file')).toBe(file);
    expect(body.getAll('label')).toEqual(['l1', 'l2']);
  });

  it('uploads a campaign picture of the kind given, a token’s unless told otherwise', () => {
    const { api, http } = setup();
    const file = new File(['png'], 'orc.png');

    api.uploadImage('s1', file).subscribe();
    api.uploadImage('s1', file, 'BACKGROUND').subscribe();
    api.importImages('s1', file, 'OBJECT').subscribe();

    expect(
      (http.expectOne('/api/sessions/s1/images?type=TOKEN').request.body as FormData).get('file'),
    ).toBe(file);
    http.expectOne('/api/sessions/s1/images?type=BACKGROUND');
    http.expectOne('/api/admin/sessions/s1/images/import?type=OBJECT');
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

  it('joins a campaign by its code, coming back with a key when there is one', () => {
    const { api, http } = setup();

    api.joinSession('CODE1234', 'Cara').subscribe();
    api.joinSession('CODE1234', null, 'key').subscribe();

    const [fresh, back] = http.match('/api/sessions/join');
    expect(fresh.request.body).toEqual({
      joinCode: 'CODE1234',
      displayName: 'Cara',
      rejoinKey: null,
    });
    expect(back.request.body).toEqual({
      joinCode: 'CODE1234',
      displayName: null,
      rejoinKey: 'key',
    });
  });
});
