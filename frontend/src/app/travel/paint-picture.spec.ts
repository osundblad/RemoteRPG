import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { travelMap } from '../../testing/travel-map';
import type { TravelMap } from '../core/models';
import { BoardActions } from '../pages/board/board-actions';
import { BoardTravel } from '../pages/board/board-travel';
import { SEA } from './land-kinds';
import { PictureThrough } from './paint-over';
import { PaintPicture } from './paint-picture';

const picture = { imageId: 'land', scale: 0.5, x: 10, y: 20 };

describe('PaintPicture', () => {
  beforeEach(() => localStorage.clear());

  function create(map: TravelMap) {
    const travel = {
      travel: signal(map),
      placePicture: vi.fn(),
      removePicture: vi.fn(),
      uploadPicture: vi.fn(),
      choosePicture: vi.fn(),
    };
    const actions = {
      imageUrl: () => 'pic.png',
      loadBackgrounds: async () => [],
      lineUpState: signal(null),
      startLineUp: vi.fn(),
    };
    TestBed.configureTestingModule({
      providers: [
        { provide: BoardTravel, useValue: travel },
        { provide: BoardActions, useValue: actions },
      ],
    });
    const fixture = TestBed.createComponent(PaintPicture);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const enter = (input: HTMLInputElement, value: string, event: string) => {
      input.value = value;
      input.dispatchEvent(new Event(event));
    };
    return { root, travel, actions, enter };
  }

  it('offers only a picture while there is none', () => {
    const { root } = create(travelMap());
    expect(root.textContent).toContain('Players never see it');
    expect(root.querySelector('details')!.open).toBe(false);
    expect(root.querySelector('input[type=range]')).toBeNull();
  });

  it('says what the hexes not painted count as, while there are any', () => {
    expect(create({ ...travelMap(), picture }).root.textContent).not.toContain('They count as');
    TestBed.resetTestingModule();
    const sea = travelMap({ 7: { terrain: SEA, painted: 0 } });
    expect(create({ ...sea, picture }).root.textContent).toContain('They count as sea.');
  });

  it('lets more or less of it through, and has it moved, scaled, lined up and removed', () => {
    const { root, travel, actions, enter } = create({ ...travelMap(), picture });
    enter(root.querySelector('input[type=range]')!, '80', 'input');
    expect(TestBed.inject(PictureThrough).percent()).toBe(80);
    const [scale, x, y] = root.querySelectorAll<HTMLInputElement>('.numbers input');
    enter(scale, '25', 'change');
    expect(travel.placePicture).toHaveBeenLastCalledWith({ scale: 0.25 });
    enter(x, '-7.4', 'change');
    expect(travel.placePicture).toHaveBeenLastCalledWith({ x: -7 });
    enter(y, '99999', 'change');
    expect(travel.placePicture).toHaveBeenLastCalledWith({ y: 20000 });
    travel.placePicture.mockClear();
    enter(scale, '0', 'change');
    expect(travel.placePicture).not.toHaveBeenCalled();
    const click = (text: string) =>
      [...root.querySelectorAll('button')].find((b) => b.textContent?.trim() === text)!.click();
    click('Line up the grid...');
    expect(actions.startLineUp).toHaveBeenCalled();
    click('Remove picture');
    expect(travel.removePicture).toHaveBeenCalled();
  });
});
