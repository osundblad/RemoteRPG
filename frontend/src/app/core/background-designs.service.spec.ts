import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { provideBoardStore } from '../../testing/board-store';
import { setupHttp } from '../../testing/http';
import { designOf } from '../backgrounds/design';
import { BackgroundDesigns } from './background-designs.service';

const base = {
  material: 'sand',
  patch: null,
  patchAmount: 0.3,
  widthSquares: 10,
  heightSquares: 8,
  seed: 5,
};

describe('BackgroundDesigns', () => {
  afterEach(() => TestBed.inject(HttpTestingController).verify());
  const setup = () => {
    TestBed.configureTestingModule({
      providers: provideBoardStore({ requireSessionId: () => 's1' }),
    });
    return setupHttp(BackgroundDesigns);
  };
  const url = '/api/sessions/s1/maps/m1/background-design';

  it('knows no picture was made from a design until it has loaded one', async () => {
    const { api, http } = setup();
    expect(api.madeFrom('m1', 'img-1')).toBe(false);
    const loading = api.load('m1');
    http.expectOne({ method: 'GET', url }).flush(null, { status: 204, statusText: 'No Content' });
    expect(await loading).toBeNull();
    expect(api.madeFrom('m1', 'img-1')).toBe(false);
  });

  it("loads a map's design, made usable, and knows it has one", async () => {
    const { api, http } = setup();
    const loading = api.load('m1');
    http.expectOne(url).flush({
      imageId: 'img-1',
      design: { version: 1, base: { ...base, material: 'cheese' }, features: [{ kind: 'kite' }] },
    });
    expect(await loading).toEqual({
      imageId: 'img-1',
      design: designOf({ ...base, material: 'grass' }),
    });
    expect(api.madeFrom('m1', 'img-1')).toBe(true);
    expect(api.madeFrom('m1', 'img-other')).toBe(false); // another picture took its place
    expect(api.madeFrom('m1', null)).toBe(false);
    expect(api.madeFrom('m2', 'img-1')).toBe(false);
  });

  it('takes a design of another version for none', async () => {
    const { api, http } = setup();
    const loading = api.load('m1');
    http.expectOne(url).flush({ imageId: 'img-1', design: { version: 2 } });
    expect(await loading).toBeNull();
    expect(api.madeFrom('m1', 'img-1')).toBe(false);
  });

  it("keeps a design as the map's, with the picture made from it", async () => {
    const { api, http } = setup();
    const saving = api.save('m1', designOf(base), 'img-2');
    const put = http.expectOne({ method: 'PUT', url });
    expect(put.request.body).toEqual({ imageId: 'img-2', design: designOf(base) });
    put.flush(null, { status: 204, statusText: 'No Content' });
    await saving;
    expect(api.madeFrom('m1', 'img-2')).toBe(true);
  });
});
